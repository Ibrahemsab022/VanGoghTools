# ***************************************************************************************************
#  @file:           test_bus.py
#  @brief:          Tests for reading the bus description and packing signals the way Com does
#  @author:         Ibrahim Saber
#  @version:        1.0
#  @date:           26-11-2026
#  Last Update:     07:16 AM, Thursday, November 26, 2026
# ***************************************************************************************************
# SPDX-License-Identifier: Apache-2.0

import pytest
from conftest import EXAMPLE

from vgtsim import SimError
from vgtsim.bus import from_dict, load


def frame(signals, length=2, start=0):
    """A bus description with one frame 0x100 sent by A and received by B."""
    return {"format": 1, "channels": [{"frames": [{"name": "F", "id": 0x100, "extended": False, "length": length, "senders": ["A"], "receivers": ["B"],
                                                    "pdus": [{"name": "P", "startPosition": start, "length": length, "signals": signals}]}]}]}


def signal(name, start, length, order="MOST-SIGNIFICANT-BYTE-LAST"):
    return {"name": name, "startPosition": start, "length": length, "byteOrder": order}


def test_the_example_speed_is_little_endian_lsb_first():
    description = load(str(EXAMPLE / "sim" / "bus.json"))
    message = description.database.get_message_by_name("SpeedFrame")

    assert description.ecus == ["DashboardEcu", "SensorEcu"]
    assert [item.name for item in description.sent_by("SensorEcu")] == ["SpeedFrame"]
    assert [item.name for item in description.sent_by("DashboardEcu")] == ["WarningFrame"]
    assert message.encode({"VehicleSpeed": 0x1234}) == b"\x34\x12"
    assert message.decode(b"\x34\x12") == {"VehicleSpeed": 0x1234}


def test_big_endian_packs_like_com_does_figure_6_9():
    # [SWS_Com_00007] the layout of Com_Test.c: MSB at 7 (5 bits), 2 (10 bits), 8 (1 bit); 0x15, -3 as 10 raw bits, 1 give AF FB
    order = "MOST-SIGNIFICANT-BYTE-FIRST"
    message = from_dict(frame([signal("A", 7, 5, order), signal("B", 2, 10, order), signal("C", 8, 1, order)])).database.get_message_by_name("F")

    assert message.encode({"A": 0x15, "B": 0x3FD, "C": 1}) == b"\xaf\xfb"


def test_little_endian_packs_like_com_does_figure_6_8():
    # [SWS_Com_00007] the layout of Com_Test.c: LSB at 0 (5 bits), 5 (10 bits), 15 (1 bit); 0x13, 0x2A5, 1 are B3 D4
    message = from_dict(frame([signal("A", 0, 5), signal("B", 5, 10), signal("C", 15, 1)])).database.get_message_by_name("F")

    assert message.encode({"A": 0x13, "B": 0x2A5, "C": 1}) == b"\xb3\xd4"
    assert message.decode(b"\xb3\xd4") == {"A": 0x13, "B": 0x2A5, "C": 1}


def test_a_pdu_later_in_the_frame_moves_its_signals():
    message = from_dict(frame([signal("S", 0, 8)], length=2, start=8)).database.get_message_by_name("F")

    assert message.encode({"S": 0x7F}) == b"\x00\x7f"


def test_refuses_opaque_another_format_and_a_missing_file(tmp_path):
    with pytest.raises(SimError, match='signal "S" in the bus description has byte order OPAQUE'):
        from_dict(frame([signal("S", 0, 8, "OPAQUE")]))

    with pytest.raises(SimError, match="isn't a bus description of format 1"):
        from_dict({"format": 2})

    with pytest.raises(SimError, match='Write it with "vgt export bus <folder> --out'):
        load(str(tmp_path / "nope.json"))
