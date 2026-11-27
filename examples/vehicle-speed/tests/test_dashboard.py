# ***************************************************************************************************
#  @file:           test_dashboard.py
#  @brief:          The dashboard's over-speed warning, tested from the bus: the simulator plays SensorEcu
#  @author:         Ibrahim Saber
#  @version:        1.0
#  @date:           26-11-2026
#  Last Update:     01:52 PM, Friday, November 27, 2026
# ***************************************************************************************************
# SPDX-License-Identifier: Apache-2.0
#
# Build the dashboard first (commands.txt step 13), then run this with the simulator installed:
#   vgt build . --package /DashboardEcu_Bsw --src src --out build/DashboardEcu
#   pytest tests --html=reports/dashboard.html --junitxml=reports/dashboard.xml

# ******************* Imports *******************

import os
import sys
from pathlib import Path

import pytest

# ******************* Setup *******************

EXAMPLE = Path(__file__).resolve().parents[1]
BUS_JSON = str(EXAMPLE / "sim" / "bus.json")
# 2 s of the real SensorEcu and DashboardEcu, recorded with "vgt-sim run sim/bus.json --duration 2 --log sim/drive.log":
# the speed climbs from 19 km/h and passes the limit about 1 s in
DRIVE_LOG = str(EXAMPLE / "sim" / "drive.log")
DASHBOARD = EXAMPLE / "build" / "DashboardEcu" / ("DashboardEcu.exe" if sys.platform == "win32" else "DashboardEcu")

# CI sets VGT_REQUIRE_GCC=1: there a missing ECU is a failure, never a quiet skip
if (not DASHBOARD.exists()) and (os.environ.get("VGT_REQUIRE_GCC") == "1"):
    raise RuntimeError(f"VGT_REQUIRE_GCC=1 but {DASHBOARD} isn't built. Run the vgt build command at the top of this file.")

pytestmark = pytest.mark.skipif(not DASHBOARD.exists(), reason=f"{DASHBOARD.name} isn't built yet: run the vgt build command at the top of this file")

# the dashboard warns above this speed (Dashboard.c), 120 km/h itself is still fine
LIMIT = 120

# [SWS_Com_00625] Com sends the warning's DIRECT I-PDU in its next main function (Task_Bsw, every 10 ms), and the
# rest-bus sends the speed every 10 ms: about 20 ms from stimulus to reaction, 100 ms leaves room for slow timers
REACTION_MS = 100

# the ECU has to boot and join the bus before its first frame
STARTUP_MS = 2000


# ******************* Tests *******************

def test_the_dashboard_warns_only_above_the_limit_and_in_time(vgt_bench):
    bench = vgt_bench(BUS_JSON, simulate=["SensorEcu"])
    bench.start_ecu(str(DASHBOARD))

    # booted and quiet at a normal speed
    bench.set("VehicleSpeed", 50)
    bench.wait_for("OverSpeed", 0, within_ms=STARTUP_MS)

    # too fast: the warning comes on; wait_for fails the test when it takes longer than the reaction time
    bench.set("VehicleSpeed", LIMIT + 10)
    bench.wait_for("OverSpeed", 1, within_ms=REACTION_MS)

    # exactly at the limit: it goes off again
    bench.set("VehicleSpeed", LIMIT)
    bench.wait_for("OverSpeed", 0, within_ms=REACTION_MS)


def test_a_recorded_drive_turns_the_warning_on_once_it_passes_the_limit(vgt_bench):
    bench = vgt_bench(BUS_JSON)
    bench.start_ecu(str(DASHBOARD))

    # only SensorEcu's speeds: the dashboard under test sends its own warnings, the recorded ones would come twice
    bench.replay(DRIVE_LOG, from_ecus=["SensorEcu"])

    # quiet while the recorded speed is still below the limit, then the warning about 1 s into the drive
    bench.wait_for("OverSpeed", 0, within_ms=STARTUP_MS)
    bench.wait_for("OverSpeed", 1, within_ms=STARTUP_MS)
