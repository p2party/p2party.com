---
title: "The packages are on npm"
slug: "the-packages-are-on-npm"
description: "Follow one browser room from an npm install to the WebAssembly it runs. The website, another app and a reader of the release can now compare the exact files they use."
author: "p2party"
date: "2026-12-07"
series: "Field notes"
seriesOrder: 32
status: "published"
storyPeriod: "2026-12-07"
commitAnchors:
  - "96bf311"
  - "d7dc8ad"
  - "a75406d"
  - "3ac8b47"
  - "8c5fea7"
tags:
  - "rooms"
  - "wallet"
  - "releases"
---

> See the [developer guide](/developers/#install) for the published package and the offline delivery changes included in the website build.

Suppose you want to put a p2party room in your own page. When two people open it, how can you tell whether their browsers run the same room and encryption code as ours?

Start with `npm install --save-exact @p2party/rooms@0.1.3`. The room package names the exact versions of the four layers it uses. One handles peer sessions, one opens connections, one describes the messages they exchange, and one holds the cryptography. Each imports the others by name. When two layers need encryption, they reach the same installed copy and the same WebAssembly loader. The application supplies the page and the words a person sees when a connection fails. [Room API and two-browser example](/developers/) · [Dependencies of this rooms release](https://github.com/p2party/p2party-js/blob/rooms-v0.1.3/packages/rooms/package.json)

## Follow the files

Take the encrypted part of the room. GitHub builds the WebAssembly from pinned sources and publishes the crypto package archive alongside its SHA-512 checksum. npm records the digest of the archive in the application's lockfile. You can compare the two after decoding npm's base64 digest to the hex used by the release. Once the browser loads, the crypto loader also checks the digest of the WebAssembly file itself. These are two different files with two different checksums. [Crypto release and checksum](https://github.com/p2party/p2party-js/releases/tag/crypto-v0.1.4) · [Loader and source pins](https://github.com/p2party/p2party-js/tree/crypto-v0.1.4/packages/crypto)

There are seven SDK packages. A page that needs only the wire format can install `@p2party/protocol` on its own. A developer experimenting with introductions can install `@p2party/rendezvous`. Six packages also have browser modules on the CDN. The seventh, `@p2party/wallet`, ships as source. Our testnet wallet imports it alongside `@p2party/ledger-client@0.7.2-testnet.2`, whose source lives with the ledger in the server repository. A room has no dependency on either wallet package. [SDK packages](https://github.com/p2party/p2party-js/tree/96bf311/packages) · [Ledger client release](https://github.com/p2party/p2party-server/releases/tag/ledger-client-v0.7.2-testnet.2)

A developer writing an encrypted backup tool can start with the crypto package alone. Its examples generate a recipient key, encapsulate a secret with ML-KEM or HQC, and recover it using the recipient’s secret key. A second example encrypts and opens a payload with the hybrid HPKE profile. We ran those examples in Node, without a room or signaling server. [Cryptography examples](https://github.com/p2party/p2party-js/blob/crypto-v0.1.4/packages/crypto/README.md)

## What a room pays to connect

We measured ten pairs of fresh Chromium contexts on one Apple M2 Max. Each pair exchanged an invitation through the test harness, then used a real WebRTC data channel over loopback. Admitting the second member took a median 170.9 ms. We sent a short text, then a 1 MiB file and checked the bytes at the receiver. The timings and the runner are public, alongside the Node benchmarks for key exchange and encrypted sessions. [Measurements and reproduction steps](https://github.com/p2party/p2party-js/blob/rooms-v0.1.0/docs/benchmarks.md)

The SDK also documents two designs for other applications. A Matrix client extension can carry an invitation and open a separate peer connection. A LoRa gateway can use a KEM independently. One padded session frame takes 65,490 bytes, which a radio implementer can compare with their usable bytes per transmission. [Transport adapter guide](https://github.com/p2party/p2party-js/blob/rooms-v0.1.0/docs/transport-adapters.md)

## What we tried

One browser profile joined two rooms, each with a different peer. We sent text and files in both directions at once. The peers received the filenames we expected, but Chromium canceled a download. The room had already removed its temporary transfer file. The website had kept a reference to it. The site now streams the bytes into a `Blob` before its receive callback returns. We downloaded four files and checked their SHA-512 digests, including two with the same name and different contents. Messages stayed in their own transcripts when one tab reloaded and when it closed. [Receiving files in an independent application](https://github.com/p2party/p2party-js/blob/master/docs/room-api.md#keep-a-received-file-for-later)

We installed the split packages in the website and opened two Chromium browsers against local services. At both phone and desktop window sizes, one person could enter another's room through the introduction stores, through a link's backup door, and by words and a PIN. A guest who reloaded during a words-and-PIN join recovered their place. We also ran the developer guide's example in two browsers and saw a message arrive at each end. These checks cover what happens when an application puts the packages back together. The phone-sized window uses the computer's network. A physical phone on mobile data exercises a different path. [Browser test scenarios](https://github.com/p2party/p2party.com/tree/master/e2e) · [What a physical phone found in the previous release](/blog/what-one-computer-could-not-show-us/)

## What iPhone Safari did on the live site

We drove Safari over USB while the iPhone used Wi-Fi to a separate 5G hotspot. The desktop had a different public address. The phone joined twice by link, twice with words and a PIN, and once through the backup door with the introduction stores blocked. It also created a room for the desktop. Each of the six rooms delivered text and a 65,536-byte WAV in both directions. All twelve received files matched their SHA-512 digests. Both browsers reported direct, server-reflexive ICE candidates in every exchange.

We then opened two rooms in two Safari tabs. Each tab had its own desktop peer. Four files arrived with the expected digests, including same-name files with different contents. Each of the four transcripts contained only its own room’s messages. Closing the first tab left the second room usable. When a desktop host left or disconnected, the remaining iPhone took over and admitted a new peer through the original link. Its “Hosting transferred automatically to you” notice cleared while the earlier message stayed in place.

Losing the data connection exposed a separate failure in rooms 0.1.0. We closed the active WebRTC channel while leaving both pages and the hotspot running. Both browsers lost the selected path. The earlier messages stayed on screen, but new messages stopped arriving. A second trial also lost delivery after a Safari tab spent 35 seconds in the background. A field test between two mobile carriers remains on the roadmap. [Roadmap](/roadmap/)

## Recovering a room through another shared room

In the rooms 0.1.1 field test, the same desktop and physical iPhone shared rooms A and B. We cut A’s entire WebRTC connection and blocked its signaling and introduction services. B carried the encrypted exchange that reconnected A. A message typed and queued during the break reached Safari in 1.98 seconds. B remained usable, and each room showed only its own messages. With a single room and a surviving control stream, the first message reached Safari in 2.95 seconds. These are individual runs on Wi-Fi to a separate 5G hotspot.

We also interrupted a 1 MiB file after roughly 192 KiB of encrypted traffic reached the receiver. Both the upload to the iPhone and the upload from it resumed. The completed files matched their original SHA-512 digests. In a separate Linux test, replacing an IPv6 prefix and closing the direct route left a temporary TURN channel available for negotiation. Both endpoints received a fresh message over the new direct IPv6 path 2.31 seconds after the interruption. The controlled router reopened after 0.81 seconds. [Room recovery API](https://github.com/p2party/p2party-js/blob/rooms-v0.1.1/packages/rooms/README.md#recover-a-room-when-a-phone-changes-networks)

In a room of three, the iPhone showed **1 connected · 1 reconnecting** within 24 and 27 milliseconds in two runs. The phone and the reachable member exchanged messages while we held the other connection down. Once we lifted the block, Safari saw a new direct connection to that member in about 3.3 seconds in both runs. Neither browser made another signaling-door request.

We then closed the entire peer connection with a message waiting to send and no other room or member available. In a controlled test, an authorized TURN relay carried fresh connection details. The queued message reached its recipient over a new direct connection after 26.1 seconds. Both peers exchanged messages and the operator received its grant back.

We also tested a network where new direct connections could not get through. In the lab, two browsers used an eligible coturn relay for encrypted messages and files. When we allowed direct connections again, the peers exchanged new messages directly and returned the relay grant within 9.8 seconds. On the iPhone, a public operator reported that no relay slot was free during a forced return. On another run, the operator granted the signaling relay. Safari exchanged fresh connection details, returned the grant and delivered new messages both ways over a direct connection. The first message took 69 seconds on rooms 0.1.1, including a host change during recovery. [Operator limits](/blog/counting-relay-grants-by-address/)

While testing the Safari wake-up change before release, we opened two Safari tabs on the same iPhone, each in a room with a different desktop peer. We reloaded room A, left B in the background for another 35 seconds, then closed A and sent a message in B. Safari showed it was reconnecting in 1.2 seconds. The queued message arrived once after 16.9 seconds, and the reply came back to B. With an additional 100 seconds in the background, feedback appeared in 1.2 seconds and delivery took 49.6 seconds. Each room kept its own messages and attachments. The iPhone used Wi-Fi to the same 5G hotspot throughout both runs.
