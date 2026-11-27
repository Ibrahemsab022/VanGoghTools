# ***************************************************************************************************
#  @file:           restbus.py
#  @brief:          Rest-bus simulation: plays ECUs that aren't running by sending their frames every cycle
#  @author:         Ibrahim Saber
#  @version:        1.0
#  @date:           26-11-2026
#  Last Update:     03:47 PM, Friday, November 27, 2026
# ***************************************************************************************************
# SPDX-License-Identifier: Apache-2.0

# ******************* Imports *******************

import threading

import can

from . import SimError
from .bus import BusDescription

# ******************* Classes *******************

class RestBus:
    """Sends every frame of the simulated ECUs each cycle, with the signal values set so far (0 until set)."""

    def __init__(self, bus: can.BusABC, description: BusDescription, simulate: list, cycle_ms: float):
        """
        Description:                This Function is used to pick the frames the simulated ECUs send
        Parameters:                 - bus: where the frames go
                                    - description: the bus description
                                    - simulate: the ECU names, as in bus.json's "senders"
                                    - cycle_ms: how often each frame is sent, in ms
        Returns:                    - None
        Preconditions:              - None
        Side effects:               No side effects, start() begins sending
        Post Conditions:            Every signal of those frames is 0
        Synch/Asynch:               Synch.
        Throws:                     SimError for an unknown ECU, an ECU that sends nothing, or a cycle that isn't positive
        """
        unknown = [ecu for ecu in simulate if ecu not in description.ecus]

        if unknown:
            raise SimError(f'{", ".join(unknown)} isn\'t on this bus; its ECUs are {", ".join(description.ecus) or "none"}.')

        if cycle_ms <= 0:
            raise SimError(f"the cycle is {cycle_ms} ms, it has to be more than 0.")

        self._bus = bus
        self._cycle = cycle_ms / 1000.0
        self._messages = [message for ecu in simulate for message in description.sent_by(ecu)]

        if not self._messages:
            raise SimError(f'{", ".join(simulate)} send no frames on this bus, so there\'s nothing to simulate. Only receivers? Then run the real ECU.')

        self._values = {message.name: {signal.name: 0 for signal in message.signals} for message in self._messages}
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._thread = None

    def set(self, name: str, value: int) -> None:
        """
        Description:                This Function is used to change a signal's value, sent from the next cycle on
        Parameters:                 - name: the I-signal's name, as in bus.json
                                    - value: the raw value, unsigned, it has to fit the signal's length
        Returns:                    - None
        Preconditions:              - None
        Side effects:               Changes the value the sending thread uses
        Post Conditions:            None
        Synch/Asynch:               Synch.
        Throws:                     SimError for a signal the simulated ECUs don't send, or a value that doesn't fit
        """
        found = [(message, signal) for message in self._messages for signal in message.signals if signal.name == name]

        if not found:
            names = sorted(signal.name for message in self._messages for signal in message.signals)
            raise SimError(f'the simulated ECUs don\'t send a signal "{name}"; they send {", ".join(names)}.')

        for message, signal in found:
            if not (0 <= value < (1 << signal.length)):
                raise SimError(f'{value} doesn\'t fit "{name}": it\'s {signal.length} bits, so 0..{(1 << signal.length) - 1} (raw, unsigned).')

            with self._lock:
                self._values[message.name][name] = value

    def values(self) -> dict:
        """
        Description:                This Function is used to read every value the simulated ECUs send now
        Parameters:                 - None
        Returns:                    - dict: {signal name: raw value}, a copy
        Preconditions:              - None
        Side effects:               No side effects
        Post Conditions:            None
        Synch/Asynch:               Synch.
        """
        with self._lock:
            return {name: value for signals in self._values.values() for name, value in signals.items()}

    def send_all(self) -> None:
        """
        Description:                This Function is used to send every frame once with the current values
        Parameters:                 - None
        Returns:                    - None
        Preconditions:              - None
        Side effects:               Sends one frame per simulated message
        Post Conditions:            None
        Synch/Asynch:               Synch.
        """
        for message in self._messages:
            with self._lock:
                data = message.encode(dict(self._values[message.name]))

            self._bus.send(can.Message(arbitration_id=message.frame_id, is_extended_id=message.is_extended_frame, data=data))

    def start(self) -> None:
        """
        Description:                This Function is used to start sending every cycle, in a background thread
        Parameters:                 - None
        Returns:                    - None
        Preconditions:              - Not started yet
        Side effects:               Starts a daemon thread
        Post Conditions:            The first frames go out right away
        Synch/Asynch:               Asynch.
        """
        self._stop.clear()
        self._thread = threading.Thread(target=self._run, name="vgtsim-restbus", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        """
        Description:                This Function is used to stop sending
        Parameters:                 - None
        Returns:                    - None
        Preconditions:              - None
        Side effects:               Waits for the thread to end
        Post Conditions:            No frame is sent after it returns
        Synch/Asynch:               Synch.
        """
        self._stop.set()

        if self._thread is not None:
            self._thread.join()
            self._thread = None

    def _run(self) -> None:
        # one round per cycle until stop(); wait() returns early when stop() is called
        while not self._stop.is_set():
            self.send_all()
            self._stop.wait(self._cycle)
