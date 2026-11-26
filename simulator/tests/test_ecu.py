# ***************************************************************************************************
#  @file:           test_ecu.py
#  @brief:          End to end: the simulator against the example's real virtual ECUs, built by vgt (roadmap T1)
#  @author:         Ibrahim Saber
#  @version:        1.0
#  @date:           26-11-2026
#  Last Update:     06:35 AM, Thursday, November 26, 2026
# ***************************************************************************************************
# SPDX-License-Identifier: Apache-2.0

# ******************* Imports *******************

import os
import queue
import re
import shutil
import subprocess
import sys
import threading
import time

import pytest
from conftest import EXAMPLE, REPO

from vgtsim.bus import load
from vgtsim.restbus import RestBus
from vgtsim.vcan import VgtBus

# ******************* Setup *******************

CLI = REPO / "packages" / "cli" / "dist" / "main.js"
PROBE = REPO / "runtime" / "EcuM" / "test" / "Probe_Dashboard.c"


def _runs(command):
    try:
        return subprocess.run([command, "--version"], capture_output=True).returncode == 0
    except OSError:
        return False


# GNU make is "mingw32-make" in a plain MinGW install
MAKE = next((name for name in ("make", "mingw32-make") if _runs(name)), None)
MISSING = [what for what, ok in (("gcc", _runs("gcc")), ("make", MAKE is not None), ("node", _runs("node")), ("the built vgt CLI", CLI.exists())) if not ok]

# CI sets VGT_REQUIRE_GCC=1: there a missing tool is a failure, never a quiet skip
if MISSING and os.environ.get("VGT_REQUIRE_GCC") == "1":
    raise RuntimeError(f"VGT_REQUIRE_GCC=1 but {', '.join(MISSING)} is missing. Run \"npm run build\" and put gcc and make on the PATH.")

pytestmark = pytest.mark.skipif(bool(MISSING), reason=f"{', '.join(MISSING)} missing: install gcc and make, run \"npm run build\"")

TIMEOUT = 30.0


# ******************* Helpers *******************

def vgt(*args, cwd):
    """Runs the vgt CLI; its output on failure."""
    result = subprocess.run(["node", str(CLI), *args], cwd=cwd, capture_output=True, text=True)
    assert result.returncode == 0, result.stdout + result.stderr


def exe(work, ecu):
    return str(work / ecu / (f"{ecu}.exe" if sys.platform == "win32" else ecu))


@pytest.fixture(scope="module")
def work(tmp_path_factory):
    """The example's model (DashboardEcu's Os with the probe's PostTaskHook on), its src/ plus the probe, both ECUs built, bus.json."""
    work = tmp_path_factory.mktemp("vgt-sim-ecu")
    (work / "model").mkdir()
    (work / "app").mkdir()

    for path in EXAMPLE.glob("*.arxml"):
        text = path.read_text(encoding="utf-8")

        if path.name == "DashboardEcu_Bsw.arxml":
            hooked = re.sub(r"(OsHooks/OsPostTaskHook</DEFINITION-REF>\s*<VALUE>)false", r"\1true", text)
            assert hooked != text
            text = hooked
        (work / "model" / path.name).write_text(text, encoding="utf-8", newline="")

    for path in [*(EXAMPLE / "src").glob("*.c"), PROBE]:
        shutil.copy(path, work / "app")

    # SensorEcu with "vgt build"; DashboardEcu generated, then made with the probe in place of Dashboard.c
    vgt("build", "model", "--package", "/SensorEcu_Bsw", "--src", "app", "--out", "SensorEcu", cwd=work)
    vgt("generate", "build", "model", "--package", "/DashboardEcu_Bsw", "--src", "app", "--out", "DashboardEcu", cwd=work)
    made = subprocess.run([MAKE, "-s", "-C", "DashboardEcu", "APP_SRCS=../app/Probe_Dashboard.c"], cwd=work, capture_output=True, text=True)
    assert made.returncode == 0, made.stdout + made.stderr
    vgt("export", "bus", "model", "--out", "bus.json", cwd=work)
    return work


def lines_of(process):
    """A queue that gets every stdout line of the process, read in a thread."""
    lines = queue.Queue()
    threading.Thread(target=lambda: [lines.put(line.rstrip("\r\n")) for line in process.stdout], daemon=True).start()
    return lines


# ******************* Tests *******************

def test_the_simulator_plays_sensorecu_and_the_real_dashboardecu_shows_its_speeds(work, port):
    dashboard = subprocess.Popen([exe(work, "DashboardEcu")], stdout=subprocess.PIPE, text=True)
    sender = VgtBus()
    restbus = RestBus(sender, load(str(work / "bus.json")), ["SensorEcu"], cycle_ms=10)
    shown = []

    try:
        lines = lines_of(dashboard)
        restbus.start()

        # the probe prints each new speed the dashboard shows once
        for speed in (10, 20, 30):
            restbus.set("VehicleSpeed", speed)
            deadline = time.monotonic() + TIMEOUT

            while (f"speed {speed}" not in shown) and (time.monotonic() < deadline):
                try:
                    shown.append(lines.get(timeout=0.5))
                except queue.Empty:
                    pass

    finally:
        restbus.stop()
        sender.shutdown()
        dashboard.kill()
        dashboard.wait()

    assert shown == ["speed 10", "speed 20", "speed 30"]


def test_the_trace_decodes_the_rising_speed_of_the_real_sensorecu(work, port):
    trace = subprocess.Popen([sys.executable, "-m", "vgtsim", "run", str(work / "bus.json"), "--duration", "1.5"], stdout=subprocess.PIPE, text=True)

    try:
        lines = lines_of(trace)
        assert lines.get(timeout=TIMEOUT).startswith("vgt-sim on VanGoghTools virtual CAN bus")
        sensor = subprocess.Popen([exe(work, "SensorEcu")], stdout=subprocess.DEVNULL)

        try:
            assert trace.wait(timeout=TIMEOUT) == 0

        finally:
            sensor.kill()
            sensor.wait()

    finally:
        trace.kill()

    speeds = []

    while not lines.empty():
        line = lines.get()
        match = re.search(r"  100        \[2\] [0-9A-F ]+  SpeedFrame  VehicleSpeed=(\d+)$", line)
        assert match, line
        speeds.append(int(match.group(1)))

    # the sensor adds 1 km/h every 10 ms run and starts over after 250 (2.5 s), so 1.5 s never wraps; a slow Windows
    # timer may send a value twice, so "never falls" and "rises"
    assert len(speeds) >= 10
    assert all(later >= earlier for earlier, later in zip(speeds, speeds[1:], strict=False))
    assert speeds[-1] > speeds[0]
