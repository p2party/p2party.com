---
title: "Added is not seated"
slug: "added-is-not-seated"
description: "A room cannot know that a guest heard it was let in. When the link dropped at that moment, a room of two could admit nobody again. Now an addition only reserves a seat, the guest takes it by proving it heard, and a second try comes back as the same identity."
author: "p2party"
date: "2026-12-05"
series: "Field notes"
seriesOrder: 24
status: "published"
storyPeriod: "2026-12-05"
commitAnchors:
  - "e011535"
tags:
  - "rooms"
  - "membership"
  - "peer-hosted rooms"
  - "failure handling"
---

When does a guest become a member of a room? Until this change, at the moment the room certified the addition. That sounds right, and it let one dropped connection leave a room of two unable to admit anyone again.

## The failure

A room kept by its members has no server that holds its member list. The coordinator, the member who admits newcomers, sends a guest the room's signed history. The guest signs its request to join, the members certify the addition by majority, and the certificate goes back to the guest.

If the link drops after the certificate exists and before it reaches the guest, the two sides disagree. The room counts a member that does not know it is one. In a room of two that member's vote is half of every majority, so the host could not retire the seat without it, could not admit anyone else, and offered only a way back for that one member. The guest's automatic second try used a fresh identity, which the room had never seen. On local services, with the link closed 50 ms after it opened, six tries over three and a half minutes all failed. [One failure the retry did not fix](/blog/a-phone-on-5g/#one-failure-the-retry-does-not-fix)

No protocol removes that moment. The last message of any exchange can be lost, and its sender cannot tell whether it arrived. This is the two generals' problem, first described by E. A. Akkoyunlu, K. Ekanadham and R. V. Huber in "Some constraints and tradeoffs in the design of network communications" (SOSP 1975) and named by J. Gray in "Notes on Data Base Operating Systems" (Operating Systems: An Advanced Course, 1978). What a protocol can choose is who is stuck when it happens.

## Added, then seated

The room format is now version 6. An addition only reserves a seat: the certificate lists the newcomer as arriving. An arriving member votes on nothing, counts toward no majority and receives no messages. When the guest installs the certificate that added it, it signs the latest record of the room's history, the one that names it, and sends that signature to the coordinator. The members certify the signature as a second change, a seat, by the same majority as any other change. Then the guest is a member. [The change](https://github.com/p2party/p2party.com/commit/e011535)

If the link drops between the two steps, the room has lost nothing. It still has the majority it had, and it can admit the next person.

Raft adds servers in a similar way. A new server first joins as a non-voting member and counts toward majorities only once it has caught up. [D. Ongaro, _Consensus: Bridging Theory and Practice_, PhD thesis, Stanford University, 2014, §4.2.1](https://github.com/ongardie/dissertation) The room waits for something else: proof that the guest heard, not a copy of the history.

## The same identity

The other half of the change is in the guest's browser. It now keeps one identity for one invitation. The automatic second try, **Try again** and a reload within 15 minutes all join as the identity the first try used. That identity is kept in the vault that already holds a member's keys across a reload, sealed with a key that stays in the tab's session storage.

When the coordinator receives a newcomer's request from an identity that already holds a seat, it does not add it again. It sends the certified history with nothing new to grant. A guest the room had added then proves its seat. A guest the room had already seated is simply a member again.

A seat nobody takes blocks nothing. The coordinator proposes to retire it 15 minutes after the addition, the longest that browser could still return as that identity. The members certify the removal without an observed disconnect, since its member never proved it was there. A member who took its seat and then lost its connection keeps the seat, as before.

## What we checked

All of this ran on one Mac, with local introduction services and headless Chromium.

- Unit tests of the membership rules: an arriving member cannot vote and is not counted, only the added identity can take its seat and only with a signature over the latest record, a seat nobody took is retired by the members alone and cannot be granted twice, and an involuntary disconnect still keeps a seat its member took.
- The transport check, [`tests/dynamicGroup.browser.mjs --seats`](https://github.com/p2party/p2party.com/blob/fea2e1588f6c495aba6376f572204cd158d25bd3/tests/dynamicGroup.browser.mjs), cuts a guest's link at three points: after the addition, after the guest's proof, and after the seat. In rooms of two and three the guest came back as the same identity, with one addition and one seat. A third person was admitted past a seat nobody took, and someone who left and came back with a new identity was a new member.
- The room page check, `e2e/peer-room-retry.mjs`, delays everything the guest's first link brings by 400 ms and cuts the link once the host's member list shows the addition, or the seat. In rooms of two and three the guest came in by itself, with one addition and one seat and no tap. From the cut to both member lists naming the guest took 4.4 and 3.6 seconds when the room had added it, and 18.5 and 18.8 seconds when the room had already seated it. We have not traced where those 18 seconds go. A third person was admitted past a seat whose guest had closed the tab, and someone who left and came back was listed as a new member.

## What it costs

Every join takes one more certified change and one more round trip to the coordinator. Rooms and links made before this change are retired: they show the older-format notice, and the site keeps no reader for them.

## What we did not establish

- Anything on a phone. The failure was found on an iPhone on 5G, where a join of this kind took 14.6 to 26.5 seconds. That test has to run against this change before it is deployed.
- One window remains in a room of two. If the link drops after the guest has learned it holds its seat, the guest is a member and comes back through the room's link as any member does. After 4 seconds without the host, though, the other member of a pair takes over as host, a rule this change does not touch. If that happens before the host is back, each browser keeps a room with itself as host. On an earlier build of this change, a sweep that cut the link after a given number of messages recovered at 9 of 12 cut points, and the three that did not were all of this kind. How long a member should wait for its own link to return before taking over is the next question.
- The 15-minute retirement is checked by the unit tests of the rules, not by a browser that waited 15 minutes.
- The SDK keeps its own copy of the room. It needs the same change before the site takes the room from it.

Would a phone on 5G now recover from a link that drops while the room is confirming it? The next phone run will say.
