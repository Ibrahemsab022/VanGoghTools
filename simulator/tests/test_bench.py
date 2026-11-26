# ***************************************************************************************************
#  @file:           test_bench.py
#  @brief:          Tests for the test bench and its pytest plugin: reactions, timing, the explanations and the reports
#  @author:         Ibrahim Saber
#  @version:        1.0
#  @date:           26-11-2026
#  Last Update:     07:22 AM, Thursday, November 26, 2026
# ***************************************************************************************************
# SPDX-License-Identifier: Apache-2.0

# ******************* Imports *******************

import pytest
from conftest import EXAMPLE

from vgtsim import SimError
from vgtsim.bench import Bench

# ******************* Setup *******************

# no gcc needed here: one bench plays DashboardEcu, the other only listens, as a test script would
BUS_JSON = str(EXAMPLE / "sim" / "bus.json")

# pytester runs a test script of its own, to check the reports
pytest_plugins = ["pytester"]


# ******************* Tests *******************

def test_waits_for_the_value_and_says_how_long_it_took(port):
    with Bench(BUS_JSON, simulate=["DashboardEcu"]) as dashboard, Bench(BUS_JSON) as tester:
        dashboard.set("OverSpeed", 1)
        latency = tester.wait_for("OverSpeed", 1, within_ms=1000)

    # the rest-bus sends every 10 ms, so the value comes in about one cycle
    assert 0 <= latency < 1000
    assert any("WarningFrame  OverSpeed=1" in line for line in tester.trace_lines())


def test_explains_a_value_that_never_comes_with_the_values_seen(port):
    with Bench(BUS_JSON, simulate=["DashboardEcu"]) as dashboard, Bench(BUS_JSON) as tester:
        with pytest.raises(AssertionError) as error:
            tester.wait_for("OverSpeed", 1, within_ms=200)

    assert "OverSpeed never became 1 within 200 ms" in str(error.value)
    assert "WarningFrame frames came, OverSpeed was 0" in str(error.value)
    assert "DashboardEcu sends it" in str(error.value)
    assert "WarningFrame  OverSpeed=0" in str(error.value)
    # the recording is a connection of its own, so a bench's trace has what it sent too
    assert "WarningFrame  OverSpeed=0" in dashboard.trace_lines()[0]


def test_explains_a_frame_that_never_comes(port):
    with Bench(BUS_JSON) as tester, pytest.raises(AssertionError, match=r"no WarningFrame \(0x200\) arrived at all. Is DashboardEcu, the ECU that sends it, running"):
        tester.wait_for("OverSpeed", 1, within_ms=100)


def test_explains_a_frame_that_comes_too_seldom_for_the_time_limit(port):
    with Bench(BUS_JSON, simulate=["DashboardEcu"], cycle_ms=500) as dashboard, Bench(BUS_JSON) as tester:
        tester.wait_for("OverSpeed", 0, within_ms=1000)

        # the next one is ~500 ms away
        with pytest.raises(AssertionError, match=r"no WarningFrame came in those 50 ms, the last one came \d+ ms before the wait. DashboardEcu sends it, just not that often"):
            tester.wait_for("OverSpeed", 0, within_ms=50)

    assert dashboard.trace_lines()


def test_refuses_an_unknown_signal_a_stimulus_without_a_sender_and_a_missing_ecu(port, tmp_path):
    with Bench(BUS_JSON) as tester:
        with pytest.raises(SimError, match='the bus has no signal "Speed"; its signals are OverSpeed, VehicleSpeed.'):
            tester.wait_for("Speed", 1, within_ms=100)

        with pytest.raises(SimError, match="this bench simulates none"):
            tester.set("VehicleSpeed", 1)

        with pytest.raises(SimError, match='Build it first with "vgt build'):
            tester.start_ecu(str(tmp_path / "DashboardEcu"))

    with pytest.raises(SimError, match="Nope isn't on this bus"):
        Bench(BUS_JSON, simulate=["Nope"])


def test_puts_the_bus_trace_of_a_failed_test_into_the_html_and_junit_reports(pytester, port):
    pytester.makepyfile(f'''
        def test_overspeed(vgt_bench):
            dashboard = vgt_bench({BUS_JSON!r}, simulate=["DashboardEcu"])
            tester = vgt_bench({BUS_JSON!r})
            tester.wait_for("OverSpeed", 1, within_ms=200)
        ''')
    result = pytester.runpytest("--html=report.html", "--self-contained-html", "--junitxml=report.xml", "-o", "junit_logging=system-out")

    result.assert_outcomes(failed=1)
    result.stdout.fnmatch_lines(["*Captured stdout vgt-sim bus trace*", "*WarningFrame  OverSpeed=0*"])
    html = (pytester.path / "report.html").read_text(encoding="utf-8")
    junit = (pytester.path / "report.xml").read_text(encoding="utf-8")

    assert "vgt-sim bus trace" in html
    assert "OverSpeed never became 1 within 200 ms" in junit
    assert "WarningFrame  OverSpeed=0" in junit
