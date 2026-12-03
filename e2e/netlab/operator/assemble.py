#!/usr/bin/env python3
import json, sys
from pathlib import Path

work = Path(sys.argv[1])
members = [s.upper() for s in sys.argv[2:]]


def read(name):
    return json.loads((work / name).read_bytes())


p = read("packets.json")
a = read("application.json")
b = read("browser.json")
events = sorted([*p["observations"], *a["observations"]], key=lambda e: e["atMs"])
coverage = [
    {
        "member": m,
        "complete": not (
            p["issues"][m]
            or a["unknown"][m]
            or a["unknownMembers"]
            or a["readFailures"]
        )
        and m in p["preflight"]
        and m in a["preflight"],
    }
    for m in members
]
out = {
    "members": members,
    "coverage": coverage,
    "observations": events,
    "bookingRelations": a["bookingRelations"],
}
(work / "operator-view-input.json").write_text(json.dumps(out, separators=(",", ":")))
summary = {
    "members": members,
    "coverage": coverage,
    "issues": p["issues"],
    "requestsUnknown": a["unknown"],
    "dbReadFailures": a["readFailures"],
    "independentPreflight": {"packet": p["preflight"], "application": a["preflight"]},
    "unknownMembers": a["unknownMembers"],
    "resolverToolPackets": p["resolverPackets"],
    "relationCount": len(out["bookingRelations"]),
    "counts": {
        m: {
            k: sum(1 for e in events if e["member"] == m and e["kind"] == k)
            for k in ["request", "tcp", "udp", "activity"]
        }
        for m in members
    },
}
(work / "counters.json").write_text(json.dumps(summary, indent=2))
print(json.dumps(summary), flush=True)
