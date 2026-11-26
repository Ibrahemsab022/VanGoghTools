# ***************************************************************************************************
#  @file:           vcan.py
#  @brief:          The virtual CAN bus as a python-can interface ("vgt"): CAN frames as UDP multicast datagrams
#  @author:         Ibrahim Saber
#  @version:        1.0
#  @date:           26-11-2026
#  Last Update:     06:35 AM, Thursday, November 26, 2026
# ***************************************************************************************************
# SPDX-License-Identifier: Apache-2.0

# The bus is VanGoghTools' own, not AUTOSAR's: the same datagram the C side uses, see runtime/VCan/VCan.h.
# One datagram is one classic CAN frame, 24 bytes, big endian fields:
#   magic "VG", version 1, flags (bit 0: extended id), id, dlc, 3 reserved, sender token, 8 data bytes.

# ******************* Imports *******************

import os
import random
import select
import socket
import struct
import time

import can

from . import SimError

# ******************* Defines *******************

GROUP = "239.255.86.71"
DEFAULT_PORT = 47100

DATAGRAM = struct.Struct(">2sBBIB3xI8s")
MAGIC = b"VG"
FORMAT_VERSION = 1
FLAG_EXTENDED = 0x01
MAX_DATA = 8


# ******************* Functions *******************

def bus_port(environ=None) -> int:
    """
    Description:                This Function is used to find the bus port: VGT_VCAN_BUS when it's set, else 47100
    Parameters:                 - environ: the environment, os.environ when None
    Returns:                    - int: the port
    Preconditions:              - None
    Side effects:               No side effects
    Post Conditions:            The same rule as VCan_Os.c, so the ECUs and the simulator meet on one bus
    Synch/Asynch:               Synch.
    Throws:                     SimError when VGT_VCAN_BUS isn't a whole number 1..65535
    """
    text = (os.environ if environ is None else environ).get("VGT_VCAN_BUS")

    if text is None:
        return DEFAULT_PORT

    if not text.isdigit() or not (1 <= int(text) <= 65535):
        raise SimError(f'VGT_VCAN_BUS is "{text}", but it has to be a port number 1..65535 (the virtual ECUs read the same variable).')

    return int(text)


# ******************* Classes *******************

class VgtBus(can.BusABC):
    """One connection to the virtual bus. Several connections hear each other, a connection never hears itself."""

    def __init__(self, channel=None, **kwargs):
        """
        Description:                This Function is used to join the virtual bus, like VCan_Open
        Parameters:                 - channel: the port, None for VGT_VCAN_BUS or the default
        Returns:                    - None
        Preconditions:              - None
        Side effects:               Opens a UDP socket, member of the multicast group, TTL 0 so nothing leaves the host
        Post Conditions:            Frames other connections send from now on can be received
        Synch/Asynch:               Synch.
        Throws:                     SimError for a bad port, OSError when multicast isn't available
        """
        self.port = bus_port() if channel is None else int(channel)
        self.channel_info = f"VanGoghTools virtual CAN bus {GROUP}:{self.port}"
        self._token = random.getrandbits(32)

        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)

        try:
            # every process on the bus binds the same port, so it has to be shareable (SO_REUSEPORT where it exists, like the C side)
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)

            if hasattr(socket, "SO_REUSEPORT"):
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)

            sock.bind(("", self.port))
            sock.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, socket.inet_aton(GROUP) + socket.inet_aton("0.0.0.0"))
            sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 0)
            sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_LOOP, 1)

        except OSError:
            sock.close()
            raise

        self._socket = sock
        super().__init__(channel=self.port, **kwargs)

    def send(self, msg: can.Message, timeout=None) -> None:
        """
        Description:                This Function is used to put one frame on the bus, like VCan_Send
        Parameters:                 - msg: the frame, classic CAN, at most 8 bytes
                                    - timeout: not used, a datagram never blocks
        Returns:                    - None
        Preconditions:              - The bus is open
        Side effects:               Sends one datagram
        Post Conditions:            Every other connection on the bus can receive it
        Synch/Asynch:               Synch.
        Throws:                     can.CanOperationError for a CAN FD or remote frame, or more than 8 bytes
        """
        if msg.is_fd or msg.is_remote_frame or (len(msg.data) > MAX_DATA):
            raise can.CanOperationError("the virtual bus carries classic CAN data frames only, at most 8 bytes")

        flags = FLAG_EXTENDED if msg.is_extended_id else 0
        datagram = DATAGRAM.pack(MAGIC, FORMAT_VERSION, flags, msg.arbitration_id, len(msg.data), self._token, bytes(msg.data))

        self._socket.sendto(datagram, (GROUP, self.port))

    def _recv_internal(self, timeout):
        """
        Description:                This Function is used to wait for the next frame another connection sent, like VCan_Receive
        Parameters:                 - timeout: seconds to wait, None waits for ever
        Returns:                    - (can.Message or None, False): the frame, None when the time ran out; never filtered here
        Preconditions:              - The bus is open
        Side effects:               Reads datagrams; drops our own, malformed ones and other format versions
        Post Conditions:            None
        Synch/Asynch:               Synch.
        """
        deadline = None if timeout is None else time.monotonic() + timeout

        while True:
            left = None if deadline is None else max(0.0, deadline - time.monotonic())
            ready, _, _ = select.select([self._socket], [], [], left)

            if not ready:
                return None, False

            datagram = self._socket.recv(64)

            if len(datagram) == DATAGRAM.size:
                magic, version, flags, frame_id, dlc, token, data = DATAGRAM.unpack(datagram)

                if (magic == MAGIC) and (version == FORMAT_VERSION) and (dlc <= MAX_DATA) and (token != self._token):
                    message = can.Message(timestamp=time.time(), arbitration_id=frame_id, is_extended_id=bool(flags & FLAG_EXTENDED),
                                          dlc=dlc, data=data[:dlc], channel=self.port)
                    return message, False

    def shutdown(self) -> None:
        """
        Description:                This Function is used to leave the bus, like VCan_Close
        Parameters:                 - None
        Returns:                    - None
        Preconditions:              - None
        Side effects:               Closes the socket
        Post Conditions:            None
        Synch/Asynch:               Synch.
        """
        super().shutdown()
        self._socket.close()
