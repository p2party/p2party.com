"""Measure UDP mapping, filtering and RTT, and TCP throughput on each lab link."""
import argparse
import json
from pathlib import Path
import selectors
import socket
import time
from statistics import median
from threading import Thread

FIRST = ("198.19.0.1", 58531)
SECOND = ("198.19.0.2", 58532)
BANDWIDTH = (FIRST[0], 58533)
PAYLOAD = bytes(1000000)
PEERS = {"a": 1, "b": 2, "c": 3}
ROUTERS = {f"198.18.{n}.1" for n in PEERS.values()}


def receive(sock):
    remaining = len(PAYLOAD)
    while remaining:
        part = sock.recv(min(65536, remaining))
        if not part:
            raise ConnectionError("Calibration transfer ended early")
        remaining -= len(part)


def transfer_server():
    with socket.socket() as listener:
        listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        listener.bind(BANDWIDTH)
        listener.listen(2)
        while True:
            connection, peer = listener.accept()
            with connection:
                if peer[0] not in ROUTERS:
                    continue
                connection.settimeout(20)
                try:
                    if connection.recv(1) == b"D":
                        connection.sendall(PAYLOAD)
                        receive(connection)
                        connection.sendall(b"K")
                except (ConnectionError, TimeoutError):
                    continue


def link_rates(kbit):
    with socket.create_connection(BANDWIDTH, timeout=20) as connection:
        start = time.monotonic()
        connection.sendall(b"D")
        receive(connection)
        middle = time.monotonic()
        connection.sendall(PAYLOAD)
        assert connection.recv(1) == b"K"
        end = time.monotonic()
    bits = 8 * len(PAYLOAD) / 1000
    rates = {"downloadKbit": round(bits / (middle - start)),
             "uploadKbit": round(bits / (end - middle))}
    for direction, measured in rates.items():
        assert kbit * 0.1 <= measured <= kbit * 1.3, f"{direction}: {measured} kbit/s on a {kbit} kbit/s link"
    return rates


def round_trip(target_ms):
    samples = []
    with socket.socket(type=socket.SOCK_DGRAM) as sock:
        sock.connect(FIRST)
        sock.settimeout(2)
        for _ in range(3):
            start = time.monotonic()
            sock.send(b"mapping")
            assert sock.recv(32).isdigit()
            samples.append(1000 * (time.monotonic() - start))
    measured = round(median(samples), 1)
    assert target_ms * 0.8 <= measured <= target_ms * 1.5 + 15, f"Median RTT {measured} ms with target {target_ms} ms"
    return measured


def reflector():
    Thread(target=transfer_server, daemon=True).start()
    with socket.socket(type=socket.SOCK_DGRAM) as first, socket.socket(type=socket.SOCK_DGRAM) as second, selectors.DefaultSelector() as selector:
        for sock, address in [(first, FIRST), (second, SECOND)]:
            sock.bind(address)
            selector.register(sock, selectors.EVENT_READ)
        print("ready", flush=True)
        while True:
            for key, _ in selector.select():
                sock = key.fileobj
                data, peer = sock.recvfrom(32)
                if data != b"mapping" or peer[0] not in ROUTERS:
                    continue
                sock.sendto(str(peer[1]).encode(), peer)
                if sock is first:
                    second.sendto(b"other endpoint", peer)


def measure(side, mode):
    with socket.socket(type=socket.SOCK_DGRAM) as sock:
        sock.bind((f"10.71.{PEERS[side]}.2", 0))
        sock.sendto(b"mapping", FIRST)
        mapped = None
        inbound = False
        end = time.monotonic() + 1
        while time.monotonic() < end:
            sock.settimeout(max(0.001, end - time.monotonic()))
            try:
                data, sender = sock.recvfrom(32)
            except TimeoutError:
                break
            if sender == FIRST:
                mapped = int(data)
            elif sender == SECOND and data == b"other endpoint":
                inbound = True
        assert mapped is not None, f"{side}: reflector did not answer"
        assert inbound == (mode == "cone"), f"{side}: unexpected inbound filtering for {mode}"
        sock.settimeout(2)
        sock.sendto(b"mapping", SECOND)
        data, address = sock.recvfrom(32)
        assert address == SECOND
        return mapped != int(data)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("role", choices=["hub", *PEERS])
    parser.add_argument("mode", nargs="?", choices=["cone", "restricted", "symmetric"])
    parser.add_argument("--kbit", type=int)
    parser.add_argument("--rtt", type=int)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.role == "hub":
        reflector()
    else:
        assert args.mode is not None
        changed = measure(args.role, args.mode)
        if args.mode == "symmetric" and not changed:
            changed = measure(args.role, args.mode)
        assert changed == (args.mode == "symmetric"), f"{args.role}: unexpected mapping for {args.mode}"
        evidence = {"peer": args.role, "nat": args.mode, "mappingAndFilterVerified": True}
        if args.rtt:
            evidence["medianRttMs"] = round_trip(args.rtt)
        if args.kbit:
            evidence.update(link_rates(args.kbit))
        if args.output:
            args.output.write_text(json.dumps(evidence) + "\n")
        print(json.dumps(evidence), flush=True)


if __name__ == "__main__":
    main()
