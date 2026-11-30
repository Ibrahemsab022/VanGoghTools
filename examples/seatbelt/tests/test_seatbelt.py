# ***************************************************************************************************
#  @file:           test_seatbelt.py
#  @brief:          The seatbelt reminder, tested from the bus: the simulator plays SeatEcu and sits down, buckles up
#  @author:         Ibrahim Saber
#  @version:        1.0
#  @date:           30-11-2026
#  Last Update:     09:04 PM, Monday, November 30, 2026
# ***************************************************************************************************
# SPDX-License-Identifier: Apache-2.0
#
# Build ClusterEcu first (commands.txt step 13), then run this with the simulator installed:
#   vgt build . --package /ClusterEcu_Bsw --src src --out build/ClusterEcu
#   pytest tests --html=reports/seatbelt.html --junitxml=reports/seatbelt.xml

# ******************* Imports *******************

import os
import sys
from pathlib import Path

import pytest

# ******************* Setup *******************

EXAMPLE = Path(__file__).resolve().parents[1]
BUS_JSON = str(EXAMPLE / "sim" / "bus.json")
CLUSTER = EXAMPLE / "build" / "ClusterEcu" / ("ClusterEcu.exe" if sys.platform == "win32" else "ClusterEcu")

# in CI a missing executable is a failure, not a skip (the same rule as the other examples' tests)
if (not CLUSTER.exists()) and (os.environ.get("VGT_REQUIRE_GCC") == "1"):
    raise RuntimeError(f"VGT_REQUIRE_GCC=1 but {CLUSTER} isn't built. Run the vgt build command at the top of this file.")

pytestmark = pytest.mark.skipif(not CLUSTER.exists(), reason=f"{CLUSTER.name} isn't built yet: run the vgt build command at the top of this file")

# the reminder reads the seat every 10 ms and the simulator sends it every 10 ms, so 100 ms leaves plenty of room
REACTION_MS = 100

# the first reminder frame comes once the ECU booted
STARTUP_MS = 2000

# ******************* Tests *******************


def test_the_reminder_is_on_only_for_an_occupied_seat_without_a_buckled_belt(vgt_bench):
    bench = vgt_bench(BUS_JSON, simulate=["SeatEcu"])
    bench.start_ecu(str(CLUSTER))

    # booted, nobody there: off
    bench.wait_for("Reminder", 0, within_ms=STARTUP_MS)

    # someone sits down without buckling up: on
    bench.set("Occupied", 1)
    bench.wait_for("Reminder", 1, within_ms=REACTION_MS)

    # the belt is buckled: off
    bench.set("Buckled", 1)
    bench.wait_for("Reminder", 0, within_ms=REACTION_MS)

    # they get out with the belt still buckled (a bag on the seat, say): still off
    bench.set("Occupied", 0)
    bench.wait_for("Reminder", 0, within_ms=REACTION_MS)

    # an empty seat with an unbuckled belt: off too, only an occupied seat counts
    bench.set("Buckled", 0)
    bench.wait_for("Reminder", 0, within_ms=REACTION_MS)
