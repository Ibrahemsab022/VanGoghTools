# ***************************************************************************************************
#  @file:           serve.py
#  @brief:          vgt-sim serve: the virtual bus over a local socket, so the app can watch it and act on it
#  @author:         Ibrahim Saber
#  @version:        1.0
#  @date:           27-11-2026
#  Last Update:     04:05 PM, Monday, November 30, 2026
# ***************************************************************************************************
# SPDX-License-Identifier: Apache-2.0

# The protocol is VanGoghTools' own: TCP on 127.0.0.1, one JSON object per line (UTF-8, "\n"), one client at a time.
# Values are raw and unsigned, the same as --set and the trace.
#   serve -> client: {"type": "hello", "version", "simulating": [ECU], "values": {signal: raw}}  once, on connect
#                    {"type": "frame", "t", "id", "extended", "data": "2A00", "name", "sender", "signals": {signal: raw}}  every frame
#                    ("sender" is the frame's senders in bus.json, comma-separated; name and sender are null for an unknown id)
#                    {"type": "ok", "cmd"}  after a good request
#                    {"type": "replayed", "frames"}  when a replay has ended
#                    {"type": "error", "message", "cmd"}  a request that can't be done, the message says why
#   client -> serve: {"cmd": "set", "signal": "FrontLeft", "value": 1}
#                    {"cmd": "record", "file": "drive.log"}   {"cmd": "stop"}
#                    {"cmd": "replay", "file": "drive.log", "from": ["DoorEcu"]}   ("from" may be left out)

# ******************* Imports *******************

import json
import socket
import threading
import time

from . import SimError, __version__
from .bus import BusDescription
from .log import frames_from, open_log, read_log, replay
from .restbus import RestBus
from .trace import decode_frame
from .vcan import VgtBus

# ******************* Defines *******************

HOST = "127.0.0.1"
DEFAULT_PORT = 47200

# a correct line for each command, shown when a request is wrong
EXAMPLES = {
    "set": '{"cmd": "set", "signal": "FrontLeft", "value": 1}',
    "record": '{"cmd": "record", "file": "drive.log"}',
    "stop": '{"cmd": "stop"}',
    "replay": '{"cmd": "replay", "file": "drive.log", "from": ["DoorEcu"]}',
}


# ******************* Classes *******************

class Server:
    """The bus for one client at a time: every frame goes out to it, its requests set values, record and replay."""

    def __init__(self, description: BusDescription, simulate=(), cycle_ms: float = 10.0, port: int = DEFAULT_PORT):
        """
        Description:                This Function is used to join the bus and open the socket, without serving yet
        Parameters:                 - description: the bus description
                                    - simulate: the ECUs to play (none: only watch, record and replay)
                                    - cycle_ms: how often the simulated ECUs send each frame, in ms
                                    - port: the TCP port on 127.0.0.1, 0 picks a free one (self.port says which)
        Returns:                    - None
        Preconditions:              - None
        Side effects:               Joins the virtual bus twice, listens on the port
        Post Conditions:            Nothing is sent until serve_forever(); every simulated signal is 0 until set
        Synch/Asynch:               Synch.
        Throws:                     SimError for an ECU that can't be simulated or a port that's taken
        """
        self.description = description
        self.simulate = list(simulate)
        # one lock for the client socket and the log: the bus thread, the client's thread and replays all use them
        self._lock = threading.Lock()
        self._client = None
        self._reader = None
        self._log = None
        self._replay = None
        self._stop = threading.Event()
        self._start = time.time()
        self._thread = threading.Thread(target=self._forward, name="vgtsim-serve", daemon=True)
        self._restbus = None
        self._socket = None
        self._sender = VgtBus()
        self._listener = VgtBus()

        try:
            if self.simulate:
                self._restbus = RestBus(self._sender, description, self.simulate, cycle_ms)

            self._socket = socket.create_server((HOST, port))

        except OSError as error:
            self.close()
            raise SimError(f"can't listen on {HOST}:{port} ({error.strerror}). Is another vgt-sim serve using it? Pick another --port, or 0 for a free one.") from error

        except SimError:
            self.close()
            raise

        # a short accept timeout, so the loop sees close(): closing a socket doesn't wake accept() on every OS
        self._socket.settimeout(0.05)
        self.port = self._socket.getsockname()[1]

    @property
    def bus_port(self) -> int:
        """The virtual bus' port (VGT_VCAN_BUS or the default), the one the ECUs have to use too."""
        return self._listener.port

    def set(self, signal: str, value: int) -> None:
        """
        Description:                This Function is used to change a value a simulated ECU sends, the same as a set request
        Parameters:                 - signal: the I-signal's name, as in bus.json
                                    - value: the raw value, unsigned
        Returns:                    - None
        Preconditions:              - None
        Side effects:               Changes what the rest-bus sends from its next cycle on
        Post Conditions:            None
        Synch/Asynch:               Synch.
        Throws:                     SimError when no simulated ECU sends it, or the value doesn't fit
        """
        self._cmd_set({"cmd": "set", "signal": signal, "value": value})

    def serve_forever(self) -> None:
        """
        Description:                This Function is used to start the rest-bus and serve one client after the other
        Parameters:                 - None
        Returns:                    - None
        Preconditions:              - Not closed
        Side effects:               Sends the simulated frames, forwards the bus to the client, carries out its requests
        Post Conditions:            Returns once close() is called from another thread
        Synch/Asynch:               Synch.
        """
        # under the lock, so a close() from another thread comes either before (nothing starts) or after (it stops what started)
        with self._lock:
            if self._stop.is_set():
                return

            self._thread.start()

            if self._restbus is not None:
                self._restbus.start()

        while not self._stop.is_set():
            try:
                connection, _ = self._socket.accept()

            except TimeoutError:
                continue

            except OSError:
                # close() closed the socket
                return

            self._welcome(connection)

    def close(self) -> None:
        """
        Description:                This Function is used to stop everything and leave the bus
        Parameters:                 - None
        Returns:                    - None
        Preconditions:              - None
        Side effects:               Stops the rest-bus, a replay and a recording, disconnects the client, closes the sockets
        Post Conditions:            serve_forever() returns
        Synch/Asynch:               Synch.
        """
        with self._lock:
            self._stop.set()

        if self._restbus is not None:
            self._restbus.stop()

        for thread in (self._thread, self._replay):
            if (thread is not None) and thread.is_alive():
                thread.join()

        with self._lock:
            if self._client is not None:
                # shutdown wakes the client's thread from its read, close alone doesn't on every OS
                _shutdown(self._client)

            if self._log is not None:
                self._log.close()
                self._log = None

        if self._reader is not None:
            self._reader.join()

        if self._socket is not None:
            self._socket.close()

        self._sender.shutdown()
        self._listener.shutdown()

    # ******************* Helpers *******************

    def _welcome(self, connection) -> None:
        # the first client gets hello and a thread for its requests; another one, while it's there, gets an error and is closed
        with self._lock:
            busy = self._client is not None

            if not busy:
                self._client = connection

        if busy:
            message = {"type": "error", "message": "vgt-sim serve already has a client; it serves one at a time. Close the other one first, or start another serve with --port 0."}

            with connection:
                try:
                    connection.sendall((json.dumps(message) + "\n").encode("utf-8"))

                except OSError:
                    pass

            return

        self._send({"type": "hello", "version": __version__, "simulating": self.simulate, "values": {} if self._restbus is None else self._restbus.values()})
        self._reader = threading.Thread(target=self._read, args=(connection,), name="vgtsim-client", daemon=True)
        self._reader.start()

    def _read(self, connection) -> None:
        # the client's requests line by line until it leaves, then the next client may come
        try:
            for line in connection.makefile("r", encoding="utf-8", newline="\n"):
                if line.strip():
                    self._request(line)

        except (OSError, UnicodeDecodeError):
            # the client went away mid-line, or sent something that isn't text: either way it's done
            pass

        finally:
            with self._lock:
                self._client = None

            connection.close()

    def _request(self, line: str) -> None:
        # one request line: check it, carry it out, answer ok or error
        cmd = None

        try:
            try:
                request = json.loads(line)

            except json.JSONDecodeError:
                raise SimError(f'that line isn\'t JSON: {line.strip()!r}. Each request is one JSON object on one line, e.g. {EXAMPLES["set"]}.') from None

            if not isinstance(request, dict):
                raise SimError(f'a request is a JSON object with a "cmd", not {type(request).__name__}, e.g. {EXAMPLES["set"]}.')

            cmd = request.get("cmd")

            if cmd not in EXAMPLES:
                raise SimError(f'there\'s no command {json.dumps(cmd)}; the commands are {", ".join(EXAMPLES)}, e.g. {EXAMPLES["set"]}.')

            getattr(self, f"_cmd_{cmd}")(request)
            self._send({"type": "ok", "cmd": cmd})

        except SimError as error:
            self._send({"type": "error", "cmd": cmd, "message": str(error)})

    def _cmd_set(self, request: dict) -> None:
        signal = _field(request, "signal", str)
        value = _field(request, "value", int)

        if self._restbus is None:
            raise SimError(f'set "{signal}" needs an ECU to send it, but this serve simulates none. Start it with --simulate <the sending ECU>.')

        self._restbus.set(signal, value)

    def _cmd_record(self, request: dict) -> None:
        path = _field(request, "file", str)

        with self._lock:
            if self._log is not None:
                raise SimError(f'it\'s recording already. Send {EXAMPLES["stop"]} first, then record again.')

            self._log = open_log(path)

    def _cmd_stop(self, request: dict) -> None:
        with self._lock:
            if self._log is None:
                raise SimError(f'nothing is being recorded, so there\'s nothing to stop. Start a recording with {EXAMPLES["record"]}.')

            self._log.close()
            self._log = None

    def _cmd_replay(self, request: dict) -> None:
        path = _field(request, "file", str)
        sources = request.get("from", [])

        if not (isinstance(sources, list) and all(isinstance(item, str) for item in sources)):
            raise SimError(f'"from" is a list of ECU names, e.g. {EXAMPLES["replay"]}; leave it out to replay every frame.')

        if (self._replay is not None) and self._replay.is_alive():
            raise SimError("a replay is still playing; wait for its \"replayed\" line, then replay again.")

        frames = frames_from(read_log(path), self.description, sources)
        self._replay = threading.Thread(target=self._play, args=(frames,), name="vgtsim-replay", daemon=True)
        self._replay.start()

    def _play(self, frames: list) -> None:
        replay(self._sender, frames, self._stop)

        # like "vgt-sim replay": a little longer, so the last frame and the answers to it come before "replayed"
        if not self._stop.wait(0.2):
            self._send({"type": "replayed", "frames": len(frames)})

    def _forward(self) -> None:
        # every frame on the bus: into the recording, then to the client; short timeouts so close() never waits long
        while not self._stop.is_set():
            frame = self._listener.recv(timeout=0.05)

            if frame is None:
                continue

            decoded = decode_frame(frame, self.description)
            name, signals = (None, {}) if decoded is None else decoded

            # who sends it according to bus.json, the virtual bus itself doesn't know
            sender = None if name is None else ", ".join(self.description.senders[name])

            with self._lock:
                if self._log is not None:
                    self._log.write(frame)

            self._send({"type": "frame", "t": round(frame.timestamp - self._start, 6), "id": frame.arbitration_id, "extended": frame.is_extended_id,
                        "data": bytes(frame.data).hex().upper(), "name": name, "sender": sender, "signals": signals})

    def _send(self, message: dict) -> None:
        # one line to the client, if there is one; a client that's gone is noticed by the request loop
        with self._lock:
            if self._client is None:
                return

            try:
                self._client.sendall((json.dumps(message) + "\n").encode("utf-8"))

            except OSError:
                pass


# ******************* Functions *******************

def _shutdown(connection) -> None:
    # ends both directions; the client may have gone already
    try:
        connection.shutdown(socket.SHUT_RDWR)

    except OSError:
        pass


def _field(request: dict, name: str, kind: type):
    # a field the command needs, of the right JSON type (true/false aren't numbers here, even though Python says so)
    value = request.get(name)

    if (value is None) or (not isinstance(value, kind)) or (isinstance(value, bool) and kind is not bool):
        what = "a whole number" if kind is int else "a string"
        raise SimError(f'{request["cmd"]} needs "{name}" as {what}, e.g. {EXAMPLES[request["cmd"]]}.')

    return value
