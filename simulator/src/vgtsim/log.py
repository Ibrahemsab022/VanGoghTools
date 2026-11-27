# ***************************************************************************************************
#  @file:           log.py
#  @brief:          Recording and replaying the bus in the candump log format, so a drive can be played again
#  @author:         Ibrahim Saber
#  @version:        1.0
#  @date:           27-11-2026
#  Last Update:     01:52 PM, Friday, November 27, 2026
# ***************************************************************************************************
# SPDX-License-Identifier: Apache-2.0

# The format is the one "candump -l" of the Linux can-utils writes and canplayer reads, one frame per line:
#   (1764230000.123456) vgt 100#2A00
# seconds since 1970 with 6 decimals, the interface, the id (3 hex digits, 8 for an extended id), '#', the data bytes in hex.
# Many CAN tools read it, and it's plain text, so a recording can be read and diffed by eye.

# ******************* Imports *******************

import re
import time

import can

from . import SimError

# ******************* Defines *******************

# the interface name in the lines we write, the bus itself is VGT_VCAN_BUS's
INTERFACE = "vgt"

# a candump line; more words after the frame are allowed, canplayer ignores them too
LINE = re.compile(r"^\((\d+\.\d+)\)\s+(\S+)\s+([0-9A-Fa-f]+)#(\S*)(\s.*)?$")
DATA = re.compile(r"^(?:[0-9A-Fa-f]{2}){0,8}$")

EXAMPLE_LINE = "(1764230000.000000) vgt 100#2A00"


# ******************* Classes *******************

class LogWriter:
    """A candump log being written: one line per frame, flushed so a recording stopped with Ctrl+C keeps every frame."""

    def __init__(self, path: str):
        try:
            self._file = open(path, "w", encoding="utf-8", newline="\n")

        except OSError as error:
            raise SimError(f"can't write the log {path} ({error.strerror}). Does its folder exist?") from error

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()

    def write(self, message: can.Message) -> None:
        """
        Description:                This Function is used to add one frame to the log
        Parameters:                 - message: the frame, its timestamp in seconds since 1970 (time.time())
        Returns:                    - None
        Preconditions:              - The log is open
        Side effects:               Writes one line
        Post Conditions:            None
        Synch/Asynch:               Synch.
        """
        frame_id = f"{message.arbitration_id:08X}" if message.is_extended_id else f"{message.arbitration_id:03X}"
        self._file.write(f"({message.timestamp:.6f}) {INTERFACE} {frame_id}#{bytes(message.data).hex().upper()}\n")
        self._file.flush()

    def close(self) -> None:
        self._file.close()


# ******************* Functions *******************

def open_log(path: str) -> LogWriter:
    """
    Description:                This Function is used to start a recording, a file that is there already is replaced
    Parameters:                 - path: the .log file
    Returns:                    - LogWriter: write() each frame, close() at the end
    Preconditions:              - None
    Side effects:               Creates the file
    Post Conditions:            None
    Synch/Asynch:               Synch.
    Throws:                     SimError when the file can't be written
    """
    return LogWriter(path)


def read_log(path: str) -> list:
    """
    Description:                This Function is used to read a candump log, ours or one from another tool
    Parameters:                 - path: the .log file
    Returns:                    - list: the frames as can.Message, in the file's order, with their recorded timestamps
    Preconditions:              - None
    Side effects:               Reads the file
    Post Conditions:            None
    Synch/Asynch:               Synch.
    Throws:                     SimError for a missing file, no frames, or a line the virtual bus can't carry
    """
    try:
        with open(path, encoding="utf-8") as file:
            lines = file.read().splitlines()

    except OSError as error:
        raise SimError(f"can't read {path} ({error.strerror}). Record one with \"vgt-sim run <bus.json> --log {path}\".") from error

    frames = []

    for number, text in enumerate(lines, start=1):
        if text.strip():
            frames.append(_frame(text.strip(), f"{path} line {number}"))

    if not frames:
        raise SimError(f"{path} has no frames. Record some with \"vgt-sim run <bus.json> --log {path}\" while the bus is busy.")

    return frames


def frames_from(frames: list, description, ecus: list) -> list:
    """
    Description:                This Function is used to keep only the frames some ECUs send, so a recording can be replayed
                                next to a real ECU that was in it without that ECU's frames coming twice
    Parameters:                 - frames: the recorded frames
                                - description: the bus description, it says who sends each frame
                                - ecus: the ECU names, none keeps every frame
    Returns:                    - list: the frames those ECUs send, in order
    Preconditions:              - None
    Side effects:               No side effects
    Post Conditions:            None
    Synch/Asynch:               Synch.
    Throws:                     SimError for an ECU that isn't on the bus, or when no frame is left
    """
    if not ecus:
        return list(frames)

    unknown = [ecu for ecu in ecus if ecu not in description.ecus]

    if unknown:
        raise SimError(f'{", ".join(unknown)} isn\'t on this bus; its ECUs are {", ".join(description.ecus) or "none"}.')

    ids = {(message.frame_id, message.is_extended_frame) for ecu in ecus for message in description.sent_by(ecu)}
    kept = [frame for frame in frames if (frame.arbitration_id, frame.is_extended_id) in ids]

    if not kept:
        senders = sorted({ecu for frame in frames for ecu in _senders(frame, description)}) or ["no ECU of this bus"]
        raise SimError(f'none of the log\'s frames come from {", ".join(ecus)}; they come from {", ".join(senders)}. Is it the right --from, and the right log?')

    return kept


def replay(bus: can.BusABC, frames: list, stop) -> None:
    """
    Description:                This Function is used to send the frames again with the gaps they were recorded with
    Parameters:                 - bus: where they go
                                - frames: the frames, in order
                                - stop: a threading.Event, set it to end the replay early
    Returns:                    - None
    Preconditions:              - None
    Side effects:               Sends the frames, blocks until the last one is sent or stop is set
    Post Conditions:            The first frame goes out right away
    Synch/Asynch:               Synch.
    """
    # every frame's time comes from the start, not from the frame before, so the waits' small delays don't add up
    first = frames[0].timestamp
    started = time.monotonic()

    for index, frame in enumerate(frames):
        if index > 0:
            left = (frame.timestamp - first) - (time.monotonic() - started)

            if stop.wait(max(0.0, left)):
                return

        bus.send(can.Message(arbitration_id=frame.arbitration_id, is_extended_id=frame.is_extended_id, data=bytes(frame.data)))


# ******************* Helpers *******************

def _frame(text: str, where: str) -> can.Message:
    # one line into a frame; the reason a line is refused says what the line should look like
    match = LINE.match(text)

    if match is None:
        raise SimError(f'{where} isn\'t a candump frame: "{text}". Each line is "(seconds) interface id#data", e.g. {EXAMPLE_LINE}.')

    timestamp, _, frame_id, data = match.group(1, 2, 3, 4)

    if data.startswith("#"):
        raise SimError(f"{where} is a CAN FD frame, but the virtual bus carries classic CAN data frames only, at most 8 bytes.")

    if data[:1] in ("R", "r"):
        raise SimError(f"{where} is a remote frame, but the virtual bus carries classic CAN data frames only, at most 8 bytes.")

    if (len(frame_id) not in (3, 8)) or (DATA.match(data) is None):
        raise SimError(f'{where} isn\'t a candump frame: "{text}". The id has 3 hex digits (8 for an extended id), the data 0..8 bytes in hex, e.g. {EXAMPLE_LINE}.')

    return can.Message(timestamp=float(timestamp), arbitration_id=int(frame_id, 16), is_extended_id=(len(frame_id) == 8), data=bytes.fromhex(data))


def _senders(frame: can.Message, description) -> list:
    # who sends this frame, by its id; an id the description doesn't know has none
    try:
        return description.senders[description.database.get_message_by_frame_id(frame.arbitration_id).name]

    except KeyError:
        return []
