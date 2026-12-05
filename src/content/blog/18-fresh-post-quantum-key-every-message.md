---
title: "A fresh post-quantum key for every message, without the wait"
slug: "fresh-post-quantum-key-every-message"
description: "Named rooms ran a three-step ML-KEM-1024 and HQC-5 exchange before every message. SDK 0.22.0 replaces it with small pools of single-use prekeys. Follow one short message and count its bytes."
author: "p2party"
date: "2026-12-05"
series: "Field notes"
seriesOrder: 18
status: "published"
storyPeriod: "2026-12-04"
commitAnchors:
  - "9a1d403"
  - "2def96f"
  - "791aabe"
tags:
  - "post-quantum"
  - "ML-KEM"
  - "HQC"
  - "prekeys"
  - "named rooms"
---

Alice and Bob share a named room, the kind you enter with two words and a PIN. Alice types “running late” and presses Send. In this room every message gets its own post-quantum secret, agreed fresh with Bob. How long does the message wait for that secret? Until SDK 0.21.1 it waited for three trips across the link. In 0.22.0 it usually waits for none.

## The three-step wait

A named room’s signed policy, `mlkem1024-hqc5-v510-v1`, asks for two key-encapsulation mechanisms per message. A KEM turns someone’s public key into a shared secret plus a ciphertext that only the owner of the key can open. ML-KEM-1024 rests on lattice problems. HQC-5 rests on decoding random codes. The message key is derived from both secrets, so an attacker has to recover both. [NIST, _Module-Lattice-Based Key-Encapsulation Mechanism Standard_, FIPS 203 (2024)](https://nvlpubs.nist.gov/nistpubs/FIPS/NIST.FIPS.203.pdf) · [P. Gaborit et al., _Hamming Quasi-Cyclic (HQC)_, specification v5.1 (2026)](https://pqc-hqc.org/doc/hqc_specifications_v5.1.pdf)

Before 0.22.0, Alice’s browser obtained those secrets through a confirmed exchange with Bob: an offer, an advance and a confirmation. In an ordinary room each step was a 16,413-byte control frame. The 65,490-byte cell carrying “running late” could leave only after the third. One short message therefore cost 3 × 16,413 + 65,490 = **114,729 bytes**, plus three trips. Only one future exchange could be prepared in advance, so a quick second message waited too.

We checked this on 4 December in our local NAT lab, with Chromium 159 and Firefox 159 behind cone NATs, about 33 Mbit/s links and a 23 ms median round trip. One message cost the sender 81,903 bytes, one control frame and one cell. The recipient sent 33,022 bytes: two control frames and 196 bytes of receipts.

## A correction to our own estimate

When we planned this change, we wrote that a quick second message waited about 6 seconds per recipient on the capped TURN relay. That was wrong. It assumed each exchange step filled a 65,490-byte cell, 196,470 bytes for three. Only rooms with scheduled cover use full cells for these steps, and those rooms cannot use the hosted relay. Ordinary rooms send 16,413-byte control frames, 49,239 bytes for three: about 1.54 seconds at the relay’s cap of 32,000 bytes per second. That is division, not a measured latency, and it ignores direction, cryptography and framing.

So on a relay the case for the change was weaker than our plan said. It still removes three trips and about 40 KB from every short message.

## Keys waiting on the shelf

0.22.0 borrows the shape of Signal’s PQXDH. A Signal user publishes signed one-time post-quantum prekeys to a server. Whoever starts a conversation takes one, and the server deletes it. A signed last-resort key covers the case where the one-time keys run out. [E. Kret and R. Schmidt, _The PQXDH Key Agreement Protocol_, Signal, revision 3 (2023, updated 2024)](https://signal.org/docs/specifications/pqxdh/)

A named room has no key server. Bob’s browser makes a small pool of single-use key pairs for Alice, each slot an ML-KEM-1024 and an HQC-5 pair, and advertises the public keys over their already authenticated link. The pool holds two keys when the path runs through a TURN relay and seven on a direct path, and refills at half. Each direction has its own pool. When Alice sends, her browser encapsulates to one unused pair and carries both ciphertexts with the message. Bob’s browser erases that pair once the message authenticates. There is no last-resort key. If Alice has used every key Bob advertised, her message waits for his next advert.

Each slot carries 8,805 bytes of public keys, and an advert of _n_ keys is 34 + 8,813 _n_ bytes. Seven keys take 61,725 bytes, which fits in one 65,490-byte cell. Two keys take 17,660 bytes. By division at 32,000 bytes per second, two keys cross a relay in about half a second, and seven would take almost two seconds.

## Where the ciphertext goes

The two ciphertexts, 1,568 bytes from ML-KEM and 14,421 from HQC, plus an AES-GCM nonce and tag, form a 16,017-byte capsule. Every data cell is 65,490 bytes, however little of it the message fills, so a short message’s first cell is mostly zero padding. The sender encrypts the meaningful prefix and writes the capsule where the last 16,017 bytes of padding would have been. The receiver restores the zeros before hashing, so every recipient checks the same Merkle leaf. The first cell stays the same size as every other cell. [Wire format, named per-message prekeys](https://github.com/p2party/p2party-js/blob/v0.22.0/docs/wire-format.md#named-per-message-prekeys)

The message’s root key comes from HKDF-SHA-512 over both shared secrets. The salt is derived from the connection’s authenticated handshake. The derivation binds the direction, the prekey identifier, the message’s Merkle root, both public keys and both ciphertexts. This follows the two-step derivation that NIST recommends for KEM secrets. A capsule cannot open under a later handshake on the same pair of browsers. [G. Alagic et al., _Recommendations for Key-Encapsulation Mechanisms_, NIST SP 800-227 (2025)](https://csrc.nist.gov/pubs/sp/800/227/final)

“Running late” now costs one cell plus Bob’s share of adverts. On a relay, one advert key per message costs 8,847 bytes, so the message costs **74,337 bytes**. On a direct path refilled four keys at a time, it costs 74,311.5. Both the old and new figures leave out receipts (65 bytes per cell and 65 per message), DataChannel setup and DTLS and SCTP framing.

The adverts have a visible cost of their own. DTLS hides what they say, but in an ordinary room each advert is a separate frame whose size anyone watching packet sizes can see. In a room with scheduled cover, every advert occupies a full cell.

## When the shelf misbehaves

Single-use keys add new ways to get stuck. A review before release found several, and 0.22.0 ships the fixes:

- If a key was reserved for a message whose capsule never left, the sender now releases it with a 42-byte abandon.
- To bound the work a peer can force, a receiver opens one capsule per key, releases an opened capsule that no cell uses within two minutes, and refills at most fourteen times a minute because of abandons.
- A sender whose pool stays empty for two seconds sends a 51-byte stock report. It backs off to 30 seconds, and the receiver re-sends any advert that was lost.
- A key is consumed only after a cell under it passes both its authentication tag and its Merkle proof. A malformed first cell consumes nothing.
- If the browsers re-authenticate after Bob acknowledged the first cell, Alice keeps the message ID and receipts. She sends a 16,095-byte recovery start under a new key and encrypts only the missing cells again.

The tests feed the receiver unknown, reused, misbound and tampered keys and malformed first cells, and check that none of them consumes a key. They also cover duplicate first cells, cells that arrive out of order and recovery after re-authentication. [Prekey tests](https://github.com/p2party/p2party-js/blob/v0.22.0/tests/cryptography/namedPrekeys.test.ts)

## Time and the cost of the layout

Under Bun on a development Mac, an ML-KEM-1024 operation took about 0.05 ms. HQC-5 in WebAssembly took about 36 ms per key pair, 72 ms per encapsulation and 143 ms per decapsulation. With both peers on one thread, twenty messages arrived in 4.9 seconds. Decapsulation, at about seven a second, capped how fast a sustained burst could reach any one recipient, whatever the pool size. The pool only decides how many messages can be in flight before a sender waits. SDK 0.23.0 made HQC much faster and moved encapsulation to the moment an advert arrives. [The next field note](/blog/faster-hqc-in-constant-time/)

The first layout had a cost we did not want. To keep every cell of a file the same size, 0.22.0 gave each cell the first cell’s capacity: 45,895 real bytes instead of 55,721 at 90% fill. A 1 MiB file took 23 cells instead of 19. In 0.23.0 the first cell holds 41,306 bytes and later cells hold 55,721 again, so the file takes 20 cells. Both releases change the wire format. Every member of a named room needs the current SDK, and a 0.21 peer fails with the policy-mismatch status. [CHANGELOG 0.22.0 and 0.23.0](https://github.com/p2party/p2party-js/blob/v0.23.0/CHANGELOG.md)

## What erasing a key buys

A copy of Bob’s secrets taken before a refill reproduces neither shared secret for messages sent to later keys. The tests check this. A copy of his pending keys can still open messages sent to those keys. This design is not recovery from an active compromise either: room identity credentials and pairwise control keys have their own boundaries.

Signal’s Sparse Post-Quantum Ratchet, SPQR, addresses a related problem under a different constraint. Its messages are small, so it splits ML-KEM keys and ciphertexts into erasure-coded chunks spread across many messages. p2party’s cells can carry a whole 16 KB capsule in their padding, as discussed in [Borrowing from SPQR](/blog/borrowing-from-spqr/). Neither Signal document establishes the security or performance of this design. [G. Connell and R. Schmidt, _Signal Protocol and Post-Quantum Ratchets_, Signal (2025)](https://signal.org/blog/spqr/)

## What we verified, and what could change the picture

The SDK’s check suite passed 2,574 tests with 2 skipped. On local services in Chromium and Firefox, the site’s named-room end-to-end test sent messages and a file, refreshed and downloaded again, and checked the PIN on expiry and leave. We have not tested physical devices on independent networks.

The open question is the size of the relay pool. Two keys keep the opening advert small on a 32,000-byte-per-second relay. If senders on real relayed paths often find Bob’s pool empty, two is too few. A test between separate home or mobile networks could count how often senders wait during an ordinary conversation, and for how long.
