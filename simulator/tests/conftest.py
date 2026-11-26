# ***************************************************************************************************
#  @file:           conftest.py
#  @brief:          Shared test fixtures: a bus port of each test's own, the repository's paths
#  @author:         Ibrahim Saber
#  @version:        1.0
#  @date:           26-11-2026
#  Last Update:     06:35 AM, Thursday, November 26, 2026
# ***************************************************************************************************
# SPDX-License-Identifier: Apache-2.0

import random
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
EXAMPLE = REPO / "examples" / "vehicle-speed"


@pytest.fixture
def port(monkeypatch) -> int:
    """A bus of this test's own (VGT_VCAN_BUS), so parallel runs on one host don't hear each other."""
    value = random.randint(40000, 48999)
    monkeypatch.setenv("VGT_VCAN_BUS", str(value))
    return value
