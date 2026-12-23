---
title: "One reader per ciphertext"
slug: "one-reader-per-ciphertext"
description: "A room used to encrypt a message once and give each recipient its own key to the same ciphertext. Now every text and every file is sealed separately for each recipient, so no encrypted byte opens for two people. What that changes, what it costs the sender’s upload, and what it makes possible."
author: "p2party"
date: "2026-12-06"
series: "Field notes"
seriesOrder: 28
status: "published"
storyPeriod: "2026-12-06"
commitAnchors:
  - "31c5c2c"
tags:
  - "cryptography"
  - "post-quantum"
  - "rooms"
  - "measurement"
---

> This article describes live delivery. A [text stored for an offline member](/blog/when-everyone-else-is-offline/) uses separate pickup keys and exposes its length.

When a room of three sends a message, how many people can open each encrypted byte?

Until this change, two. The author drew one random content key, encrypted the text or file once under it, and wrapped that key separately for each recipient, under one of the recipient’s single-use X25519, ML-KEM-1024 and HQC-5 prekeys. A member who forwarded the message carried the body once and one wrapped key per onward recipient, and could open none of them unless it was a recipient itself. [The forwarder was reading](/blog/the-forwarder-was-reading/) The wrapped keys had one reader each. The body had as many readers as there were recipients.

The project’s rule is stricter: every encrypted byte can be read by exactly one recipient. The SDK’s room now follows it, and since the site takes its room from the SDK, so does every room on p2party.com. [The site takes the room from the SDK](https://github.com/p2party/p2party.com/commit/31c5c2c)

## How a text is sealed now

The author seals each text for each recipient under that recipient’s own content key, which comes from a capsule made for that recipient alone from one of its prekeys. On a direct link a recipient receives one cell. For recipients reached through the coordinator, the author sends the coordinator one record holding each relayed recipient’s part, none of which the coordinator can open. The author signs the text with its room identity, and the recipient checks that signature after it decrypts. [Room API: one reader per ciphertext](https://github.com/p2party/p2party-js/blob/v0.24.0/docs/room-api.md#one-reader-per-ciphertext)

The content is encrypted with AES-256-GCM, and each record’s nonce is its index under that key. [`src/groupEnvelopes.ts`](https://github.com/p2party/p2party-js/blob/v0.24.0/src/groupEnvelopes.ts)

## How a file is sealed now

A file gets a key per recipient as well. The author first signs a manifest: the file’s id, name, type and size, the chunk size of 59,392 bytes, and a SHA-512 Merkle root over the plaintext chunks, each leaf salted with a random value drawn for that file. Each recipient receives the manifest at index 0 and chunk i at index i + 1, each with its Merkle path inside the encryption. It checks every chunk against the signed root after decrypting it, whoever delivered it, and acknowledges what it has. Once the whole file verifies, it signs a receipt over the root. [`src/room/roomContent.ts`](https://github.com/p2party/p2party-js/blob/v0.24.0/src/room/roomContent.ts) · [R. C. Merkle, "A Digital Signature Based on a Conventional Encryption Function", CRYPTO 1987, LNCS 293, pp. 369–378](https://doi.org/10.1007/3-540-48184-2_32)

The salt, which only recipients see, keeps the root from telling anyone else anything: without it, someone who saw the root and guessed the file could check the guess.

## What changes, and what does not

For a text that every member receives, who reads it does not change: every member is a recipient and reads its own copy. What changes is what each key opens.

- **A key opens one copy.** No byte the author encrypts can be opened by two recipients. A coordinator that is itself a recipient opens its own copy and none of the copies it forwards.
- **Receipts belong to their recipient.** A recipient acknowledges a text or a run of chunks with a 64-byte token, an HMAC-SHA-512 under a key derived from its content key. With one content key per recipient, only that recipient and the author can make the token, so no other member, the forwarder included, can claim delivery on its behalf.
- **A chunk can be passed on.** A member that holds chunk i can decrypt and verify it, then seal it again for one other recipient under a key of its own, with the author’s signed manifest inside. That recipient checks the chunk against the author’s root as it checks any other. The room accepts such chunks today. Nothing sends them yet: that is the planned swarm sending, which would spare the author an upload per recipient. [Roadmap](/roadmap/#next-milestones)

What a forwarding member sees is unchanged: the author, the targets, the envelope ids, sizes and times, and no content. [What each party learns](https://github.com/p2party/p2party-js/blob/v0.24.0/docs/one-room.md#9-what-each-party-learns)

## What it costs

The SDK measured the new layer in Chromium in a room of three (`tests/browser/roomBytes.browser.mjs`):

- a 39-byte text costs 76,369 bytes on the wire per recipient, prekey refills and receipts included;
- for a member reached through the coordinator, 66,153 bytes on the first hop and 65,856 on the second;
- a 1 MiB file to two recipients costs its author 2,491,198 bytes: two copies of 1,245,599.

Before this change the SDK measured, on the website’s own transport of the time, 216 KB per recipient for a short text in a room of three, and 249 KB with one member behind the coordinator. Every record then took its own 65,490-byte frame on each hop. The fall to about 76 KB comes from the new transport, which carries short records without padding them to a frame, not from sealing per recipient. [Measurements before the change](https://github.com/p2party/p2party-js/blob/v0.24.0/docs/one-room.md#7-the-content-layer-one-not-two)

The file is where one reader per ciphertext costs something. Before, the author uploaded a 1 MiB file once, 1.84 MB with framing, and the coordinator sent the second copy. Now the author uploads one sealed copy per recipient, about 1.25 MB for each, so the upload grows with every recipient. Swarm sending is the planned answer.

## What we did not establish

- Anything on a phone or across real networks. These numbers come from the SDK’s tests in Chromium on one machine.
- An independent review. The way the room combines X25519, ML-KEM-1024 and HQC-5, its prekey pools and its content layer are research protocols. ML-KEM-1024 is standardised in FIPS 203; HQC-5 uses the upstream v5.1.0 parameters. [NIST, FIPS 203 (2024)](https://doi.org/10.6028/NIST.FIPS.203)
- Traffic analysis. Sealed content fills cells of one size, but control records are not padded, and the room has no fixed sending schedule. An observer can still count records and time them.

If members passed chunks on to each other, how much of the author’s upload would that save on a real network? Swarm sending will have to measure it.
