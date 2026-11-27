# ***************************************************************************************************
#  @file:           test_restbus.py
#  @brief:          Tests for the rest-bus simulation and the vgt-sim command
#  @author:         Ibrahim Saber
#  @version:        1.0
#  @date:           26-11-2026
#  Last Update:     03:47 PM, Friday, November 27, 2026
# ***************************************************************************************************
# SPDX-License-Identifier: Apache-2.0

import time

import can
import pytest
from conftest import EXAMPLE

from vgtsim import SimError
from vgtsim.bus import from_dict, load
from vgtsim.cli import main
from vgtsim.restbus import RestBus
from vgtsim.trace import decode_frame
from vgtsim.vcan import VgtBus

BUS_JSON = str(EXAMPLE / "sim" / "bus.json")


def received(bus, seconds):
    """Every frame the bus hears for that long."""
    frames = []
    deadline = time.monotonic() + seconds

    while time.monotonic() < deadline:
        message = bus.recv(timeout=0.05)
        if message is not None:
            frames.append(message)

    return frames


def test_sends_every_cycle_and_a_new_value_from_the_next_one(port):
    sender = VgtBus()
    listener = VgtBus()
    restbus = RestBus(sender, load(BUS_JSON), ["SensorEcu"], cycle_ms=10)

    try:
        restbus.start()
        first = received(listener, 0.5)
        restbus.set("VehicleSpeed", 88)
        time.sleep(0.05)
        later = received(listener, 0.2)

    finally:
        restbus.stop()
        sender.shutdown()
        listener.shutdown()

    # 10 ms cycles, coarse sleeps on Windows: at least a handful in half a second
    assert len(first) >= 5
    assert {(item.arbitration_id, bytes(item.data)) for item in first} == {(0x100, b"\x00\x00")}
    assert later and all(bytes(item.data) == b"\x58\x00" for item in later)


def test_explains_what_it_cant_simulate(port):
    sender = VgtBus()

    try:
        with pytest.raises(SimError, match="Nope isn't on this bus; its ECUs are DashboardEcu, SensorEcu."):
            RestBus(sender, load(BUS_JSON), ["Nope"], 10)

        # both example ECUs send something, so a bus where B only receives
        listener = from_dict({"format": 1, "channels": [{"frames": [{"name": "F", "id": 0x100, "extended": False, "length": 1, "senders": ["A"], "receivers": ["B"],
                                                                       "pdus": [{"name": "P", "startPosition": 0, "length": 1, "signals": [{"name": "S", "startPosition": 0, "length": 8, "byteOrder": "MOST-SIGNIFICANT-BYTE-LAST"}]}]}]}]})

        with pytest.raises(SimError, match="B send no frames on this bus"):
            RestBus(sender, listener, ["B"], 10)

        restbus = RestBus(sender, load(BUS_JSON), ["SensorEcu"], 10)

        with pytest.raises(SimError, match='don\'t send a signal "Speed"; they send VehicleSpeed.'):
            restbus.set("Speed", 1)

        with pytest.raises(SimError, match="it's 16 bits, so 0..65535"):
            restbus.set("VehicleSpeed", 65536)

    finally:
        sender.shutdown()


def test_reports_its_values_and_a_frame_decodes_to_them(port):
    sender = VgtBus()
    description = load(BUS_JSON)

    try:
        restbus = RestBus(sender, description, ["SensorEcu"], cycle_ms=10)
        assert restbus.values() == {"VehicleSpeed": 0}
        restbus.set("VehicleSpeed", 88)
        assert restbus.values() == {"VehicleSpeed": 88}

    finally:
        sender.shutdown()

    assert decode_frame(can.Message(arbitration_id=0x100, is_extended_id=False, data=b"\x58\x00"), description) == ("SpeedFrame", {"VehicleSpeed": 88})
    assert decode_frame(can.Message(arbitration_id=0x7FF, is_extended_id=False, data=b""), description) is None


def test_vgt_sim_run_traces_what_it_simulates(port, capsys):
    assert main(["run", BUS_JSON, "--simulate", "SensorEcu", "--set", "VehicleSpeed=0x2A", "--duration", "0.3"]) == 0

    lines = capsys.readouterr().out.splitlines()

    assert lines[0] == f"vgt-sim on VanGoghTools virtual CAN bus 239.255.86.71:{port}, simulating SensorEcu"
    assert len(lines) > 3
    assert all(line.endswith("100        [2] 2A 00                    SpeedFrame  VehicleSpeed=42") for line in lines[1:])


def test_vgt_sim_explains_bad_arguments(port, capsys):
    assert main(["run", BUS_JSON, "--set", "VehicleSpeed=1"]) == 1
    assert main(["run", BUS_JSON, "--simulate", "SensorEcu", "--set", "VehicleSpeed"]) == 1

    assert capsys.readouterr().err.splitlines() == [
        "error: --set gives values to simulated ECUs, so it needs --simulate <ECU> too.",
        "error: --set VehicleSpeed: write it as SIGNAL=VALUE with a whole number, e.g. --set VehicleSpeed=88 or --set VehicleSpeed=0x58.",
    ]
