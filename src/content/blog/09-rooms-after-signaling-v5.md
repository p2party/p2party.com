---
title: "Your contacts and files after signaling v5"
slug: "rooms-after-signaling-v5"
description: "What changes when you reopen a room, what two browsers verified on the public service, and the next device and privacy checks."
author: "Dimitris Karoukis"
date: "2026-11-27"
series: "Road to protocol-v3"
seriesOrder: 9
status: "published"
storyPeriod: "2026-11-27"
commitAnchors: []
tags: ["WebRTC", "signaling", "identity", "file transfer"]
---

The web app now uses SDK **0.15.0**. When you reopen a room, your browser opens a WebSocket without putting your identity key in its URL. It signs a challenge for that signaling host and joins using a SHA-512 hash of the invitation capability. The service can still associate that room with its members' keys and connection times. Signaling uses protocol **5**. Each pair of peers continues to encrypt messages and files using protocol **4**. [Signaling health](https://signaling.p2party.com/health) · [SDK source](https://github.com/p2party/p2party-js/tree/v0.15.0)

## Contacts and history after a reload

A server can assign your contact a different routing ID after a reconnect. The address book and block list now follow the Ed25519 key the peer actually proves. The local database migrates entries with a usable public key. Older messages stay readable. Where a message has no authenticated sender key, it cannot be used to add or block a contact. A recovery phrase restores the corresponding identity on another device. Its chat history and files stay in the original browser profile.

If a file send finished preparation before the sender reloaded, it can resume from the missing chunks. Deleting a room or message now reports a file that the browser could not remove. Cleanup can retry after the next start. This matters when a tab still holds a file open. [SDK migration notes](https://github.com/p2party/p2party-js/blob/v0.15.0/CHANGELOG.md)

## What reached another browser

Two fresh Chromium profiles opened an invitation on the public site, authenticated, and exchanged a short message and a 32 KiB file. The receiver read the message back from storage and compared every byte of the disk-backed file. Both browsers reported a selected host/server-reflexive ICE path, so this transfer ran directly. A second fresh pair repeated the checks with TURN forced on both browsers. Both reported relay/relay candidates. These runs measured delivery and integrity. They did not measure latency.

The larger file tests used a local signaling server. The receiver recovered a dropped chunk and read the complete 16 MiB file after reloading. In a separate run, the sender reloaded partway through a 64 MiB file. The receiver verified every byte and the sender's identity. Three local peers also exchanged messages and recovered after a wrong room PIN. These are the file sizes exercised by those checks. The SDK's configured transfer ceiling is 10 GiB. [Browser acceptance report](https://github.com/p2party/p2party-js/blob/v0.15.0/docs/e2e/release-0.15.0.md)

## What comes next

The web release is available now. Android debug and unsigned release APKs build for API 37. On an Android 16 emulator the PIN screen resized when the keyboard opened and returned to its original height when it closed. The next native checks are Android 17 local-network permission grant and denial, a real LAN connection, and TURN fallback on a physical device. The native apps still need signing and device validation.

Independent review of the peer protocol and wide-area measurements of recovery and cover traffic remain open. The two-store rendezvous prototype can connect two local browsers, but the public room flow still uses the signaling service. [SDK roadmap](https://github.com/p2party/p2party-js/blob/master/ROADMAP.md) · [Native protocol tests](https://github.com/p2party/p2party-js/tree/v0.15.0/tests/cryptography)

## A separate network for testing transfers

The P2Party testnet is live. A fresh installation of its wallet client checked both chain IDs and read the genesis head at height zero. The wallet, source and genesis are public downloads. Developers can request a test unit and submit a native post-quantum transfer. Chat rooms, contacts and files operate independently of this experiment. Genesis created 128 units of weight one, with no monetary value. The operator can grant an existing unit to a fresh receive commitment. A wallet signs a spend with ML-DSA-65 or SLH-DSA-SHA2-192s, and anyone can check the resulting receipt. [Developer guide and genesis](https://github.com/p2party/p2party-js/blob/master/docs/testnet-1.md) · [Native transfer verifier](https://github.com/p2party/libdemos/tree/ceef24a8bf1f5dee045e72c838ffdbf080d9cd83/ledger)

One validator orders transfers. The Ethereum-facing chain ID is `1345474644` (`0x50325054`), which client libraries can use to identify the endpoint. The client signs native transfers. EVM execution, proof of stake, independent validators and mainnet monetary rules remain outside this design. [Validator health endpoint](https://signaling.p2party.com/rpc/health) · [Wallet and RPC examples](https://github.com/p2party/p2party-js/blob/master/docs/testnet-1.md#verify-and-spend-a-unit)

The first grant moved one existing unit at height 1. At height 2 an ethers client spent it with ML-DSA-65. At height 3 a viem client spent the same unit with SLH-DSA-SHA2-192s. Both checked historical balances and recovered their original receipts when they resubmitted the exact signed bytes. The final output retained weight one. Compare the height-2 output ID with the height-3 input ID to follow the unit. [Check the final weight](https://github.com/p2party/p2party-js/blob/master/docs/testnet-1.md#verify-the-first-public-transfers)

```sh
curl -fsS -H 'Content-Type: application/json' \
  --data '[{"jsonrpc":"2.0","id":2,"method":"demos_getTransferByHeight","params":["0x2"]},{"jsonrpc":"2.0","id":3,"method":"demos_getTransferByHeight","params":["0x3"]}]' \
  https://signaling.p2party.com/rpc |
  jq 'sort_by(.id) | map(.result | {height, inputId, outputId})'
```
