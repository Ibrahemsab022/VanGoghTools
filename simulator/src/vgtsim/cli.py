# ***************************************************************************************************
#  @file:           cli.py
#  @brief:          The vgt-sim command: rest-bus simulation of the missing ECUs plus a live trace of the bus, recorded and replayed,
#                   or all of it served to the app
#  @author:         Ibrahim Saber
#  @version:        1.0
#  @date:           26-11-2026
#  Last Update:     04:02 PM, Friday, November 27, 2026
# ***************************************************************************************************
# SPDX-License-Identifier: Apache-2.0

# ******************* Imports *******************

import argparse
import sys
import threading
import time

from . import SimError, __version__
from .bus import load
from .log import frames_from, open_log, read_log, replay
from .restbus import RestBus
from .serve import DEFAULT_PORT, Server
from .trace import format_frame
from .vcan import VgtBus

# ******************* Functions *******************

def parse_assignment(text: str) -> tuple:
    """
    Description:                This Function is used to read one --set argument, SIGNAL=VALUE
    Parameters:                 - text: the argument, the value decimal or 0x hex
    Returns:                    - tuple: (signal name, int value)
    Preconditions:              - None
    Side effects:               No side effects
    Post Conditions:            None
    Synch/Asynch:               Synch.
    Throws:                     SimError when it isn't SIGNAL=VALUE with a whole number
    """
    name, equals, value = text.partition("=")

    try:
        if not equals or not name:
            raise ValueError
        return name, int(value, 0)

    except ValueError:
        raise SimError(f'--set {text}: write it as SIGNAL=VALUE with a whole number, e.g. --set VehicleSpeed=88 or --set VehicleSpeed=0x58.') from None


def main(argv=None) -> int:
    """
    Description:                This Function is used to run vgt-sim: join the bus, simulate the ECUs asked for or replay a log,
                                trace every frame, or serve it all to the app
    Parameters:                 - argv: the arguments, sys.argv[1:] when None
    Returns:                    - int: the exit code, 0 when it ran until --duration, the log's end or Ctrl+C, 1 on an error
    Preconditions:              - None
    Side effects:               Joins the virtual bus, sends frames, prints the trace to stdout, writes the --log file
    Post Conditions:            The bus connections are closed
    Synch/Asynch:               Synch.
    """
    parser = argparse.ArgumentParser(prog="vgt-sim", description="VanGoghTools simulator on the virtual CAN bus (VGT_VCAN_BUS picks the port).")
    parser.add_argument("--version", action="version", version=f"vgt-sim {__version__}")
    commands = parser.add_subparsers(dest="command", required=True)
    run = commands.add_parser("run", help="simulate ECUs that aren't running and trace the bus")
    run.add_argument("bus", help='the bus description, written by "vgt export bus"')
    run.add_argument("--simulate", action="append", default=[], metavar="ECU", help="an ECU to play, as named in the bus description (repeatable)")
    run.add_argument("--cycle", type=float, default=10.0, metavar="MS", help="how often the simulated ECUs send each frame, in ms (default 10)")
    run.add_argument("--set", action="append", default=[], metavar="SIGNAL=VALUE", help="a raw value a simulated ECU sends (repeatable, 0 until set)")
    run.add_argument("--duration", type=float, metavar="S", help="stop after this many seconds (default: until Ctrl+C)")
    run.add_argument("--log", metavar="FILE", help="record every frame into this candump log too")
    play = commands.add_parser("replay", help="play a recorded candump log back onto the bus and trace it")
    play.add_argument("bus", help='the bus description, written by "vgt export bus"')
    play.add_argument("recording", metavar="log", help='the candump log, e.g. recorded with "vgt-sim run ... --log"')
    play.add_argument("--from", dest="sources", action="append", default=[], metavar="ECU", help="replay only the frames this ECU sends (repeatable, default: all)")
    play.add_argument("--log", metavar="FILE", help="record the replay and the ECUs' answers into this candump log")
    serve = commands.add_parser("serve", help="serve the bus to the app over a local socket: frames out, set/record/replay requests in")
    serve.add_argument("bus", help='the bus description, written by "vgt export bus"')
    serve.add_argument("--simulate", action="append", default=[], metavar="ECU", help="an ECU to play, as named in the bus description (repeatable)")
    serve.add_argument("--cycle", type=float, default=10.0, metavar="MS", help="how often the simulated ECUs send each frame, in ms (default 10)")
    serve.add_argument("--set", action="append", default=[], metavar="SIGNAL=VALUE", help="a raw value a simulated ECU starts with (repeatable, 0 until set)")
    serve.add_argument("--port", type=int, default=DEFAULT_PORT, metavar="N", help=f"the TCP port on 127.0.0.1 (default {DEFAULT_PORT}, 0 picks a free one)")
    args = parser.parse_args(argv)

    try:
        return {"run": _run, "replay": _replay, "serve": _serve}[args.command](args)

    except SimError as error:
        print(f"error: {error}", file=sys.stderr)
        return 1


# ******************* Helpers *******************

def _run(args) -> int:
    # the values first, so a typo is reported before anything joins the bus
    description = load(args.bus)
    values = [parse_assignment(text) for text in args.set]

    if values and not args.simulate:
        raise SimError("--set gives values to simulated ECUs, so it needs --simulate <ECU> too.")

    # two connections: the trace hears what the rest-bus sends too, a connection never hears itself
    sender = VgtBus()
    tracer = VgtBus()
    restbus = None

    try:
        if args.simulate:
            restbus = RestBus(sender, description, args.simulate, args.cycle)

            for name, value in values:
                restbus.set(name, value)

            restbus.start()

        print(f"vgt-sim on {tracer.channel_info}, simulating {', '.join(args.simulate) or 'nothing'}", flush=True)
        deadline = None if args.duration is None else time.monotonic() + args.duration
        _trace(tracer, description, lambda: (deadline is None) or (time.monotonic() < deadline), args.log)

    except KeyboardInterrupt:
        pass

    finally:
        if restbus is not None:
            restbus.stop()
        sender.shutdown()
        tracer.shutdown()

    return 0


def _replay(args) -> int:
    # the whole log is read and filtered first, so a bad line or a wrong --from is reported before anything joins the bus
    description = load(args.bus)
    frames = frames_from(read_log(args.recording), description, args.sources)

    # like run: one connection plays, the other traces, so the trace has the replay and the ECUs' answers
    player = VgtBus()
    tracer = VgtBus()
    stop = threading.Event()
    thread = threading.Thread(target=replay, args=(player, frames, stop), name="vgtsim-replay", daemon=True)

    try:
        print(f"vgt-sim on {tracer.channel_info}, replaying {len(frames)} frames from {args.recording}", flush=True)
        thread.start()
        # a little longer than the replay, so the last frame and the answers to it are traced too
        _trace(tracer, description, thread.is_alive, args.log, linger=0.2)

    except KeyboardInterrupt:
        pass

    finally:
        stop.set()
        thread.join()
        player.shutdown()
        tracer.shutdown()

    return 0


def _serve(args) -> int:
    # like run, the values are checked before anything joins the bus
    description = load(args.bus)
    values = [parse_assignment(text) for text in args.set]

    if values and not args.simulate:
        raise SimError("--set gives values to simulated ECUs, so it needs --simulate <ECU> too.")

    server = Server(description, args.simulate, args.cycle, args.port)
    thread = threading.Thread(target=server.serve_forever, name="vgtsim-accept", daemon=True)

    try:
        for name, value in values:
            server.set(name, value)

        # the app starts serve with --port 0 and reads the port from this line
        print(f"vgt-sim serve on 127.0.0.1:{server.port}, bus port {server.bus_port}, simulating {', '.join(args.simulate) or 'nothing'}", flush=True)
        thread.start()

        # the main thread only waits, so Ctrl+C reaches it right away on every OS
        while thread.is_alive():
            thread.join(0.2)

    except KeyboardInterrupt:
        pass

    finally:
        server.close()

    return 0


def _trace(tracer, description, running, log_path, linger=0.0) -> None:
    # one trace line per frame while running() says so (then linger seconds more), each frame also into the log when asked
    log = None if log_path is None else open_log(log_path)
    start = time.time()
    end = None

    try:
        while (end is None) or (time.monotonic() < end):
            if (end is None) and not running():
                end = time.monotonic() + linger

            message = tracer.recv(timeout=0.05)

            if message is not None:
                print(format_frame(message, description, start), flush=True)

                if log is not None:
                    log.write(message)

    finally:
        if log is not None:
            log.close()
