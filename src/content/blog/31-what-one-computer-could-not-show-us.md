---
title: "What one computer could not show us"
slug: "what-one-computer-could-not-show-us"
description: "The one room went live on 6 December. Every automated test passed, including on the live site. A phone on 5G then joined by link every time and by words and a PIN never: those browsers asked no address lookup. Why two browsers on one computer could not see it, and the fix that waited for consent."
author: "p2party"
date: "2026-12-06"
series: "Field notes"
seriesOrder: 31
status: "published"
storyPeriod: "2026-12-06"
commitAnchors:
  - "bdc7138"
  - "b77a36f"
  - "c43c91c"
  - "0762b25"
tags:
  - "rooms"
  - "measurement"
  - "privacy"
  - "testing"
---

Why would a test pass on every computer and fail on every phone?

On 6 December, between 12:23 and 12:33 EET, we moved p2party.com to the [one room](/blog/one-room-and-the-ways-into-it/): signaling server 0.13.0, the introduction stores on the same release, and SDK 0.24.0. Staging was skipped, by choice. The test that decides whether a room change counts as shipped runs on a real phone on mobile data, so it ran on the live site straight after.

## Two browsers on one computer

First, a scripted test on the live site. Two headless browsers on one Mac created a room and joined it three ways. They sent text and a file each way.

| Way in                                         | Join to the message box |
| ---------------------------------------------- | ----------------------- |
| Link, through the introduction stores          | 5.1 s                   |
| Link, with the stores blocked (the backup way) | 2.8 s                   |
| Words and a PIN                                | 2.1 s                   |

Everything passed.

## A phone on 5G

Then an iPhone 15 Pro with Wi-Fi off, on its carrier's 5G, against a computer on home Wi-Fi. Safari was driven over USB, as in [A phone on 5G](/blog/a-phone-on-5g/).

| Case                                             | Runs      | Result                            |
| ------------------------------------------------ | --------- | --------------------------------- |
| Link made on the computer, opened on the phone   | 3         | 3 joined, in 5.4 to 7.0 s         |
| Texts and files, both ways                       | every run | each in under 0.75 s              |
| Reload on the phone                              | 2         | back in the room in 0.8 and 1.3 s |
| Room made on the phone, joined from the computer | 1         | joined in 7.9 s                   |
| **Words and a PIN, typed on the phone**          | 4         | **0 joined**                      |

On 5 December the same phone had joined a link room 5 times in 8, in 14.6 to 26.5 seconds. Links now worked every time, in a third of that. Words and a PIN never did.

## No address lookup

The phone's connection report said what happened. Each try gathered one local address and nothing else: no address seen from outside, and no relay.

A browser behind a router knows only its local address. To tell another browser where to reach it, it asks a STUN server, an address lookup, which answers with the public address the request came from. Without that, a phone behind its carrier's shared address and a computer behind a home router have nothing the other can reach. Two browsers on one computer reach each other's local addresses, so the scripted test never needed a lookup. That is why it could not fail.

Every connection the words path opened named no lookup server at all. The reason is a rule we keep on purpose: a browser does not ask its address of a server run by the operator that introduced it to a room, because that operator would then see who it introduced and from where. Our STUN server is run by the same operator as our introduction stores, so it is never chosen up front. The link path asks it once its introduction has succeeded, with the visitor's agreement. Nothing did the same for the words path.

To check the cause, we added `stun.p2party.com` to every connection on both ends, by script, and tried again. The phone joined 2 times in 2, in about 3 seconds.

## The fix, and the consent it waited for

SDK 0.24.1 lets a room's connections use the address lookup of the operator whose door the browser reached for that room. A guest reaches it by knocking, and the member who keeps the door by keeping it.

The first version of the fix added that operator's lookup whenever the lookup was on. A security review stopped it, for two reasons.

- **Consent.** On p2party.com, pressing **Join** records agreement to one named lookup server, not to any. Someone who had chosen their own introduction operator could have been sent to a lookup they never agreed to.
- **What a lookup sees.** Our first explanation was that the operator already saw the browser's address over its WebSocket, so its STUN server learned nothing new. That was wrong. Behind an HTTP proxy, or a VPN that carries only some traffic, the address STUN sees can differ from the one the WebSocket came from.

In the version we shipped, the website decides: it allows the lookup only when it is the one the person agreed to, the same operator name and the same address, with that agreement still in force. The words form now also says what a link's Join screen already said: "a VPN may not hide it".

## Again on the phone

With 0.24.1 live, the same phone on 5G:

| Case                                                    | Runs | Result                     |
| ------------------------------------------------------- | ---- | -------------------------- |
| Words and a PIN                                         | 3    | 2 joined, in 3.5 and 2.9 s |
| Link with both introduction stores blocked on the phone | 2    | 2 joined, in 3.9 and 4.5 s |

In every join the phone's room connection named `stun.p2party.com`. The third words run never left the form. Its press on **Join room** reloaded the page: it came before the page's script had taken over the pre-rendered form, so the browser submitted it the old way and dropped the words. The scripted test had hit the same thing twice in six runs. **Join room** now stays disabled until the page is ready.

## What changes in our tests

Our tests now record which servers each connection names. They fail when a room connection made through a door names no lookup, on both ends. On the stack they run against, the operator that runs the lookup also had to sign the same name as ours. Until then, the stack had never tested a lookup after an introduction at all.

Our headless WebKit test does not join a room by any way in, before this change as well as after. Safari on the phone does. That is next.

How many more of a room's paths behave differently once two browsers are on different networks? A test on one computer cannot say. Each room change now ends on a phone on mobile data. More phones and networks are on the [roadmap](/roadmap/).
