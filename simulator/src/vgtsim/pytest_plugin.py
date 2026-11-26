# ***************************************************************************************************
#  @file:           pytest_plugin.py
#  @brief:          The pytest plugin: the vgt_bench fixture, and the bus trace of a failed test in its report
#  @author:         Ibrahim Saber
#  @version:        1.0
#  @date:           26-11-2026
#  Last Update:     07:22 AM, Thursday, November 26, 2026
# ***************************************************************************************************
# SPDX-License-Identifier: Apache-2.0

# ******************* Imports *******************

import pytest

from .bench import Bench

# ******************* Fixtures *******************

@pytest.fixture
def vgt_bench(request):
    """
    Description:                This Function is used to give a test its benches: vgt_bench("bus.json", simulate=["SensorEcu"])
                                opens one, and every bench opened closes when the test ends
    Parameters:                 - request: pytest's request, the benches are kept on the test item for the report
    Returns:                    - the function that opens a Bench, with Bench's arguments
    Preconditions:              - None
    Side effects:               Joins the virtual bus once per bench
    Post Conditions:            No thread, ECU or connection is left after the test
    Synch/Asynch:               Synch.
    """
    benches = []
    request.node.vgt_benches = benches

    def open_bench(bus_json, simulate=(), cycle_ms=10.0):
        bench = Bench(bus_json, simulate, cycle_ms)
        benches.append(bench)
        return bench

    yield open_bench

    for bench in benches:
        bench.close()


# ******************* Hooks *******************

@pytest.hookimpl(wrapper=True)
def pytest_runtest_makereport(item, call):
    """
    Description:                This Function is used to put the whole bus trace of a failed test into its report: a
                                section in the terminal (and in the JUnit XML with -o junit_logging=system-out), an extra
                                in pytest-html's report
    Parameters:                 - item: the test, call: the phase that ran
    Returns:                    - the report pytest made
    Preconditions:              - None
    Side effects:               Adds to the report of a failed call only
    Post Conditions:            None
    Synch/Asynch:               Synch.
    """
    report = yield
    benches = getattr(item, "vgt_benches", [])

    if (report.when == "call") and report.failed and benches:
        text = "\n".join(line for bench in benches for line in bench.trace_lines()) or "(no frames)"
        report.sections.append(("Captured stdout vgt-sim bus trace", text))

        try:
            import pytest_html

        except ImportError:
            pytest_html = None

        if pytest_html is not None:
            report.extras = [*getattr(report, "extras", []), pytest_html.extras.text(text, name="vgt-sim bus trace")]

    return report
