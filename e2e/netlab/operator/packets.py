#!/usr/bin/env python3
"""Metadata-only packet collector on the three hub veths. No payload capture."""

import ctypes
import json
import os
from pathlib import Path
import selectors
import signal
import socket
import struct
import sys
import time

work = Path(sys.argv[1])
hosts = {
    10: ("p2party.com", "web", 443),
    11: ("validator-1.p2party.com", "gateway", 443),
    12: ("validator-2.p2party.com", "gateway", 443),
    13: ("stun.p2party.com", "lookup", 3478),
}


class Filter(ctypes.Structure):
    _fields_ = [
        ("code", ctypes.c_ushort),
        ("jt", ctypes.c_ubyte),
        ("jf", ctypes.c_ubyte),
        ("k", ctypes.c_uint32),
    ]


class Program(ctypes.Structure):
    _fields_ = [("count", ctypes.c_ushort), ("instructions", ctypes.POINTER(Filter))]


def headers_only(sock):
    # SOCK_DGRAM strips L2 headers. The classic BPF cut is 40 bytes for TCP
    # and 28 for UDP: the minimum IPv4 + transport header, no payload bytes.
    # For an IPv4 STUN Binding Request, compare public header constants
    # inside the kernel and return *less* of its UDP header as a marker.
    # Application payload, transaction identifiers and attributes never leave
    # the filter; malformed, unrelated and non-initial fragments stay bounded.
    ins = [
        ("", 0x30, 0, None, None),
        ("", 0x54, 0xF0, None, None),
        ("", 0x15, 0x40, None, "drop"),
        ("", 0x28, 6, None, None),
        ("", 0x45, 0x1FFF, "fragment", None),
        ("", 0x30, 9, None, None),
        ("", 0x15, 6, "tcp", None),
        ("", 0x15, 17, None, "drop"),
        ("", 0x30, 0, None, None),
        ("", 0x15, 0x45, None, "udp"),
        ("", 0x80, 0, None, None),
        ("", 0x35, 48, None, "udp"),
        ("", 0x28, 22, None, None),
        ("", 0x15, 3478, None, "udp"),
        ("", 0x28, 28, None, None),
        ("", 0x15, 1, None, "udp"),
        ("", 0x20, 32, None, None),
        ("", 0x15, 0x2112A442, "binding", "udp"),
        ("binding", 0x06, 27, None, None),
        ("udp", 0x06, 28, None, None),
        ("tcp", 0x06, 40, None, None),
        ("fragment", 0x06, 20, None, None),
        ("drop", 0x06, 0, None, None),
    ]
    offsets = {label: i for i, (label, *_) in enumerate(ins) if label}
    code = [
        Filter(
            op, offsets[yes] - i - 1 if yes else 0, offsets[no] - i - 1 if no else 0, k
        )
        for i, (_, op, k, yes, no) in enumerate(ins)
    ]
    buf = (Filter * len(code))(*code)
    prog = Program(len(buf), buf)
    libc = ctypes.CDLL(None, use_errno=True)
    if (
        libc.setsockopt(
            sock.fileno(),
            socket.SOL_SOCKET,
            26,
            ctypes.byref(prog),
            ctypes.sizeof(prog),
        )
        != 0
    ):
        raise OSError(ctypes.get_errno(), "Could not attach the header-only filter")


selector = selectors.DefaultSelector()
for side in "abc":
    s = socket.socket(socket.AF_PACKET, socket.SOCK_DGRAM, socket.htons(3))
    headers_only(s)
    # This collector runs as root in the private hub. A per-socket receive
    # buffer absorbs bursts without changing any host or namespace sysctl.
    s.setsockopt(socket.SOL_SOCKET, 33, 8 * 1024 * 1024)  # SO_RCVBUFFORCE (Linux).
    s.setsockopt(socket.SOL_SOCKET, 35, 1)  # SO_TIMESTAMPNS (64-bit Linux).
    s.setsockopt(263, 8, 1)  # SOL_PACKET, PACKET_AUXDATA / original length.
    s.bind((side, 0))
    selector.register(s, selectors.EVENT_READ, side.upper())
events = []
flows = {}
occupied = set()
sentinel_flows = set()
preflight = set()
running = True


def stop(*_):
    global running
    running = False


signal.signal(signal.SIGTERM, stop)
signal.signal(signal.SIGINT, stop)
start = 0
end = 0
issues = {m: {} for m in "ABC"}
dns = {m: 0 for m in "ABC"}


def issue(member, reason):
    issues[member][reason] = issues[member].get(reason, 0) + 1


(work / "packet-ready").write_text(str(os.getpid()))
while running:
    for key, _ in selector.select(0.2):
        sock = key.fileobj
        member = key.data
        head, options, *_ = sock.recvmsg(40, 128)
        stamp = time.time_ns()
        wire = 0
        for level, kind, data in options:
            if level == socket.SOL_SOCKET and kind == 35:
                sec, ns = struct.unpack_from("@ll", data)
                stamp = sec * 10**9 + ns
            elif level == 263 and kind == 8:
                wire = struct.unpack_from("@III", data)[1]
        if not start:
            try:
                start = int((work / "started").read_text())
            except (FileNotFoundError, ValueError):
                pass
        ms = stamp // 10**6 - start
        if not start or ms < 0:
            n = ord(member) - ord("A") + 1
            if (
                (work / "sentinel-start").is_file()
                and len(head) >= 40
                and head[0] == 0x45
                and head[9] == 6
                and head[12:16] == bytes((198, 18, n, 1))
                and head[16:20] == bytes((198, 19, 0, 10))
                and int.from_bytes(head[22:24], "big") == 443
                and head[33] & 18 == 2
            ):
                preflight.add(member)
                sentinel_flows.add((member, 10, int.from_bytes(head[20:22], "big")))
            continue
        if len(head) < 20:
            continue
        if not end and (work / "stop-capture").is_file():
            end = int((work / "stop-capture").read_text() or "0")
        if end and stamp // 10**6 > end:
            continue
        src, dst = head[12:16], head[16:20]
        hub = bytes((198, 19, 0))
        if dst[:3] == hub:
            peer, op, outbound = src, dst[-1], True
        elif src[:3] == hub:
            peer, op, outbound = dst, src[-1], False
        else:
            continue  # peer-to-peer or an unreachable non-operator.
        n = ord(member) - ord("A") + 1
        if peer != bytes((198, 18, n, 1)):
            continue
        if op == 254:
            dns[member] += 1
            continue  # Infrastructure resolver. Distinct from every operator host.
        if op in (1, 2):
            continue  # Calibration addresses, no operator role.
        if op not in hosts:
            issue(member, "unknown-operator-address")
            continue
        host, role, port = hosts[op]
        ilen = (head[0] & 15) * 4
        protocol = head[9]
        if ilen + 4 > len(head):
            issue(member, "unreadable-transport-header")
            continue
        sport, dport = struct.unpack_from("!HH", head, ilen)
        peerport, serviceport = (sport, dport) if outbound else (dport, sport)
        if serviceport != port:
            issue(member, "unclassified-service-port")
            continue
        length = int.from_bytes(head[2:4], "big") or wire
        if not length:
            issue(member, "missing-wire-length")
        if protocol == 17:
            if outbound:
                events.append(
                    dict(
                        member=member,
                        operator="p2party",
                        host=host,
                        role=role,
                        atMs=ms,
                        kind="udp",
                        bytes=length,
                    )
                )
                if role == "lookup" and len(head) == 27:
                    events.append(
                        dict(
                            member=member,
                            operator="p2party",
                            host=host,
                            role=role,
                            atMs=ms,
                            kind="request",
                            bytes=0,
                        )
                    )
            continue
        if ilen + 14 > len(head):
            issue(member, "unreadable-tcp-flags")
            continue
        flags = head[ilen + 13]
        flow = (member, op, peerport)
        if flow in sentinel_flows:
            if outbound and (flags & 18) == 2:
                sentinel_flows.remove(flow)
            else:
                continue
        bucket = (member, op, ms // 5000)
        if length > ilen + 4 * (head[ilen + 12] >> 4) and bucket not in occupied:
            events.append(
                dict(
                    member=member,
                    operator="p2party",
                    host=host,
                    role=role,
                    atMs=ms,
                    kind="activity",
                    bytes=0,
                )
            )
            occupied.add(bucket)
        state = flows.get(flow)
        if outbound and (flags & 18) == 2 and (state is None or state[1]):
            ev = dict(
                member=member,
                operator="p2party",
                host=host,
                role=role,
                atMs=ms,
                kind="tcp",
                bytes=0,
            )
            events.append(ev)
            state = flows[flow] = [ev, False]
        if state is None:
            issue(member, "tcp-without-opening-syn")
            continue
        state[0]["bytes"] += length
        if flags & 5:
            state[1] = True
for key in list(selector.get_map().values()):
    _, lost = struct.unpack("II", key.fileobj.getsockopt(263, 6, 8))
    if lost:
        issues[key.data]["packet-ring-drops"] = lost
    key.fileobj.close()
(work / "packets.json").write_text(
    json.dumps(
        {
            "observations": events,
            "issues": issues,
            "resolverPackets": dns,
            "preflight": sorted(preflight),
        }
    )
)
