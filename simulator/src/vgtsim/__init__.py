# ***************************************************************************************************
#  @file:           __init__.py
#  @brief:          The VanGoghTools simulator: rest-bus simulation and a live trace on the virtual CAN bus
#  @author:         Ibrahim Saber
#  @version:        1.0
#  @date:           26-11-2026
#  Last Update:     06:35 AM, Thursday, November 26, 2026
# ***************************************************************************************************
# SPDX-License-Identifier: Apache-2.0

__version__ = "0.0.1"


class SimError(Exception):
    """Something the user asked for can't be done; the message says why and what to do instead."""
