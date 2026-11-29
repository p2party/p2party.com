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

Sending many small messages had a different cost. The SDK created fresh WebAssembly memory for encryption, and an application keeping a failed transfer could keep its memory alive, too. The development SDK now keeps at most four sending memories per page. Two sends can run at once, borrowing two memories each. In the same local browser harness, all 294 messages reached their destination, including messages retried after the pending queue filled. Eight retained delivery errors kept zero of their sixteen measured native instances alive after collection. Both browsers in the large-file tests used the development code. The website currently packages SDK 0.15.2. [SDK source and measurements](https://github.com/p2party/p2party-js/tree/337106ca1444075dd098f2bf98bd7e9df35e9f99/docs/e2e/send-memory)

An older peer uses a different transfer-recovery channel. A mixed pair can exchange chat messages, but a large file can exhaust its retries. Both peers need compatible recovery channels before the large-file results apply to them. [SDK compatibility notes for both transfer directions](https://github.com/p2party/p2party-js/blob/c04c9dc/CHANGELOG.md#unreleased)

## When Rooms becomes interactive

The website now asks the browser for the JavaScript a room needs as soon as it knows which page is opening. On an emulated phone, Rooms first showed content at 652 ms, up from 506 ms. React finished its first update at 942 ms, down from 1,316 ms. A field note showed content at 548 ms and finished its first update at 610 ms. Its previous readings were 542 ms and 979 ms. These are medians of four cold visits per build on one computer. [Test conditions and results](https://github.com/p2party/p2party.com/blob/master/docs/browser-testing.md#cold-page-loads)

## When a signaling worker disconnects

Each open WebSocket belongs to one worker. If that worker dies, the browser needs a new connection. The 0.3.0 release candidate records the owner, its time-limited lease and queued signaling messages in PostgreSQL. A returning browser can land on another worker. Two workers racing to retire the old connection record one departure. An offline identity and its room memberships have a 90-day retention window by default, including when the server is full. [Server implementation and database tests](https://github.com/p2party/p2party-server/tree/9adf98863823de68d05c4e47fd6a8c15e997fc17)

Room setup uses WebSocket because either browser can send an offer or a network candidate as soon as it is ready. An explorer query or a signed transfer has one request and one response, so the validator accepts ordinary HTTP. Server-sent events could carry a future one-way stream of new block headers. [Fette and Melnikov, _The WebSocket Protocol_, RFC 6455, §1.1 (2011)](https://www.rfc-editor.org/rfc/rfc6455#section-1.1) · [WHATWG, _HTML Living Standard_, §9.2, Server-sent events](https://html.spec.whatwg.org/multipage/server-sent-events.html)

## What the native verifier checks

A receiving commitment lets a payer name the next owner without receiving the owner's private signing key or secret nonce. In the proposed v2 format, the network, signature suite, nonce hash and public-key hash are bound together. To spend, the wallet opens that commitment and signs the particular move. The design adapts the voting-unit commitment in Karoukis (2023). A public payment or public read handle can still reveal information about a holder. [Karoukis, _Publicly verifiable delegative democracy with secret voting power_, arXiv:2302.14421v2](https://arxiv.org/abs/2302.14421v2) · [Walk through the commitment tree](/protocol/#walkthrough-commitments)

The native v2 verifier now checks seven forms of move. They cover a transfer, reclaiming a bonded position, registering a validator, rotating its key, changing its endpoint, retiring it, and presenting two conflicting signed headers. For example, to check conflicting headers, the caller supplies the historical author key. The verifier checks the signatures and the headers' relationship. The node still has to establish who was in the committee in that epoch and whether the evidence is timely. A second implementation agreed with the native verifier on 259 test vectors. That includes 21 accepted moves. [Move format and test vectors](https://github.com/p2party/libdemos/tree/feat/ledger-v2-native-moves/ledger)

The two spending suites exercised here are ML-DSA-65, a lattice-based signature, and SLH-DSA-SHA2-192s, a hash-based signature. Both standards specify how to authenticate bytes. Choosing a suite also changes what a wallet must transmit. In v2, a transfer with one input and one ordinary output occupies 5,520 bytes with ML-DSA-65 or 16,531 bytes with SLH-DSA-SHA2-192s. [NIST, _Module-Lattice-Based Digital Signature Standard_, FIPS 204 (2024)](https://doi.org/10.6028/NIST.FIPS.204) · [NIST, _Stateless Hash-Based Digital Signature Standard_, FIPS 205 (2024)](https://doi.org/10.6028/NIST.FIPS.205)

## Who decides which signed move came first?

Two correctly signed moves might spend the same input. Validators must agree which one took effect. Narwhal separates sharing transaction data from ordering it. Bullshark uses links in a directed acyclic graph of signed messages to derive a common order under its quorum and timing assumptions. The project still has to connect native v2 verification to durable state, prove that a recovering node reaches the same order, and exercise that recovery with independently operated validators. [Danezis et al., _Narwhal and Tusk_, EuroSys 2022](https://doi.org/10.1145/3492321.3519594) · [Spiegelman et al., _Bullshark: The Partially Synchronous Version_, arXiv:2209.05633 (2022)](https://arxiv.org/abs/2209.05633)

The public wallet and explorer continue to use Testnet 1. It has a single operator, and its units have no monetary value. No wallet migration is required for these development tests. [Open the testnet explorer](/explorer/testnet/) · [Track the next milestones](/roadmap/#next-milestones)
