# ***************************************************************************************************
#  @file:           trace.py
#  @brief:          The live trace: one line per frame on the bus, with its signals decoded
#  @author:         Ibrahim Saber
#  @version:        1.0
#  @date:           26-11-2026
#  Last Update:     06:35 AM, Thursday, November 26, 2026
# ***************************************************************************************************
# SPDX-License-Identifier: Apache-2.0

# ******************* Imports *******************

import can

from .bus import BusDescription

# ******************* Functions *******************

def format_frame(message: can.Message, description: BusDescription, start: float) -> str:
    """
    Description:                This Function is used to write one trace line: time, id, length, bytes, then the frame's name
                                and its signals when the bus description knows the frame
    Parameters:                 - message: the received frame
                                - description: the bus description
                                - start: the time the trace started, the line shows the seconds since then
    Returns:                    - str: e.g. "    1.250  100      [2] 2A 00  SpeedFrame  VehicleSpeed=42"
    Preconditions:              - None
    Side effects:               No side effects
    Post Conditions:            A frame the description doesn't know is shown as raw bytes only
    Synch/Asynch:               Synch.
    """
    frame_id = f"{message.arbitration_id:08X}x" if message.is_extended_id else f"{message.arbitration_id:03X}"
    line = f"{message.timestamp - start:9.3f}  {frame_id:<9}  [{message.dlc}] {bytes(message.data).hex(' ').upper():<23}"

    try:
        known = description.database.get_message_by_frame_id(message.arbitration_id)

    except KeyError:
        return f"{line}  (not in the bus description)"

    values = known.decode(bytes(message.data), decode_choices=False, scaling=False)
    return f"{line}  {known.name}  " + "  ".join(f"{name}={value}" for name, value in values.items())
