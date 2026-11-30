# ***************************************************************************************************
#  @file:           test_serve.py
#  @brief:          Tests for vgt-sim serve: a real TCP client watches the bus and sends requests
#  @author:         Ibrahim Saber
#  @version:        1.0
#  @date:           27-11-2026
#  Last Update:     04:05 PM, Monday, November 30, 2026
# ***************************************************************************************************
# SPDX-License-Identifier: Apache-2.0

# ******************* Imports *******************

import json
import os
import socket
import subprocess
import sys
import threading
import time

import can
import pytest
from conftest import EXAMPLE

from vgtsim import SimError, __version__
from vgtsim.bus import load
from vgtsim.log import read_log
from vgtsim.serve import Server
from vgtsim.vcan import VgtBus

# ******************* Setup *******************

BUS_JSON = str(EXAMPLE / "sim" / "bus.json")

# two SpeedFrames 50 ms apart, VehicleSpeed 42 then 130
DRIVE = "(1764230000.000000) vgt 100#2A00\n(1764230000.050000) vgt 100#8200\n"


class Client:
    """A test's connection to serve: requests out, the lines that come back read one by one."""

    def __init__(self, port):
        self.socket = socket.create_connection(("127.0.0.1", port), timeout=5)
        self.lines = self.socket.makefile("r", encoding="utf-8", newline="\n")
        # lines answer() read past while waiting for its reply, next() reads them first
        self.pending = []

    def send(self, request):
        self.socket.sendall(((request if isinstance(request, str) else json.dumps(request)) + "\n").encode("utf-8"))

    def next(self, kind, within=2.0, where=None):
        """The next line of that type (and matching where), the others in between skipped."""
        deadline = time.monotonic() + within

        while time.monotonic() < deadline:
            message = self.pending.pop(0) if self.pending else self._line(f"a {kind} line")

            if (message["type"] == kind) and ((where is None) or where(message)):
                return message

        raise AssertionError(f"no {kind} line within {within} s")

    def answer(self, request):
        """Send a request and return its ok or error line, the lines in between kept for next()."""
        self.send(request)

        while True:
            message = self._line("an answer")

            if message["type"] in ("ok", "error"):
                return message

            self.pending.append(message)

    def _line(self, expected):
        line = self.lines.readline()
        assert line, f"serve closed the connection while {expected} was expected"
        return json.loads(line)

    def close(self):
        self.lines.close()
        self.socket.close()


@pytest.fixture
def serve(port):
    """Start a Server on a free TCP port in a thread; the test gets a function that opens it, closed again at the end."""
    servers = []

    def start(simulate=("SensorEcu",)):
        server = Server(load(BUS_JSON), simulate, cycle_ms=10, port=0)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        servers.append((server, thread))
        return server

    yield start

    for server, thread in servers:
        server.close()
        thread.join(5)
        assert not thread.is_alive()


# ******************* Tests *******************

def test_says_hello_then_sends_every_frame_with_its_signals(serve):
    client = Client(serve().port)

    try:
        assert client.next("hello") == {"type": "hello", "version": __version__, "simulating": ["SensorEcu"], "values": {"VehicleSpeed": 0}}
        frame = client.next("frame")

    finally:
        client.close()

    assert frame["id"] == 0x100 and frame["extended"] is False and frame["data"] == "0000"
    assert frame["name"] == "SpeedFrame" and frame["signals"] == {"VehicleSpeed": 0}
    assert frame["sender"] == "SensorEcu"
    assert frame["t"] >= 0


def test_set_changes_what_the_simulated_ecu_sends(serve):
    client = Client(serve().port)

    try:
        client.next("hello")
        assert client.answer({"cmd": "set", "signal": "VehicleSpeed", "value": 88}) == {"type": "ok", "cmd": "set"}
        client.next("frame", where=lambda item: item["signals"] == {"VehicleSpeed": 88})

    finally:
        client.close()


def test_frames_from_others_and_unknown_ids_come_too(serve):
    client = Client(serve(simulate=()).port)
    other = VgtBus()

    try:
        assert client.next("hello")["values"] == {}
        other.send(can.Message(arbitration_id=0x200, is_extended_id=False, data=b"\x01"))
        other.send(can.Message(arbitration_id=0x1ABCDEF, is_extended_id=True, data=b"\xde\xad"))
        warning = client.next("frame")
        unknown = client.next("frame")

    finally:
        other.shutdown()
        client.close()

    assert (warning["name"], warning["signals"], warning["sender"]) == ("WarningFrame", {"OverSpeed": 1}, "DashboardEcu")
    assert unknown == {**unknown, "id": 0x1ABCDEF, "extended": True, "data": "DEAD", "name": None, "sender": None, "signals": {}}


def test_records_what_the_bus_carries_until_stop(serve, tmp_path):
    path = tmp_path / "drive.log"
    client = Client(serve().port)

    try:
        client.next("hello")
        assert client.answer({"cmd": "record", "file": str(path)}) == {"type": "ok", "cmd": "record"}
        time.sleep(0.2)
        assert client.answer({"cmd": "stop"}) == {"type": "ok", "cmd": "stop"}
        size = path.stat().st_size
        time.sleep(0.1)

    finally:
        client.close()

    frames = read_log(str(path))
    assert len(frames) >= 3
    assert {(frame.arbitration_id, bytes(frame.data)) for frame in frames} == {(0x100, b"\x00\x00")}
    assert path.stat().st_size == size


def test_replays_a_log_and_says_when_it_ended(serve, tmp_path):
    path = tmp_path / "drive.log"
    path.write_text(DRIVE, encoding="utf-8")
    client = Client(serve(simulate=()).port)

    try:
        client.next("hello")
        assert client.answer({"cmd": "replay", "file": str(path), "from": ["SensorEcu"]}) == {"type": "ok", "cmd": "replay"}
        refused = client.answer({"cmd": "replay", "file": str(path)})
        frames = [client.next("frame"), client.next("frame")]
        done = client.next("replayed")

    finally:
        client.close()

    assert refused["type"] == "error" and "still playing" in refused["message"]
    assert [frame["signals"] for frame in frames] == [{"VehicleSpeed": 42}, {"VehicleSpeed": 130}]
    assert done == {"type": "replayed", "frames": 2}


def test_bad_requests_get_an_error_that_says_why_and_the_connection_stays(serve, tmp_path):
    client = Client(serve().port)
    errors = []

    try:
        client.next("hello")

        for request in ["set VehicleSpeed 1", "[1, 2]", {"cmd": "jump"}, {"cmd": "set", "signal": "VehicleSpeed"},
                        {"cmd": "set", "signal": "VehicleSpeed", "value": True}, {"cmd": "set", "signal": "Speed", "value": 1},
                        {"cmd": "set", "signal": "VehicleSpeed", "value": 70000}, {"cmd": "stop"},
                        {"cmd": "replay", "file": str(tmp_path / "missing.log")}, {"cmd": "replay", "file": "x.log", "from": "SensorEcu"}]:
            errors.append(client.answer(request))

        assert client.answer({"cmd": "set", "signal": "VehicleSpeed", "value": 1})["type"] == "ok"

    finally:
        client.close()

    assert all(error["type"] == "error" for error in errors)
    assert [error["cmd"] for error in errors] == [None, None, "jump", "set", "set", "set", "set", "stop", "replay", "replay"]
    messages = [error["message"] for error in errors]
    assert messages[0] == 'that line isn\'t JSON: \'set VehicleSpeed 1\'. Each request is one JSON object on one line, e.g. {"cmd": "set", "signal": "FrontLeft", "value": 1}.'
    assert messages[1].startswith('a request is a JSON object with a "cmd", not list')
    assert messages[2].startswith('there\'s no command "jump"; the commands are set, record, stop, replay')
    assert messages[3] == messages[4] == 'set needs "value" as a whole number, e.g. {"cmd": "set", "signal": "FrontLeft", "value": 1}.'
    assert messages[5] == 'the simulated ECUs don\'t send a signal "Speed"; they send VehicleSpeed.'
    assert messages[6] == '70000 doesn\'t fit "VehicleSpeed": it\'s 16 bits, so 0..65535 (raw, unsigned).'
    assert messages[7].startswith("nothing is being recorded")
    assert messages[8].startswith("can't read ")
    assert messages[9].startswith('"from" is a list of ECU names')


def test_set_without_a_simulated_ecu_says_how_to_start_one(serve):
    client = Client(serve(simulate=()).port)

    try:
        client.next("hello")
        error = client.answer({"cmd": "set", "signal": "VehicleSpeed", "value": 1})

    finally:
        client.close()

    assert error["message"] == 'set "VehicleSpeed" needs an ECU to send it, but this serve simulates none. Start it with --simulate <the sending ECU>.'


def test_serves_one_client_at_a_time_then_the_next(serve):
    server = serve()
    first = Client(server.port)

    try:
        first.next("hello")
        second = Client(server.port)
        refused = json.loads(second.lines.readline())
        assert second.lines.readline() == ""
        second.close()
        assert first.answer({"cmd": "set", "signal": "VehicleSpeed", "value": 5})["type"] == "ok"

    finally:
        first.close()

    assert refused["type"] == "error" and refused["message"].startswith("vgt-sim serve already has a client")

    # the first one has gone, so the next one is served (the server notices on its next read)
    deadline = time.monotonic() + 2
    hello = None

    while (hello is None) and (time.monotonic() < deadline):
        third = Client(server.port)
        message = json.loads(third.lines.readline())

        if message["type"] == "hello":
            hello = message

        third.close()

    assert hello is not None and hello["values"] == {"VehicleSpeed": 5}


def test_a_taken_port_is_explained(serve):
    server = serve()

    with pytest.raises(SimError, match=r"can't listen on 127\.0\.0\.1:\d+ .*Pick another --port, or 0 for a free one\."):
        Server(load(BUS_JSON), (), port=server.port)


def test_vgt_sim_serve_prints_its_port_and_serves(port):
    process = subprocess.Popen([sys.executable, "-m", "vgtsim", "serve", BUS_JSON, "--simulate", "SensorEcu", "--set", "VehicleSpeed=42", "--port", "0"],
                               stdout=subprocess.PIPE, text=True, env=os.environ.copy())

    try:
        ready = process.stdout.readline().strip()
        assert ready.startswith("vgt-sim serve on 127.0.0.1:") and ready.endswith(f", bus port {port}, simulating SensorEcu")
        client = Client(int(ready.split(":")[1].split(",")[0]))

        try:
            assert client.next("hello")["values"] == {"VehicleSpeed": 42}
            assert client.next("frame")["signals"] == {"VehicleSpeed": 42}

        finally:
            client.close()

    finally:
        process.kill()
        process.wait()


def test_vgt_sim_serve_explains_bad_arguments(port):
    # a subprocess with a timeout: a check that's missing would serve forever instead of failing
    def errors(*arguments):
        result = subprocess.run([sys.executable, "-m", "vgtsim", "serve", BUS_JSON, *arguments], capture_output=True, text=True, timeout=10)
        return result.returncode, result.stderr.splitlines()

    assert errors("--set", "VehicleSpeed=1") == (1, ["error: --set gives values to simulated ECUs, so it needs --simulate <ECU> too."])
    assert errors("--simulate", "SensorEcu", "--set", "VehicleSpeed=70000", "--port", "0") == (1, ['error: 70000 doesn\'t fit "VehicleSpeed": it\'s 16 bits, so 0..65535 (raw, unsigned).'])
