# ***************************************************************************************************
#  @file:           bus.py
#  @brief:          Reads the bus description ("vgt export bus") into a cantools database to pack and unpack frames
#  @author:         Ibrahim Saber
#  @version:        1.0
#  @date:           26-11-2026
#  Last Update:     06:35 AM, Thursday, November 26, 2026
# ***************************************************************************************************
# SPDX-License-Identifier: Apache-2.0

# ******************* Imports *******************

import json
from dataclasses import dataclass, field

import cantools

from . import SimError

# ******************* Defines *******************

FORMAT = 1

# the byte orders of an I-SIGNAL-TO-I-PDU-MAPPING (TPS_SystemTemplate), as cantools names them
BYTE_ORDERS = {"MOST-SIGNIFICANT-BYTE-LAST": "little_endian", "MOST-SIGNIFICANT-BYTE-FIRST": "big_endian"}


# ******************* Classes *******************

@dataclass
class BusDescription:
    """The frames of one system's CAN bus: cantools messages, and which ECU sends and receives each one."""

    database: cantools.database.can.Database
    senders: dict = field(default_factory=dict)
    receivers: dict = field(default_factory=dict)

    @property
    def ecus(self) -> list:
        """Every ECU that sends or receives on the bus, sorted."""
        return sorted({ecu for names in [*self.senders.values(), *self.receivers.values()] for ecu in names})

    def sent_by(self, ecu: str) -> list:
        """The messages one ECU sends, by CAN id."""
        return sorted((message for message in self.database.messages if ecu in self.senders[message.name]), key=lambda message: message.frame_id)


# ******************* Functions *******************

def load(path: str) -> BusDescription:
    """
    Description:                This Function is used to read a bus.json written by "vgt export bus"
    Parameters:                 - path: the file
    Returns:                    - BusDescription: the frames with their signals
    Preconditions:              - None
    Side effects:               Reads the file
    Post Conditions:            None
    Synch/Asynch:               Synch.
    Throws:                     SimError when the file is missing, isn't JSON or isn't a bus description
    """
    try:
        with open(path, encoding="utf-8") as file:
            data = json.load(file)

    except OSError as error:
        raise SimError(f'can\'t read {path} ({error.strerror}). Write it with "vgt export bus <folder> --out {path}".') from error

    except json.JSONDecodeError as error:
        raise SimError(f"{path} isn't JSON ({error}). Write it again with \"vgt export bus\".") from error

    return from_dict(data, path)


def from_dict(data: dict, source: str = "the bus description") -> BusDescription:
    """
    Description:                This Function is used to build the cantools database from the parsed bus description
    Parameters:                 - data: the parsed JSON
                                - source: its name, for the error messages
    Returns:                    - BusDescription: the frames with their signals
    Preconditions:              - None
    Side effects:               No side effects
    Post Conditions:            Every signal is an unsigned raw value, the system description has no data types
    Synch/Asynch:               Synch.
    Throws:                     SimError for another format version or a byte order the simulator can't pack
    """
    if not isinstance(data, dict) or data.get("format") != FORMAT:
        raise SimError(f'{source} isn\'t a bus description of format {FORMAT}. Write it with this version of "vgt export bus".')

    description = BusDescription(cantools.database.can.Database())

    for channel in data["channels"]:
        for frame in channel["frames"]:
            description.database.messages.append(_message(frame, source))
            description.senders[frame["name"]] = list(frame["senders"])
            description.receivers[frame["name"]] = list(frame["receivers"])

    description.database.refresh()
    return description


# ******************* Helpers *******************

def _message(frame: dict, source: str) -> cantools.database.can.Message:
    """
    Description:                This Function is used to turn one frame of the description into a cantools message
    Parameters:                 - frame: the frame's JSON object
                                - source: the file name, for the error messages
    Returns:                    - cantools.database.can.Message: the frame and its signals
    Preconditions:              - None
    Side effects:               No side effects
    Post Conditions:            The start bits are the frame's, the PDU's start position added. Both count bits "sawtooth" like
                                Com does [SWS_Com_00007]: little endian from the LSB, big endian from the MSB, as cantools does
    Synch/Asynch:               Synch.
    Throws:                     SimError for an OPAQUE or unknown byte order
    """
    signals = []

    for pdu in frame["pdus"]:
        for signal in pdu["signals"]:
            byte_order = BYTE_ORDERS.get(signal["byteOrder"])

            if byte_order is None:
                raise SimError(f'signal "{signal["name"]}" in {source} has byte order {signal["byteOrder"]}. The simulator packs integer signals only, '
                               "little endian (MOST-SIGNIFICANT-BYTE-LAST) or big endian (MOST-SIGNIFICANT-BYTE-FIRST).")

            signals.append(cantools.database.can.Signal(name=signal["name"], start=pdu["startPosition"] + signal["startPosition"],
                                                        length=signal["length"], byte_order=byte_order, is_signed=False))

    return cantools.database.can.Message(frame_id=frame["id"], name=frame["name"], length=frame["length"], signals=signals,
                                         is_extended_frame=frame["extended"], senders=list(frame["senders"]))
