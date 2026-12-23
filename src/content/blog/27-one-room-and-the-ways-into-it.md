---
title: "One room, and the ways into it"
slug: "one-room-and-the-ways-into-it"
description: "There is now one kind of room, and its members keep it. A link brings people in through two introduction stores, and through a backup way at the same operator’s signaling server when the stores are slow. Words and a PIN are a third way, off by default. Who learns what on each, and what we measured."
author: "p2party"
date: "2026-12-06"
series: "Field notes"
seriesOrder: 27
status: "published"
storyPeriod: "2026-12-06"
commitAnchors:
  - "31c5c2c"
  - "5fe77e7"
  - "aefa5ba"
  - "6376210"
tags:
  - "rooms"
  - "privacy"
  - "signaling"
  - "measurement"
---

> For the latest invitation format, see [how the room QR got smaller](/blog/a-smaller-room-qr/).

If a room’s members keep it, how does a stranger get in, and who learns about it?

Until this change p2party had two kinds of room. A room made with **Create a room** was kept by its members, and its link brought people in through two introduction stores. A words-and-PIN room was kept by our signaling server, which held its member list. On an iPhone on mobile data the first kind connected in 5 of 8 attempts and took 14.6 to 26.5 seconds; the second connected 4 times in 4, in about two seconds or less. [A phone on 5G](/blog/a-phone-on-5g/) The private room was the slow one, and the fast one told our server who was in every room.

Now there is one room. **Create a room** always makes the room its members keep, on its own page, and there are three ways in. Every way ends at the same certified member list, and no server holds that list. Rooms our server kept are retired: their links and saved rooms show a notice and make no request. The room itself now comes from the SDK’s `p2party/room` module, and the website keeps only the views. [The site takes the room from the SDK](https://github.com/p2party/p2party.com/commit/31c5c2c) · [The rooms our server kept, retired](https://github.com/p2party/p2party.com/commit/5fe77e7) · [The three ways in](https://github.com/p2party/p2party.com/commit/aefa5ba)

## The first way: a link, through the stores

A room’s link carries a 256-bit secret after the `#`, which the website never receives. Opening it and tapping **Join** starts the private introduction. Both browsers write encrypted, padded introductions to two stores and read the same batches as everyone else, and the secret lets them recognise each other’s. [Blind rendezvous](/protocol/#blind-rendezvous)

The stores’ operator sees the newcomer’s IP address, the address of the coordinator (the member managing invitations), the time, and, because it books both seats of the introduction, that the two were paired. It never sees the secret, the member list or a message.

## The second way: the same link, a backup way in

While a link is live, the room’s coordinator also waits for newcomers at the signaling server of the operator that runs the link’s stores. In the SDK this is the link’s door. If the introduction has not connected within about 6 seconds, or fails sooner, the newcomer’s browser knocks there as well, as the same identity. Whichever way admits it first wins and the other stops, so the room adds the newcomer once. A newcomer whose introduction takes longer than that has knocked by the time it is admitted, whichever way admits it, so the signaling server sees that newcomer too. A failed attempt is tried again by itself, from 1 second doubling to 15, for up to a minute, and then the page offers **Try again**. [Design](https://github.com/p2party/p2party-js/blob/v0.24.0/docs/one-room.md#the-door-of-an-invitation-link)

The backup way’s keys come from the link’s secret through HKDF-SHA-512 with their own labels, and share no value with what the introduction derives from the same secret. The server receives a locator, a SHA-512 hash it cannot reverse, and relays a session encrypted between the two browsers, of which it sees the sizes and timing. Each of these connections signs in to the server with a key made for that connection, not with the member’s identity. The newcomer answers only the coordinator the link names, or a successor the room proves from the link’s own record, and it checks the room’s certified history from the anchor in the link. Someone else who holds the link can wait at the same place, but can only get in the way: the newcomer would not answer them, and the page says so.

What the server learns: the coordinator’s IP address and when it is online, for as long as the link is live, and each newcomer’s address and time of arrival. The values cannot link this way to the introduction, but one operator runs both, so addresses and timing can.

## The third way: words and a PIN

Create has one switch, off by default: **Let people join with words and a PIN**, with the line "Our server will see you and anyone who joins that way." When it is on, the room shows a two-word name and a four-word PIN beside its link, always freshly generated. Someone types them under **Join a room**, and the form opens the same room page. Only the person managing invitations can turn it on, because they then keep the words available at our server. Every member sees the switch, and anyone in the room can turn it off. Words and a PIN always use our signaling server, also when the inviter chose other introduction operators for the link, and the switch then says so.

The words never leave the browser. Argon2id, with 64 MiB and two passes, and HKDF-SHA-512 turn them into a locator and a PIN key. The person who turned the switch on keeps the words available at the signaling server while they are online, and if they leave the room, words and a PIN turn off. The newcomer and that member prove they know the PIN with CPace inside an X25519 and ML-KEM-1024 handshake, which the server relays. A wrong PIN finds nothing, because the locator depends on it. [The words-and-PIN door](https://github.com/p2party/p2party-js/blob/v0.24.0/docs/room-api.md#the-words-and-pin-door)

What the server learns: the holder’s IP address and when it is online, each newcomer’s address and time, the locator, whether the PIN was right, and the sizes and timing of the session. It never receives the words or the PIN. But the locator lets anyone who sees it test guesses of the words without asking anyone. Generated words carry 66 bits, 22 in the name and 44 in the PIN. An operator that already knows the name needs about 8.8 × 10¹² guesses on average, each an Argon2id run over 64 MiB. That is why the words are always generated, and why they stop working when a member who knew them leaves for good: the person managing invitations then makes new ones, or words and a PIN turn off. [What the locator gives away](https://github.com/p2party/p2party-js/blob/v0.24.0/docs/one-room.md#what-the-locator-gives-away)

Guesses typed at the server are slower still. It lets one address knock 10 times a minute and, after 3 failures in 10 minutes, makes it wait before each knock, from 500 ms doubling up to 5 minutes. The member keeping the words available turns knocks away after 30 failures in five minutes, until those five minutes end. [Limits](https://github.com/p2party/p2party-js/blob/v0.24.0/docs/one-room.md#33-online-guess-limits)

## When nothing connects directly

Someone who came in through our server, by the backup way or by words, may sit on a network that lets no direct connection through. Their link to the coordinator can then run through that operator’s relay, whose TURN server sees both ends’ addresses and when and how much they send, never what. The page says so. The room keeps the relay only while the link runs through it. If the operator gives no relay, the attempt stays direct. [The relay of a door’s operator](https://github.com/p2party/p2party-js/blob/v0.24.0/docs/one-room.md#the-relay-of-a-doors-operator-0240-room4)

Every other link must be direct: if the browser sees a relay at either end, or an address that an operator publishes as its relay’s, the room closes it. The room links again, or that member’s messages go through the coordinator, still sealed end to end. So members are not always linked directly to each other. A member who has not contacted that operator for the room never asks it for a relay or an address lookup. One gap remains. Members it links to directly still learn its address, and a malicious one could run its own end of the link through a relay to show that address to the relay’s operator. The browser cannot see that. A later safeguard is planned on the relay server itself, limiting what each grant can reach. [The limit](https://github.com/p2party/p2party-js/blob/v0.24.0/docs/one-room.md#r1-for-every-member-and-every-link)

A relay grant is not renewed yet. When it expires after 15 minutes the link ends, and the room reconnects, trying a direct path first.

## Who sees what, way by way

| What is learned about a newcomer | Link, through the stores                                                                                   | Link, the backup way                                                  | Words and a PIN                                                            |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| The stores’ operator             | IP address, time, the coordinator it met                                                                   | the same, if the introduction tried first reached the stores          | nothing                                                                    |
| The signaling server             | nothing                                                                                                    | IP address, time, the locator, session sizes and timing               | IP address, time, the locator, whether the PIN was right, sizes and timing |
| The relay                        | nothing: no relay is offered                                                                               | both ends’ addresses, timing and volume, only if no direct path works | both ends’ addresses, timing and volume, only if no direct path works      |
| Members                          | the coordinator and any member linked directly see the IP address; every member reads what is sent to them | the same                                                              | the same                                                                   |

None of them sees a message or a file. Each is sealed for one recipient at a time, which the next field note explains. [One reader per ciphertext](/blog/one-reader-per-ciphertext/)

## What we measured

On local services, in Chromium at 390 by 700 pixels, from the **Join** tap, or from the reload, until the message box could be used:

- by link, through the stores: 1,263 to 6,476 ms;
- by link, with the stores blocked, through the backup way: 2,404 ms;
- by words and a PIN: 1,148 ms;
- a reload, back to the same seat: 1,299 to 1,649 ms;
- a newcomer whose connection was cut at the moment the room added it was back in its seat 2,176 ms after the cut, and one cut at the moment it took its seat, 13,131 ms after. Before a fix in the site, both stayed out. [Keep an entry’s retries in the room page](https://github.com/p2party/p2party.com/commit/6376210)

The SDK’s own measurements, in Chromium 159 on an Apple M2 Max through p2party-server on loopback, on 5 December:

- **The backup way.** With the stores unreachable, the introduction gave up at 1,513 ms and the newcomer was certified at 1,618 ms; the backup way takes about 100 ms once it is tried. With stores that never answer, it is tried at 6 s and the newcomer was certified at 6,100 ms. [`tests/browser/roomLinkDoor.browser.mjs`](https://github.com/p2party/p2party-js/blob/v0.24.0/tests/browser/roomLinkDoor.browser.mjs)
- **Words and a PIN.** 415 ms from Join to certified, of which 318 ms was the Argon2id derivation; with the page at a quarter of the processor, 1,615 ms, of which 1,378 ms. [`tests/browser/roomAdmission.browser.mjs`](https://github.com/p2party/p2party-js/blob/v0.24.0/tests/browser/roomAdmission.browser.mjs)
- **The relay.** A newcomer whose page gathered relay candidates only: its direct attempt failed after about 20 s, and it was certified over the relay at 23.0 s. A text and a 64 KiB file passed both ways. [`tests/browser/roomRelay.browser.mjs`](https://github.com/p2party/p2party-js/blob/v0.24.0/tests/browser/roomRelay.browser.mjs)

## What went away

The rooms our server kept had a fixed sending schedule on direct paths, an option that sent cells on a steady rhythm whether or not anyone wrote. The one room seals its content into cells of one size but has no schedule yet. A member can no longer type a name of their own for a room: a typed name never creates a room, and words are generated only when the switch is turned on.

## What we did not establish

- Anything on a phone. All of the above ran on one Mac. The SDK records that on the owner’s iPhone the private introduction took 11 to 14 seconds when it worked, so on that network every join that slow would knock at the backup way after 6 seconds. The cutover needs a phone on mobile data before it ships.
- Stores that are slow rather than unreachable, and both ways finishing at the same moment in real browsers. The second is covered by the SDK’s unit tests, not by a browser run.
- Our hosted servers. Every number here comes from local services.
- Whether a first-time newcomer by words reached the real room. Someone who knows the current words can take the room’s place at the server, and a first-time newcomer by words cannot tell their room from the real one. A newcomer by link can, because the link names the room’s anchor.

Would the backup way carry most joins on 5G? The next phone run will say.
