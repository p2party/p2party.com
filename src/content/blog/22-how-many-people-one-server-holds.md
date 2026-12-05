---
title: "How many people one p2party server holds"
slug: "how-many-people-one-server-holds"
description: "We suspected the in-memory map of WebSocket connections. It was not the limit. What did limit one signaling process, a forged Ed25519 login we refused to accept, and what p2party-server 0.12.0 changes."
author: "p2party"
date: "2026-12-05"
series: "Field notes"
seriesOrder: 22
status: "published"
storyPeriod: "2026-12-04 to 2026-12-05"
commitAnchors:
  - "933e2b1"
  - "2bdc32a"
  - "5d82faa"
  - "d86e42f"
tags:
  - "signaling"
  - "scalability"
  - "PostgreSQL"
  - "Ed25519"
  - "operations"
---

The signaling server introduces browsers to each other. It does not carry their conversations. Each person in a named room keeps one WebSocket open to it, and the server keeps those sockets in a map from identity to connection. Our first guess was that this map would limit how many people one server can hold. Was it?

It was not. In a lab run, one process held 28,000 authenticated idle sockets. It used 15.2 KiB of memory per socket and 1 to 10 percent of a CPU core. Its health check answered in under 16 ms. Lookups in the map take constant time. The limits were elsewhere.

## How we measured

Everything ran on one Apple M2 Max with 12 cores and 96 GiB: the load clients, the server under Bun 1.4.5 and a throwaway PostgreSQL 18.7. The client speaks signaling protocol 7 as the SDK does. It sends an Ed25519 login, a room join, then offers, answers and candidates. We raised the per-source limits, so the numbers describe the process, not one visitor’s budget. Every “before” figure was measured again on 4 and 5 December with the same harness. The harness and raw results are not published yet. Until they are, the public evidence is the commits and tests linked below.

## What actually bit

**A default of 1,700 connections.** Production set no `MAX_CONNECTIONS`, so the default of 1,700 sockets per process applied. That default assumed a worst case of 1,824 KiB per socket on a 4 GB worker. At the measured idle cost, 1,700 sockets use about 25 MB.

**A fresh WebAssembly instance for every login.** The server verifies each login with libsodium compiled to WebAssembly, and the library built a new module instance on every call. That cost 3.07 ms of CPU per proof, limited a core to about 150 to 300 logins a second and stalled the event loop for up to 4.5 seconds. When 28,000 returning identities reconnected at once, 96 to 97 percent failed.

**The heartbeat in the queue.** Each worker renews a lease row in PostgreSQL to show it is alive. The renewal shared the 10-connection pool with every login and join. Once about 1,000 operations were queued, the renewal waited so long that the worker concluded it had lost its lease and closed every socket. Overload became a full disconnect, and then the next reconnect storm.

**Queries that grew with the number of people online.** Setting up a pair takes a snapshot of the room’s members. With planner statistics gathered while few people were online, that query probed the room once for every online peer, and setups fell to 160 a second. Creating an identity also counted the whole identity table inside a serializable transaction.

**One row for the whole fleet.** Every new identity and membership incremented one counter row per minute. Each new membership waited 4 to 10 ms for its lock.

**A database round trip per relayed frame.** Every offer, answer and candidate made one PostgreSQL query through Prisma on the main thread, which capped a process at about 19,000 frames a second. Between processes each frame became an INSERT plus NOTIFY. With real disk flushes, the whole cluster managed about 230 of those a second. That is one reason production ran a single process.

## A forged login we refused

The obvious fix for logins was to drop WebAssembly and use the runtime’s native Ed25519. It cost 0.032 ms per proof, and with it the 28,000-socket storm succeeded. Before adopting it, we compared the two verifiers on edge cases.

An Ed25519 signature is a pair (R, S). The verifier checks [S]B = R + [k]A, where B is the base point, A is the public key and k is a hash of R, A and the message. The 32-byte encoding `01 00 … 00` is the curve’s identity point, the element that changes nothing when added. Take A and R to be that point and S = 0. Both sides of the equation become the identity, whatever the message is. Bun’s native verifier, which uses BoringSSL, accepted this forged signature for any message. libsodium rejects it, because it refuses small-order keys. [S. Josefsson and I. Liusvaara, _Edwards-Curve Digital Signature Algorithm (EdDSA)_, RFC 8032 (2017), §5.1.7](https://www.rfc-editor.org/rfc/rfc8032#section-5.1.7)

No one holds a private key for that public key, so an accepted login would be an identity anyone can use without a secret. Ed25519 implementations disagreeing on such edge cases is a known problem. [K. Chalkias, F. Garillot and V. Nikolaenko, _Taming the many EdDSAs_, SSR 2020, IACR ePrint 2020/1244](https://eprint.iacr.org/2020/1244)

So the server keeps libsodium and builds one instance per process: 0.09 ms of CPU per proof. Tests hold the shared instance to a fresh one on the RFC 8032 vectors, the eight small-order points, non-canonical encodings, S + L, flipped bits and wrong keys, also interleaved 2,000 at a time. [Login verification](https://github.com/p2party/p2party-server/commit/933e2b1)

## Before and after

The other fixes are plainer. The lease renews on its own connection. At most 40 logins verify at once, up to 4,096 wait for at most 3 seconds, and the rest are closed with code 1013 so the SDK backs off. The snapshot starts from the room’s members. The fleet counter is split into shards. Each socket remembers its rooms, so relaying between members held by one process needs no query. Routing rows commit without waiting for the disk; a crash could lose a few frames in transit, which clients already retry. [Lease and login gate](https://github.com/p2party/p2party-server/commit/2bdc32a) · [PostgreSQL, _Asynchronous Commit_](https://www.postgresql.org/docs/current/wal-async-commit.html)

| Measurement, one process                                          | Before                                       | After                          |
| ----------------------------------------------------------------- | -------------------------------------------- | ------------------------------ |
| Reconnect storm: 28,000 returning identities, 1,792 at a time     | 707 logged in, then the worker fenced itself | all 28,000 in 9.2 s            |
| Relayed frames per second                                         | about 19,000 (ceiling)                       | 80,000, p50 3.0 ms, no loss    |
| Room setups per second                                            | 160 (stale statistics) to 969 (fresh)        | about 2,450 either way         |
| Churn: 8,000 leave and 8,000 new identities arrive, 20,000 online | 5,272 of 8,000 (66%)                         | 8,000 of 8,000 (100%) in 4.1 s |
| Memory per idle socket at 28,000                                  | 20.9 KiB                                     | 12.6 KiB                       |
| Memory added when 28,000 sockets close at once                    | 945 MiB                                      | 23 MiB                         |

The 15.2 KiB figure at the top came from the first exploratory run, which used native verification. The re-measured baseline with the shipped verifier was 20.9 KiB.

## Three processes on one host

The hosted signaling machine has 4 dedicated vCPUs and 16 GB. Version 0.12.0 runs three copies of the same program there, each allowed 2,000 connections. The host’s connection limit therefore rises from **1,700 to 6,000**. The copies pass frames to each other over local Unix sockets instead of PostgreSQL rows. PostgreSQL’s row and advisory locks still fence one identity’s sessions and serialize changes to one room’s membership, across processes as across machines. [Several workers](https://github.com/p2party/p2party-server/commit/5d82faa)

Several processes break per-source limits. The server caps sockets and attempts per IP address and per /24 or /48 network. Spread one visitor over three processes and each limit applies three times over. So each worker has its own port, and Caddy, the front proxy, picks the worker from a hash of the client’s /24 (IPv4) or /48 (IPv6). Those limits then hold exactly. Caddy’s `client_ip_hash` hashes the whole address and would scatter a /24. Hashing the /16 would put a carrier’s whole NAT pool on one worker. The /16 limits are divided between workers instead and hold only approximately. [Caddy, `reverse_proxy` load-balancing policies](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)

A security review of the first version found a way around this. An upgrade request on another path, or a header variant, missed the matcher and reached the first worker under its own budget alone. Now every worker accepts WebSockets only on `/ws` and answers other upgrades with 400. Caddy answers them with 426. We tested the production Caddy template locally with a per-address limit of 5. One address opening 15 sockets got exactly 5. Four addresses in one /24, with a limit of 12 attempts a minute for the /24, opened exactly 12 sockets between them. [Placement by /24 or /48](https://github.com/p2party/p2party-server/commit/d86e42f)

Version 0.12.0 was deployed at 10:28 EET on 5 December. All three signaling processes reported healthy on protocol 7. The wire protocol is unchanged, so SDK 0.23.0 clients needed no update. [CHANGELOG 0.12.0](https://github.com/p2party/p2party-server/blob/master/CHANGELOG.md)

## So how many people?

On today’s hosted machine, up to 6,000 open signaling connections. That is a policy cap derived from a worst-case memory budget. The 12.6 KiB we measured per idle socket would let far more fit. For the hosted machines we estimate about 4,000 logins, 30,000 to 60,000 relayed frames, about 1,000 room joins and about 1,500 room setups per second. These scale the lab figures by an assumed 0.6 for a server core against an M2 Max core. That factor has not been measured.

## What we have not measured

- **The real hardware.** We have not measured on the Hetzner machines, with TLS through Caddy, or with real disk flushes over the private network. The estimates above could move in either direction.
- **The introduction service.** In an introduction to a peer-hosted room, the newcomer and the member each hold a seat. Each seat reads both stores at 4.52 Mbit/s for up to a minute. The measured 35.2 Mbit/s uplink allows six seats, or three introductions at once. The fixes are known but not built: stop reading once the browsers connect, read only what is new, and let members introduce newcomers, as the [one-room plan](/blog/one-room-fewer-words/) intends. Reading only new data should cut a seat to an estimated 10 to 100 kbit/s.
- **Many operators, one network.** Every operator runs the same program, but instances share no database, so a room’s members must meet on one. In the plan, each browser ranks operators by a hash of the room locator, the operator’s origin and its key, and uses the highest. Every member then picks the same instance with no traffic between instances. If one of N instances fails, about one room in N moves. This is planned, not shipped.
- **The relay.** The TURN relay still allows 50 grants at 256 kbit/s each. Its host’s uplink has never been measured.

The question we most want answered is whether the 0.6 factor holds on the real hardware. One run on the hosted machine, with the same harness and clients on a separate host, would replace four estimates with measurements.
