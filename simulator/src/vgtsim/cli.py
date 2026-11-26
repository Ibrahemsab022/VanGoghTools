# ***************************************************************************************************
#  @file:           cli.py
#  @brief:          The vgt-sim command: rest-bus simulation of the missing ECUs plus a live trace of the bus
#  @author:         Ibrahim Saber
#  @version:        1.0
#  @date:           26-11-2026
#  Last Update:     06:35 AM, Thursday, November 26, 2026
# ***************************************************************************************************
# SPDX-License-Identifier: Apache-2.0

# ******************* Imports *******************

import argparse
import sys
import time

from . import SimError, __version__
from .bus import load
from .restbus import RestBus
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
    Description:                This Function is used to run vgt-sim: join the bus, simulate the ECUs asked for, trace every frame
    Parameters:                 - argv: the arguments, sys.argv[1:] when None
    Returns:                    - int: the exit code, 0 when it ran until --duration or Ctrl+C, 1 on an error
    Preconditions:              - None
    Side effects:               Joins the virtual bus, sends frames, prints the trace to stdout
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
    args = parser.parse_args(argv)

    try:
        return _run(args)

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
        start = time.time()
        deadline = None if args.duration is None else time.monotonic() + args.duration

        while (deadline is None) or (time.monotonic() < deadline):
            message = tracer.recv(timeout=0.1)

            if message is not None:
                print(format_frame(message, description, start), flush=True)

    except KeyboardInterrupt:
        pass

    finally:
        if restbus is not None:
            restbus.stop()
        sender.shutdown()
        tracer.shutdown()

    return 0
