# ***************************************************************************************************
#  @file:           bench.py
#  @brief:          The test bench for pytest scripts: stimulate signals, wait for the ECU's reaction, time it
#  @author:         Ibrahim Saber
#  @version:        1.0
#  @date:           26-11-2026
#  Last Update:     01:52 PM, Friday, November 27, 2026
# ***************************************************************************************************
# SPDX-License-Identifier: Apache-2.0

# ******************* Imports *******************

import os
import subprocess
import threading
import time

from . import SimError
from .bus import load
from .log import frames_from, read_log, replay
from .restbus import RestBus
from .trace import format_frame
from .vcan import VgtBus

# ******************* Defines *******************

# how many trace lines a failed wait shows, the report has the whole trace
TRACE_TAIL = 10

# ******************* Classes *******************

class Bench:
    """One test's view of the virtual bus: plays the ECUs that aren't running, records every frame, waits for reactions."""

    def __init__(self, bus_json: str, simulate=(), cycle_ms: float = 10.0):
        """
        Description:                This Function is used to join the bus: one connection sends for the simulated ECUs,
                                    the other records every frame, so the trace has both sides
        Parameters:                 - bus_json: the bus description, written by "vgt export bus"
                                    - simulate: the ECUs to play, as named in bus.json (none: only listen)
                                    - cycle_ms: how often the simulated ECUs send each frame, in ms
        Returns:                    - None
        Preconditions:              - None
        Side effects:               Joins the virtual bus, starts the sending and the recording threads
        Post Conditions:            Every signal of the simulated ECUs is 0 until set()
        Synch/Asynch:               Asynch.
        Throws:                     SimError for a bus description or ECU that can't be used
        """
        self.description = load(bus_json)
        self._frames = []
        self._changed = threading.Condition()
        self._processes = []
        self._replays = []
        self._stop = threading.Event()
        self._start = time.time()
        self._restbus = None
        self._sender = VgtBus()
        self._listener = VgtBus()

        try:
            if simulate:
                self._restbus = RestBus(self._sender, self.description, list(simulate), cycle_ms)

        except SimError:
            self._sender.shutdown()
            self._listener.shutdown()
            raise

        self._thread = threading.Thread(target=self._record, name="vgtsim-bench", daemon=True)
        self._thread.start()

        if self._restbus is not None:
            self._restbus.start()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()

    def set(self, name: str, value: int) -> None:
        """
        Description:                This Function is used to change a signal a simulated ECU sends, from its next cycle on
        Parameters:                 - name: the I-signal's name, as in bus.json
                                    - value: the raw value, unsigned
        Returns:                    - None
        Preconditions:              - The bench simulates the ECU that sends it
        Side effects:               Changes what the rest-bus sends
        Post Conditions:            None
        Synch/Asynch:               Synch.
        Throws:                     SimError for a signal no simulated ECU sends, or a value that doesn't fit
        """
        if self._restbus is None:
            raise SimError(f'set("{name}") needs an ECU to send it, but this bench simulates none. Open it with simulate=["<the sending ECU>"].')

        self._restbus.set(name, value)

    def wait_for(self, name: str, value: int, within_ms: float) -> float:
        """
        Description:                This Function is used to wait until a frame received from now on carries the value,
                                    the test's reaction and timing check in one
        Parameters:                 - name: the I-signal's name, as in bus.json
                                    - value: the raw value expected
                                    - within_ms: how long the reaction may take, in ms
        Returns:                    - float: how long it took, in ms from the call
        Preconditions:              - None
        Side effects:               Blocks until the value comes or the time is up
        Post Conditions:            None
        Synch/Asynch:               Synch.
        Throws:                     SimError for a signal the bus doesn't have; AssertionError when the value doesn't come in time
        """
        message = self._message_of(name)
        called = time.time()
        deadline = time.monotonic() + (within_ms / 1000.0)

        with self._changed:
            # "from now on" by position, never by timestamp: Windows' clock is coarse enough for an older frame to have the call's time
            first = len(self._frames)
            seen = first

            while True:
                for frame in self._frames[seen:]:
                    if (frame.arbitration_id == message.frame_id) and (self._decode(message, frame).get(name) == value):
                        return (frame.timestamp - called) * 1000.0

                seen = len(self._frames)
                left = deadline - time.monotonic()

                if left <= 0:
                    break

                self._changed.wait(left)

            earlier = [frame.timestamp for frame in self._frames[:first] if frame.arbitration_id == message.frame_id]
            values = [self._decode(message, frame).get(name) for frame in self._frames[first:] if frame.arbitration_id == message.frame_id]

        raise AssertionError(self._why_not(name, value, within_ms, message, values, max(0.0, (called - earlier[-1]) * 1000.0) if earlier else None))

    def replay(self, path: str, from_ecus=()) -> None:
        """
        Description:                This Function is used to play a recorded candump log onto the bus, in the background, so the
                                test can wait_for the reaction while it plays
        Parameters:                 - path: the .log file, e.g. recorded with "vgt-sim run ... --log"
                                    - from_ecus: replay only the frames these ECUs send (none: all of them)
        Returns:                    - None
        Preconditions:              - None
        Side effects:               Starts a thread that sends the frames with their recorded gaps
        Post Conditions:            close() stops it, if it hasn't ended by then
        Synch/Asynch:               Asynch.
        Throws:                     SimError for a log that can't be read, or ECUs that send none of its frames
        """
        frames = frames_from(read_log(path), self.description, list(from_ecus))
        thread = threading.Thread(target=replay, args=(self._sender, frames, self._stop), name="vgtsim-replay", daemon=True)
        thread.start()
        self._replays.append(thread)

    def start_ecu(self, path: str) -> subprocess.Popen:
        """
        Description:                This Function is used to run a virtual ECU next to the bench, until the bench closes
        Parameters:                 - path: the executable "vgt build" made (DashboardEcu, or DashboardEcu.exe on Windows)
        Returns:                    - subprocess.Popen: the running ECU
        Preconditions:              - None
        Side effects:               Starts a process on the same bus (VGT_VCAN_BUS is passed on)
        Post Conditions:            close() kills it
        Synch/Asynch:               Asynch.
        Throws:                     SimError when the executable isn't there
        """
        if not os.path.isfile(path):
            raise SimError(f'there\'s no virtual ECU at {path}. Build it first with "vgt build <model> --package /<Ecu>_Bsw --src <src> --out <folder>".')

        process = subprocess.Popen([path], stdout=subprocess.DEVNULL)
        self._processes.append(process)
        return process

    def trace_lines(self) -> list:
        """
        Description:                This Function is used to get everything the bench heard, one trace line per frame
        Parameters:                 - None
        Returns:                    - list: the lines, as "vgt-sim run" prints them
        Preconditions:              - None
        Side effects:               No side effects
        Post Conditions:            None
        Synch/Asynch:               Synch.
        """
        with self._changed:
            frames = list(self._frames)

        return [format_frame(frame, self.description, self._start) for frame in frames]

    def close(self) -> None:
        """
        Description:                This Function is used to stop everything the bench started and leave the bus
        Parameters:                 - None
        Returns:                    - None
        Preconditions:              - None
        Side effects:               Stops the threads and replays, kills the ECUs it started
        Post Conditions:            The trace stays readable
        Synch/Asynch:               Synch.
        """
        if self._restbus is not None:
            self._restbus.stop()

        for process in self._processes:
            process.kill()
            process.wait()

        self._processes.clear()
        self._stop.set()
        self._thread.join()

        for thread in self._replays:
            thread.join()

        self._replays.clear()
        self._sender.shutdown()
        self._listener.shutdown()

    # ******************* Helpers *******************

    def _record(self) -> None:
        # short timeouts, so close() never waits long for this thread
        while not self._stop.is_set():
            frame = self._listener.recv(timeout=0.05)

            if frame is not None:
                with self._changed:
                    self._frames.append(frame)
                    self._changed.notify_all()

    def _message_of(self, name: str):
        found = [message for message in self.description.database.messages if any(signal.name == name for signal in message.signals)]

        if not found:
            names = sorted(signal.name for message in self.description.database.messages for signal in message.signals)
            raise SimError(f'the bus has no signal "{name}"; its signals are {", ".join(names)}.')

        return found[0]

    @staticmethod
    def _decode(message, frame) -> dict:
        try:
            return message.decode(bytes(frame.data), decode_choices=False, scaling=False)

        except Exception:
            # a frame too short for its message can't carry the value
            return {}

    def _why_not(self, name, value, within_ms, message, values, last_ms) -> str:
        # the message says what was expected, what came instead and where to look, the trace tail shows the bus
        senders = ", ".join(self.description.senders[message.name])
        tail = "\n".join(self.trace_lines()[-TRACE_TAIL:]) or "(nothing)"

        if (not values) and (last_ms is None):
            why = f"no {message.name} (0x{message.frame_id:X}) arrived at all. Is {senders}, the ECU that sends it, running and on this bus (VGT_VCAN_BUS)?"

        elif not values:
            why = (f"no {message.name} came in those {within_ms:g} ms, the last one came {last_ms:.0f} ms before the wait. {senders} sends it, "
                   f"just not that often: is the time limit long enough for how often it's sent, and for how often its input comes?")

        else:
            shown = ", ".join(str(item) for item in values[-5:])
            why = f"{len(values)} {message.name} frames came, {name} was {shown} (the last ones). {senders} sends it: did it get the stimulus, and is the expected value right?"

        return f"{name} never became {value} within {within_ms:g} ms: {why}\nThe last frames on the bus:\n{tail}"
