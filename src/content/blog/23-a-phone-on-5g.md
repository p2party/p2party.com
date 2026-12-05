---
title: "A phone on 5G: five joins in eight"
slug: "a-phone-on-5g"
description: "We joined both kinds of room from an iPhone on mobile data. The words-and-PIN room connected four times in four, in about two seconds or less. The room kept by its members connected five times in eight and took 14.6 to 26.5 seconds. What differs, what we did not establish, and what changes."
author: "p2party"
date: "2026-12-05"
series: "Field notes"
seriesOrder: 23
status: "published"
storyPeriod: "2026-12-05"
commitAnchors:
  - "5da66c3"
  - "1e71c33"
tags:
  - "rooms"
  - "mobile networks"
  - "measurement"
  - "interface"
  - "peer-hosted rooms"
---

Does a room that works between two laptops also work from a phone on mobile data? On 5 December the project’s owner tried it and said no: a room made on a computer did nothing on a phone on 5G, and the link from its QR code showed only the home page. We repeated the test with instruments on both ends.

## The test

The site was p2party.com as deployed that day, with SDK 0.23.0 and signaling server 0.12.0. The host was headless Chromium on a Mac on home Wi-Fi. The guest was Safari on an iPhone 15 Pro with iOS 18.7, on a 5G connection, driven over USB. A script on each end recorded WebRTC state changes and no addresses.

There were twelve attempts in two runs, on one phone, one carrier and one day. They are observations, not rates. In the second run each attempt used a fresh room, and times run from pressing Join on the phone to the phone showing the room with both members. The scripts and raw results are not published yet.

## What happened

| Room                                | Attempts | Joined | Time when joined        |
| ----------------------------------- | -------: | -----: | ----------------------- |
| Kept by its members, joined by link |        8 |      5 | 14.6 to 26.5 seconds    |
| Words and a PIN                     |        4 |      4 | about 2 seconds or less |

In one join that we timed in parts, the introduction took 6.5 seconds and the room’s own connection 1.4 seconds more. The phone then showed “The room is confirming you…” for about 10 seconds.

The three failures ended on three different screens:

1. The introduction connected. The room’s own connection stayed in “checking” for about 15 seconds and closed. The screen read “The WebRTC connection ended.” and offered nothing to press.
2. The introduction never completed. After about a minute the screen read “This connection is too slow for a private introduction. Try another network.” It offered nothing to press either.
3. After 2.6 seconds the screen showed a line meant for a programmer: “blindRendezvousPrototype: two separately keyed stores must be reachable”.

## What differs between the two rooms

**Where the link lands.** A link to a room kept by its members named the home page and was 830 characters long. The home page appeared first. The Join dialog followed about 4 seconds later on a first visit, and after 0.8 to 1.3 seconds once the files were cached. A words-and-PIN link opens the room’s own page.

**What the introduction costs.** A browser joining by link reads and writes two introduction stores throughout, about 34 MB a minute for each seat. On mobile data it can run out of time. [What an introduction costs](/protocol/#blind-rendezvous)

**How the connection is set up.** In a words-and-PIN room the browsers send each other connection candidates through the signaling server as they find them, and the server can relay. A link gathers its candidates first, sends one description and has no relay. [E. Ivov, J. Uberti and P. Saint-Andre, _Trickle ICE_, RFC 8838 (2021)](https://www.rfc-editor.org/rfc/rfc8838)

## What we did not establish

- Why the room’s own connection failed in the first failure, after the introduction had connected the same two devices. Slow address gathering on the phone is the leading explanation. A recording of that phase would confirm it or rule it out.
- What the phone’s camera does with the QR code. The link itself, opened in Safari, showed the Join dialog every time.
- Anything about other carriers, Android, or two phones on mobile data. One run on a second carrier could move every number above.

## What changes

**Create a room still makes the room kept by its members.** The other room connects faster because a server holds its member list and guides every connection. [What each room tells its server](/blog/one-room-fewer-words/)

**That room now has the other room’s page.** It opens on the room page, with the header, menu, messages and composer of a words-and-PIN room. New links read `https://p2party.com/r/#…` and open that page. Earlier links still work. [The change](https://github.com/p2party/p2party.com/commit/5da66c3)

**A failed join is no longer a dead end.** The page tries once more by itself, then offers **Try again**. It says what went wrong in one plain sentence and keeps the kind of error in a connection report you can copy. [The browser check](https://github.com/p2party/p2party.com/commit/1e71c33)

**A way in through the server is planned, not shipped.** A member whose private entry fails will enter the same room through the signaling server, with candidates sent as they are found and a capped relay. It needs SDK 0.24 and signaling protocol 8. Until then the failure screen offers a separate words-and-PIN room and says that our server will see who joins it. [Roadmap](/roadmap/#now-one-room)

None of this makes an introduction faster. A join that took 20 seconds still takes 20 seconds.

## One failure the retry does not fix

We tested the retry on local services by breaking the room’s connection on purpose. When it broke before it opened, as in the first failure above, the second try joined. When we closed it 50 ms after it opened, the host had already added the guest and the guest never learned it. Six more tries over three and a half minutes all failed. A room of two does not retire the other member’s seat without that member, so it could admit nobody else and the host has to make a new room. On the phone the room spent about 10 seconds confirming the guest, so this window may be wider there. We have not seen it on a phone. [Membership notes](https://github.com/p2party/p2party.com/blob/1e71c33/docs/rolling-group-membership.md#admission-and-refresh)

**Update, 5 December 2026.** This failure is fixed on local services by room format 6: an addition only reserves a seat until the guest proves it heard, and a second try comes back as the same identity. Room links made before that change, including the earlier links described above as still working, are retired. [Added is not seated](/blog/added-is-not-seated/)

The new page has not been on the phone yet. The same script will run against it before it ships, as it will before every later room change. Would the first failure have recovered on a second try over 5G? That run is how we find out.
