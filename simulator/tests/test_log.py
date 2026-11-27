# ***************************************************************************************************
#  @file:           test_log.py
#  @brief:          Tests for recording and replaying the bus in the candump log format
#  @author:         Ibrahim Saber
#  @version:        1.0
#  @date:           27-11-2026
#  Last Update:     01:52 PM, Friday, November 27, 2026
# ***************************************************************************************************
# SPDX-License-Identifier: Apache-2.0

# ******************* Imports *******************

import threading
import time

import can
import pytest
from conftest import EXAMPLE

from vgtsim import SimError
from vgtsim.bench import Bench
from vgtsim.bus import load
from vgtsim.cli import main
from vgtsim.log import frames_from, open_log, read_log, replay
from vgtsim.vcan import VgtBus

# ******************* Setup *******************

BUS_JSON = str(EXAMPLE / "sim" / "bus.json")

# two SpeedFrames (VehicleSpeed 42, then 130) and a WarningFrame between them, 50 ms apart
DRIVE = "(1764230000.000000) vgt 100#2A00\n(1764230000.050000) vgt 200#00\n(1764230000.100000) vgt 100#8200\n"


def write(tmp_path, text, name="drive.log"):
    path = tmp_path / name
    path.write_text(text, encoding="utf-8")
    return str(path)


# ******************* Tests *******************

def test_reads_a_candump_log_standard_and_extended_ids(tmp_path):
    frames = read_log(write(tmp_path, DRIVE + "\n(1764230000.150000) can0 12345678#DEADBEEF\n"))

    assert [(frame.arbitration_id, frame.is_extended_id, bytes(frame.data)) for frame in frames] == [
        (0x100, False, b"\x2a\x00"), (0x200, False, b"\x00"), (0x100, False, b"\x82\x00"), (0x12345678, True, b"\xde\xad\xbe\xef")]
    assert frames[1].timestamp == pytest.approx(1764230000.05)


def test_writes_what_candump_l_writes(tmp_path):
    path = tmp_path / "out.log"

    with open_log(str(path)) as log:
        log.write(can.Message(timestamp=1764230000.25, arbitration_id=0x100, is_extended_id=False, data=b"\x2a\x00", channel=47100))
        log.write(can.Message(timestamp=1764230000.5, arbitration_id=0x1ABCDEF, is_extended_id=True, data=b"", channel=47100))

    assert path.read_text(encoding="utf-8") == "(1764230000.250000) vgt 100#2A00\n(1764230000.500000) vgt 01ABCDEF#\n"


def test_explains_a_log_it_cant_replay(tmp_path):
    with pytest.raises(SimError, match=r"can't read .*nothing.log .*vgt-sim run .* --log"):
        read_log(str(tmp_path / "nothing.log"))

    with pytest.raises(SimError, match=r"bad.log line 2 isn't a candump frame: \"100 2A00\". .*\(1764230000.000000\) vgt 100#2A00"):
        read_log(write(tmp_path, "(1764230000.000000) vgt 100#2A00\n100 2A00\n", "bad.log"))

    with pytest.raises(SimError, match=r"fd.log line 1 .* CAN FD .* classic CAN data frames only"):
        read_log(write(tmp_path, "(1764230000.000000) vgt 100##1112233\n", "fd.log"))

    with pytest.raises(SimError, match=r"remote.log line 1 is a remote frame, .* classic CAN data frames only"):
        read_log(write(tmp_path, "(1764230000.000000) vgt 100#R\n", "remote.log"))

    with pytest.raises(SimError, match=r"empty.log has no frames"):
        read_log(write(tmp_path, "\n", "empty.log"))


def test_keeps_only_the_frames_the_ecus_send(tmp_path):
    frames = read_log(write(tmp_path, DRIVE))
    description = load(BUS_JSON)

    assert [frame.arbitration_id for frame in frames_from(frames, description, ["SensorEcu"])] == [0x100, 0x100]
    assert [frame.arbitration_id for frame in frames_from(frames, description, ["DashboardEcu"])] == [0x200]
    assert len(frames_from(frames, description, [])) == 3

    with pytest.raises(SimError, match=r"Gateway isn't on this bus; its ECUs are DashboardEcu, SensorEcu"):
        frames_from(frames, description, ["Gateway"])

    with pytest.raises(SimError, match=r"none of the log's frames come from DashboardEcu; they come from SensorEcu"):
        frames_from(frames[:1], description, ["DashboardEcu"])


def test_replays_with_the_recorded_gaps_and_stops_when_asked(tmp_path, port):
    frames = read_log(write(tmp_path, DRIVE))

    with VgtBus() as sender, VgtBus() as listener:
        started = time.monotonic()
        replay(sender, frames, threading.Event())
        took = time.monotonic() - started
        heard = [listener.recv(timeout=1) for _ in frames]

        # 100 ms from the first frame to the last; Windows timers are coarse, so leave room
        assert 0.09 <= took < 0.2
        assert [bytes(frame.data) for frame in heard] == [b"\x2a\x00", b"\x00", b"\x82\x00"]

        stop = threading.Event()
        stop.set()
        replay(sender, frames, stop)
        # stopped before the first gap: only the first frame went out
        assert listener.recv(timeout=0.2) is not None
        assert listener.recv(timeout=0.2) is None


def test_vgt_sim_records_what_it_traces_and_replays_it(tmp_path, port, capsys):
    recorded = tmp_path / "recorded.log"

    assert main(["run", BUS_JSON, "--simulate", "SensorEcu", "--set", "VehicleSpeed=77", "--duration", "0.3", "--log", str(recorded)]) == 0
    frames = read_log(str(recorded))
    assert len(frames) >= 5
    assert all((frame.arbitration_id == 0x100) and (bytes(frame.data) == b"\x4d\x00") for frame in frames)

    # the replay traces the whole bus: what it plays, and what the ECUs answer
    capsys.readouterr()
    assert main(["replay", BUS_JSON, write(tmp_path, DRIVE), "--from", "SensorEcu"]) == 0
    out = capsys.readouterr().out
    assert "SpeedFrame  VehicleSpeed=42" in out
    assert "SpeedFrame  VehicleSpeed=130" in out
    assert "WarningFrame" not in out

    assert main(["replay", BUS_JSON, write(tmp_path, DRIVE), "--from", "Gateway"]) == 1
    assert "error: Gateway isn't on this bus" in capsys.readouterr().err


def test_a_bench_replays_while_a_test_waits_for_the_reaction(tmp_path, port):
    with Bench(BUS_JSON) as player, Bench(BUS_JSON) as tester:
        player.replay(write(tmp_path, DRIVE), from_ecus=["SensorEcu"])
        latency = tester.wait_for("VehicleSpeed", 130, within_ms=1000)

    # the 130 is the third frame, 100 ms after the first
    assert 50 <= latency < 1000
    assert not any("WarningFrame" in line for line in tester.trace_lines())
