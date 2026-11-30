---
title: "How a file survives a reconnect, and what a validator can prove"
slug: "recovering-transfers-and-verifying-ledger-moves"
description: "A browser transfer with five missing frames, a 200 MiB file across two reloads, and the evidence a validator needs to accept a change of key."
author: "P2Party"
date: "2026-11-29"
series: "Field notes"
seriesOrder: 13
status: "published"
commitAnchors: []
tags: ["WebRTC", "delivery receipts", "commitments", "validator"]
---

Suppose you are halfway through sending a large file and your friend reloads the room. Their browser has already saved some of the file. How does yours know which pieces to send again? Now suppose a validator receives a request to change its signing key. How does another node know that the right person authorized it? Both questions call for evidence the recipient can check.

## What the browser remembers

WebRTC gives two browsers a data channel. A transport acknowledgement tells the sender about that connection. After a reload, the receiving app needs its own record of which pieces reached storage. The SDK exchanges receipts for those pieces. The sender can then recover several missing pieces together. This builds on the data transport specified by Jesup, Loreto and Tüxen (2021). [WebRTC Data Channels, RFC 8831, §6](https://www.rfc-editor.org/rfc/rfc8831#section-6)

We dropped five consecutive frames while two local Chromium browsers exchanged a 64 MiB file. The receiver recovered the missing pieces after one ten-second wait. It finished in 18.4 seconds from the start of the send. In a second run we reloaded the receiver twice during a 200 MiB transfer. It resumed after 5.6 and 7.6 seconds and finished in 40.1 seconds. The SHA-256 digest matched the original file in both runs. These timings describe two browsers on one computer. [SDK revision and test procedure](https://github.com/p2party/p2party-js/blob/337106ca1444075dd098f2bf98bd7e9df35e9f99/docs/e2e/README.md#send-memory-regression)

Sending many small messages had a different cost. The SDK created fresh WebAssembly memory for encryption, and an application keeping a failed transfer could keep its memory alive, too. The development SDK now keeps at most four sending memories per page. Two sends can run at once, borrowing two memories each. In the same local browser harness, all 294 messages reached their destination, including messages retried after the pending queue filled. Eight retained delivery errors kept zero of their sixteen measured native instances alive after collection. Both browsers in the large-file tests used the development code. The file-recovery experiments used the development revision. The website packages SDK 0.15.3. [SDK source and measurements](https://github.com/p2party/p2party-js/tree/337106ca1444075dd098f2bf98bd7e9df35e9f99/docs/e2e/send-memory)

An older peer uses a different transfer-recovery channel. A mixed pair can exchange chat messages, but a large file can exhaust its retries. Both peers need compatible recovery channels before the large-file results apply to them. [SDK compatibility notes for both transfer directions](https://github.com/p2party/p2party-js/blob/c04c9dc/CHANGELOG.md#unreleased)

## When Rooms becomes interactive

The website now asks the browser for the JavaScript a room needs as soon as it knows which page is opening. On an emulated phone, Rooms first showed content at 652 ms, up from 506 ms. React finished its first update at 942 ms, down from 1,316 ms. A field note showed content at 548 ms and finished its first update at 610 ms. Its previous readings were 542 ms and 979 ms. These are medians of four cold visits per build on one computer. [Test conditions and results](https://github.com/p2party/p2party.com/blob/master/docs/browser-testing.md#cold-page-loads)

## When a signaling worker disconnects

Each open WebSocket belongs to one worker. If that worker dies, the browser needs a new connection. Signaling server 0.3.0 now records the owner, its time-limited lease and queued signaling messages in PostgreSQL. A returning browser can land on another worker. Two workers racing to retire the old connection record one departure. An offline identity and its room memberships have a 90-day retention window by default, including when the server is full. [Server implementation and database tests](https://github.com/p2party/p2party-server/tree/4ce8f27146ddd7e1b4e0bc77c27be4d04a732eb7)

Room setup uses WebSocket because either browser can send an offer or a network candidate as soon as it is ready. An explorer query or a signed transfer has one request and one response, so the validator accepts ordinary HTTP. Server-sent events could carry a future one-way stream of new block headers. [Fette and Melnikov, _The WebSocket Protocol_, RFC 6455, §1.1 (2011)](https://www.rfc-editor.org/rfc/rfc6455#section-1.1) · [WHATWG, _HTML Living Standard_, §9.2, Server-sent events](https://html.spec.whatwg.org/multipage/server-sent-events.html)

## What the native verifier checks

A receiving commitment lets a payer name the next owner without receiving the owner's private signing key or secret nonce. In the proposed v2 format, the network, signature suite, nonce hash and public-key hash are bound together. To spend, the wallet opens that commitment and signs the particular move. The design adapts the voting-unit commitment in Karoukis (2023). A public payment or public read handle can still reveal information about a holder. [Karoukis, _Publicly verifiable delegative democracy with secret voting power_, arXiv:2302.14421v2](https://arxiv.org/abs/2302.14421v2) · [Walk through the commitment tree](/protocol/#walkthrough-commitments)

The native v2 verifier now checks seven forms of move. They cover a transfer, reclaiming a bonded position, registering a validator, rotating its key, changing its endpoint, retiring it, and presenting two conflicting signed headers. For example, to check conflicting headers, the caller supplies the historical author key. The verifier checks the signatures and the headers' relationship. The node still has to establish who was in the committee in that epoch and whether the evidence is timely. A second implementation agreed with the native verifier on 259 test vectors. That includes 21 accepted moves. [Move format and test vectors](https://github.com/p2party/libdemos/tree/feat/ledger-v2-native-moves/ledger)

The two spending suites exercised here are ML-DSA-65, a lattice-based signature, and SLH-DSA-SHA2-192s, a hash-based signature. Both standards specify how to authenticate bytes. Choosing a suite also changes what a wallet must transmit. In v2, a transfer with one input and one ordinary output occupies 5,520 bytes with ML-DSA-65 or 16,531 bytes with SLH-DSA-SHA2-192s. [NIST, _Module-Lattice-Based Digital Signature Standard_, FIPS 204 (2024)](https://doi.org/10.6028/NIST.FIPS.204) · [NIST, _Stateless Hash-Based Digital Signature Standard_, FIPS 205 (2024)](https://doi.org/10.6028/NIST.FIPS.205)

## When a validator cannot check a payment

Suppose a wallet submits a signed payment and the validator's verification process stops halfway through. Reporting that the payment is invalid would give the wallet the wrong answer. The development server starts a fresh process, checks its rules digest and tries the same bytes once more. A second failure leaves the validator without a verdict. If the check succeeds, it returns the move ID and every output ID. A completed check can also return a specific rejection, such as a payment signed for a different chain. The read-only server process holds no wallet or voting keys. [Server checker and reproduction steps](https://github.com/p2party/p2party-server/tree/45ea17132a38f01a73840388c4265e08f0d62caf/src/ledger/v2)

On 30 November, two local server workers exercised all 259 reference cases, including the 21 accepted moves. We compared the move ID, witness hash and every output ID on each acceptance. Changing the expected chain ID made the same signed payment fail. Two local databases then replayed the original Testnet 1 receipts, an ownership upgrade and a payment to the same state. Repeating that comparison with a separately administered node remains open. [Reference moves and expected results](https://github.com/p2party/libdemos/tree/7ef6b89f95c5b240dd39df20632fb0da9708c2af/ledger/vectors) · [Replay tests](https://github.com/p2party/p2party-server/blob/011b1ff/tests/ledgerUpgrade.throwaway.test.ts)

The server can also reconstruct the owner's commitment and the statement they signed. We tried one payment from each of the four signature suites. Each signature verified in its payment context. Adding one byte to that context made all four fail. Anyone implementing a wallet can check the same examples against the commitment tree. [Ownership and signature checks](https://github.com/p2party/p2party-server/tree/45ea17132a38f01a73840388c4265e08f0d62caf/src/ledger/v2) · [Commitment tree](/protocol/#walkthrough-commitments)

The native worker also has a separate mode for keeping private keys. A spending key may authorize a ledger move. A consensus key may sign a block, a validator link or a rotation. We tested those restrictions for four signature suites and imported each key file with OpenSSL. [Native worker source and key operations](https://github.com/p2party/libdemos/blob/44a0687b7290b6d658888d6b5a771a11ffde67fe/ledger/worker.md)

The two signature families use different private-key encodings. ML-DSA can regenerate a key from a 32-byte seed. An SLH-DSA private-key file carries three seed elements and the root of its public hash tree. The worker recomputes that root when it opens the file. The browser wallet continues to use its encrypted Testnet 1 backup and separate recovery code. [Massimo et al., RFC 9881, §6 (2025)](https://www.rfc-editor.org/rfc/rfc9881#section-6) · [Bashiri et al., RFC 9909, §7 (2025)](https://www.rfc-editor.org/rfc/rfc9909#section-7) · [Browser wallet recovery](/wallet/help/)

## Who decides which signed move came first?

Two correctly signed moves might spend the same input. Validators must agree which one took effect. Narwhal separates sharing transaction data from ordering it. Bullshark uses links in a directed acyclic graph of signed messages to derive a common order under its quorum and timing assumptions. The deployed writer commits one spend and rejects its competitor. Independent validators still need to agree which spend comes first and recover that order after disconnecting. [Danezis et al., _Narwhal and Tusk_, EuroSys 2022](https://doi.org/10.1145/3492321.3519594) · [Spiegelman et al., _Bullshark: The Partially Synchronous Version_, arXiv:2209.05633 (2022)](https://arxiv.org/abs/2209.05633)

On 30 November, signaling server 0.4.0 brought the ownership upgrade and whole-unit payments to public Testnet 1. Its RPC returned the same three signed receipts after deployment. The next record must follow the rules announced for height 4. An owner can restore the same backup, select a unit and sign its upgrade for zero fee. One operator currently orders these valueless transfers. Independent ordering and certified wallet checkpoints are the next consensus milestones. [Open the testnet explorer](/explorer/testnet/) · [Track the next milestones](/roadmap/#next-milestones)

## Reading a signed payment without wasting a copy

A whole-unit payment is 5,520 bytes with ML-DSA-65 or 16,531 bytes with SLH-DSA-SHA2-192s. JSON-RPC represents these bytes as hexadecimal. Our earlier reader created a temporary string for every byte. In nine warmed batches on an Apple M2 Max with Bun 1.4.5, the native hex decoder took 0.88 and 2.51 microseconds per payment. The earlier path took 234 and 696 microseconds. Passing the original bytes directly to the verifier reduced frame construction to 1.33 and 1.65 microseconds. These local measurements cover encoding and decoding. A user's wait for a receipt also includes signature verification, ordering, storage and the network. [Measurements and reproducible benchmark](https://github.com/p2party/p2party-server/blob/master/src/ledger/v2/TESTNET1.md#codec-measurements)

The room SDK also uses hexadecimal for hashes and transfer identifiers. On the same machine, encoding 16 KiB fell from 140.70 to 1.55 microseconds, and decoding it fell from 551.14 to 2.55 microseconds. A file metadata record now uses one bounded data view and encodes its name directly into the packet. Median encoding fell from 0.52 to 0.25 microseconds. The encoder preserves the existing bytes even when a UTF-8 character crosses the filename field boundary. SDK 0.15.3 ships these codecs. The timing run used the equivalent codec changes on the development branch. [SDK codec and benchmark, revision 5d3c543](https://github.com/p2party/p2party-js/blob/5d3c54327aa685e949e8623a2f4a479b5dec00b7/scripts/bench-wire-codecs.ts)

The validator verifies post-quantum signatures in libdemos and OpenSSL. The wallet uses the browser's native cryptography where available and carries a compiled provider for browsers missing a signing algorithm. A saved file and its recovery code can open the existing key in either implementation. A faster codec changes neither the signed bytes nor the cryptographic assumptions. [NIST (2024), _Module-Lattice-Based Digital Signature Standard_, FIPS 204](https://doi.org/10.6028/NIST.FIPS.204) · [NIST (2024), _Stateless Hash-Based Digital Signature Standard_, FIPS 205](https://doi.org/10.6028/NIST.FIPS.205)

Balance snapshots use SHA-256. The browser computes the existing fingerprint with Web Crypto, and Bun uses its built-in hasher. When both output sets are already on the device, replay sorts them into the same order and compares the records directly. A changed unit still fails the check. [W3C (2017), _Web Cryptography API_, §14.3.5](https://www.w3.org/TR/2017/REC-WebCryptoAPI-20170126/#SubtleCrypto-method-digest) · [Bun, _Hashing_](https://bun.com/docs/runtime/hashing)
