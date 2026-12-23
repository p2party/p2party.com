---
title: "Can I send a text when everyone else is offline?"
slug: "when-everyone-else-is-offline"
description: "Follow a text through two closed tabs, learn what Stored for pickup means and choose which alerts can reach your phone."
author: "p2party"
date: "2026-12-23"
series: "Field notes"
seriesOrder: 35
status: "published"
storyPeriod: "2026-12-23"
commitAnchors: []
tags:
  - "rooms"
  - "privacy"
---

Yes, if you and the other member have already connected in a hosted room and exchanged pickup keys. You can even close your own tab after the stores accept the text. The part worth planning ahead for is how the other person gets back in.

## Two people, two closed tabs

At 9 in the morning, Jo chooses **Remember rooms on this device** on her own phone. She opens Sam’s [room invitation](/blog/a-smaller-room-qr/) and they chat. Both have **Deliver texts to offline members** on, the default for rooms using the two standard introduction stores. Their browsers exchange keys while they’re connected.

At 10, Jo closes her tab. Sam is the only person online. He sends “Meet at the south entrance” and waits for **Stored for pickup** before he closes his laptop.

At noon, Jo opens [Rooms](/r/) in the same browser and chooses **Resume room**. Her phone can recover the text while Sam’s laptop is still closed. We checked this sequence with two browsers and local services, including a return with no other member connected. [Browser test](https://github.com/p2party/p2party.com/blob/master/e2e/one-room.mjs)

| What Sam sees     | What happened                                                                             |
| ----------------- | ----------------------------------------------------------------------------------------- |
| Queued            | Sam’s browser is still trying to deliver the text. Keep the room open.                    |
| Stored for pickup | Both validator hosts accepted the outstanding encrypted copies. Jo may still be offline.  |
| Delivered         | Sam has the required delivery receipts. This says nothing about whether Jo read the text. |

Jo’s browser reads the same public batches as other browsers. It checks which copies it can open and verifies the signed text before showing it. There’s no request for “Jo’s messages” and no receipt to the store when she finds one. She can read a text before Sam learns it arrived.

## What survives a disconnect?

Losing signal, locking a phone or closing a tab can pause a member’s place in the room. Losing a connection alone never cancels that membership. Choosing **Leave room** and having the room confirm it retires that place. A new invitation won’t restore the old keys. Someone who never joined has no pickup keys either.

The stores keep each copy for up to 24 hours from posting. There’s a separate clock on Jo’s phone. Remembering rooms is off by default. When enabled, it saves an encrypted, single-use return key for up to 24 hours after a normal close. Anyone using that browser profile can resume the room. On a shared device, keep the tab open instead. A forced shutdown or cleared browser data can prevent recovery.

## What the operator can tell

Each away member gets a separately encrypted copy. Both hosts hold the same copy and share an operator. The record carries no public sender, recipient or room label. Stored texts have **no padding and no cover traffic**. An operator can see IP addresses, exact record lengths and timing, match the two copies and infer who might be talking. Anyone can save public ciphertext past its expiry.

Each copy has a fresh encryption key derived from a secret the two members exchanged. If someone later obtains that secret, they may be able to read older copies they recorded in that direction. Live texts keep their single-use keys and padding. [How pickup works](/protocol/#offline-texts-and-alerts)

Choose **Volunteer to relay encrypted texts** to let your browser keep up to 8 MiB per room and forward copies to returning members over a room connection. Volunteering is optional. Files and calls still need a live connection.

## Which alerts can reach Jo?

**This browser while open** keeps an unread count and can show a system notification with permission. It works on reconnect and needs no push subscription.

**Web Push when closed** lets a peer request a generic alert through the first validator. The relay can connect the request’s IP and time to a browser subscription. The alert carries no room name, sender or text. Sam can control **Send Web Push alerts for other members** separately. If Jo’s phone has no network connection, even a push alert has to wait until it reconnects.
