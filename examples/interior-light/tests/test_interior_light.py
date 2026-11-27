# ***************************************************************************************************
#  @file:           test_interior_light.py
#  @brief:          The interior lamp, tested from the bus: the simulator plays DoorEcu and opens the doors
#  @author:         Ibrahim Saber
#  @version:        1.0
#  @date:           27-11-2026
#  Last Update:     03:24 PM, Friday, November 27, 2026
# ***************************************************************************************************
# SPDX-License-Identifier: Apache-2.0
#
# Build BodyEcu first (commands.txt step 13), then run this with the simulator installed:
#   vgt build . --package /BodyEcu_Bsw --src src --out build/BodyEcu
#   pytest tests --html=reports/interior-light.html --junitxml=reports/interior-light.xml

# ******************* Imports *******************

import os
import sys
import time
from pathlib import Path

import pytest

# ******************* Setup *******************

EXAMPLE = Path(__file__).resolve().parents[1]
BUS_JSON = str(EXAMPLE / "sim" / "bus.json")
BODY = EXAMPLE / "build" / "BodyEcu" / ("BodyEcu.exe" if sys.platform == "win32" else "BodyEcu")

# in CI a missing executable is a failure, not a skip (the same rule as the dashboard test)
if (not BODY.exists()) and (os.environ.get("VGT_REQUIRE_GCC") == "1"):
    raise RuntimeError(f"VGT_REQUIRE_GCC=1 but {BODY} isn't built. Run the vgt build command at the top of this file.")

pytestmark = pytest.mark.skipif(not BODY.exists(), reason=f"{BODY.name} isn't built yet: run the vgt build command at the top of this file")

# the light reads the doors every 10 ms and the simulator sends them every 10 ms, so 100 ms leaves plenty of room
REACTION_MS = 100

# the first lamp frame comes once the ECU booted
STARTUP_MS = 2000

# ******************* Tests *******************


def test_the_lamp_is_on_while_any_door_is_open(vgt_bench):
    bench = vgt_bench(BUS_JSON, simulate=["DoorEcu"])
    bench.start_ecu(str(BODY))

    # booted, every door closed: the lamp is off
    bench.wait_for("LampState", 0, within_ms=STARTUP_MS)

    # one door opens and closes again
    bench.set("FrontLeft", 1)
    bench.wait_for("LampState", 1, within_ms=REACTION_MS)
    bench.set("FrontLeft", 0)
    bench.wait_for("LampState", 0, within_ms=REACTION_MS)

    # another bit of the same byte: each door counts, not only the first
    bench.set("RearRight", 1)
    bench.wait_for("LampState", 1, within_ms=REACTION_MS)

    # two doors open, one of them closes: the lamp stays on, still on well after the reaction time
    bench.set("FrontRight", 1)
    bench.set("RearRight", 0)
    time.sleep(REACTION_MS / 1000)
    bench.wait_for("LampState", 1, within_ms=REACTION_MS)

    # the last one closes: off
    bench.set("FrontRight", 0)
    bench.wait_for("LampState", 0, within_ms=REACTION_MS)
