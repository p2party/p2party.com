---
title: "A room invitation in 400 characters"
slug: "a-smaller-room-qr"
description: "How a shorter link gives a phone camera larger squares to read, and why manual exchange needs more frames."
author: "p2party"
date: "2026-12-23"
series: "Field notes"
seriesOrder: 36
status: "published"
storyPeriod: "2026-12-23"
commitAnchors: []
tags:
  - "rooms"
  - "qr"
---

Hold one phone up to another to scan a room invitation. If the code fills the same space on screen, a grid with fewer squares gives the camera a larger target for each square. We measured how much we could take out of the link while keeping every byte the room checks.

## The same invitation, twice

We created six fresh rooms with the standard settings and encoded each invitation both ways. All six gave the same sizes. These measurements include the web address. A different host or extra invitation fields can change them.

| What the camera reads   | Previous link | Compact link |
| ----------------------- | ------------: | -----------: |
| Characters in the URL   |           816 |          400 |
| QR version              |            23 |           15 |
| Squares across the code |           109 |           77 |
| Error correction level  |             M |            M |

The new code leaves a clear margin four squares wide on every side. We also took the logo out of the middle. At the same display width, including that margin on both codes, each new square is about 38% wider.

## Where did 416 characters go?

The invitation includes strings of hexadecimal and base64url characters wrapped in another layer of encoding. For example, a 32-byte value written in hexadecimal takes 64 characters. The browser packs those bytes directly with a small tag that says how to put them back. When the same value occurs twice in a row, a repeat tag can stand in for the second copy.

The receiving browser reconstructs the original invitation and passes it through the same room checks. There’s no short-link lookup. The private part stays after the `#` in the link. Treat it like a key and share it only with people you want to invite. [Round-trip tests](https://github.com/p2party/p2party.com/blob/master/tests/compactInvitation.test.ts)

The updated app still opens older links. The person scanning a compact invitation needs the updated reader. If an installed copy has been offline for a while, open it online to get the update before meeting somewhere without service.

## When one code isn’t enough

Manual exchange uses a sequence of codes for a much longer offer and answer. We reduced the default payload per frame from 180 characters to 100. In our example the QR version dropped from 10 to 7, and the camera had to collect 19 frames for the offer and 17 for the answer. Keep the phones steady through the loop.

In a [Chromium camera test](https://github.com/p2party/p2party.com/blob/master/e2e/qr-doorway.mjs) at a 390 by 700 viewport, the simulated camera recovered each side in about five seconds. The two browsers then exchanged texts without an HTTP request. A simulated camera can check the sequence and the decoded bytes. Physical phones still need testing for glare, focus and low light.

The regular hosted invitation takes a single scan. Under **Invite someone**, choose **Show QR code** to see the whole square and its white border without scrolling. Once you’ve connected, you can also [send a text when everyone else is offline](/blog/when-everyone-else-is-offline/).
