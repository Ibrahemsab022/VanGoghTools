# ***************************************************************************************************
#  @file:           test_vcan.py
#  @brief:          Tests for the virtual CAN bus interface: the datagram of runtime/VCan/VCan.h
#  @author:         Ibrahim Saber
#  @version:        1.0
#  @date:           26-11-2026
#  Last Update:     06:35 AM, Thursday, November 26, 2026
# ***************************************************************************************************
# SPDX-License-Identifier: Apache-2.0

import socket

import can
import pytest

from vgtsim import SimError
from vgtsim.vcan import DATAGRAM, GROUP, VgtBus, bus_port


def test_two_connections_hear_each_other_but_never_themselves(port):
    a = VgtBus()
    b = can.Bus(interface="vgt")

    try:
        a.send(can.Message(arbitration_id=0x100, is_extended_id=False, data=b"\x2a\x00"))
        received = b.recv(timeout=2.0)

        assert (received.arbitration_id, received.is_extended_id, received.dlc, bytes(received.data)) == (0x100, False, 2, b"\x2a\x00")
        assert a.recv(timeout=0.2) is None

    finally:
        a.shutdown()
        b.shutdown()


def test_extended_id_and_the_datagram_layout(port):
    a = VgtBus()
    raw = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    raw.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)

    if hasattr(socket, "SO_REUSEPORT"):
        raw.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)
    raw.bind(("", port))
    raw.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, socket.inet_aton(GROUP) + socket.inet_aton("0.0.0.0"))
    raw.settimeout(2.0)

    try:
        a.send(can.Message(arbitration_id=0x1ABCDE01, is_extended_id=True, data=b"\x01\x02\x03"))
        datagram = raw.recv(64)

        # 24 bytes: "VG", version 1, extended flag, id, dlc, reserved, token, data padded with 0
        assert len(datagram) == 24
        assert datagram[:12] == b"VG\x01\x01\x1a\xbc\xde\x01\x03\x00\x00\x00"
        assert datagram[16:] == b"\x01\x02\x03\x00\x00\x00\x00\x00"

    finally:
        a.shutdown()
        raw.close()


def test_drops_malformed_datagrams_and_other_versions(port):
    b = VgtBus()
    raw = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    raw.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 0)

    try:
        for bad in (DATAGRAM.pack(b"XX", 1, 0, 1, 1, 7, b"\x00" * 8), DATAGRAM.pack(b"VG", 2, 0, 2, 1, 7, b"\x00" * 8),
                    DATAGRAM.pack(b"VG", 1, 0, 3, 9, 7, b"\x00" * 8), b"VG\x01short"):
            raw.sendto(bad, (GROUP, port))

        raw.sendto(DATAGRAM.pack(b"VG", 1, 0, 0x55, 1, 7, b"\x99" + b"\x00" * 7), (GROUP, port))
        received = b.recv(timeout=2.0)

        assert (received.arbitration_id, bytes(received.data)) == (0x55, b"\x99")

    finally:
        b.shutdown()
        raw.close()


def test_refuses_what_the_virtual_bus_cant_carry(port):
    a = VgtBus()

    try:
        with pytest.raises(can.CanOperationError, match="classic CAN data frames only"):
            a.send(can.Message(arbitration_id=1, is_fd=True, data=bytes(12)))

    finally:
        a.shutdown()


def test_bus_port_follows_vgt_vcan_bus_like_the_c_side():
    assert bus_port({}) == 47100
    assert bus_port({"VGT_VCAN_BUS": "41000"}) == 41000

    with pytest.raises(SimError, match='VGT_VCAN_BUS is "abc", but it has to be a port number 1..65535'):
        bus_port({"VGT_VCAN_BUS": "abc"})
