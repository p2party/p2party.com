---
title: "One room, fewer words"
slug: "one-room-fewer-words"
description: "Create a room used to ask you to choose between two kinds of room in 167 words. Now it takes 39 and offers no choice. What each kind of room tells its server over a month, and the planned single room with an optional words-and-PIN door."
author: "p2party"
date: "2026-12-05"
series: "Field notes"
seriesOrder: 21
status: "published"
storyPeriod: "2026-12-04"
commitAnchors:
  - "e3cd6c7"
  - "9d48ced"
  - "bcfb015"
tags:
  - "interface"
  - "privacy"
  - "metadata"
  - "peer-hosted rooms"
  - "roadmap"
---

How much should someone read before they can send a message? Until late on 4 December, **Create a room** on p2party.com showed 167 words, two kinds of room and four buttons. One button made a named room: two words and a PIN, registered with our signaling server. Another made a peer-hosted group, whose members keep the member list themselves. A third opened privacy settings. The text included an address-lookup notice with a raw `stun:` URL. The choice was real, but we asked people to make it before they had any reason to care.

## Rules first

We audited every screen against a short list of rules:

- one Create entry;
- the most private option picked automatically;
- a choice only where the user gives something up by choosing;
- facts visible, not folded into accordions;
- two actions rather than three;
- brief disclosures.

The audit found the same facts repeated in many places. Peers seeing your IP address appeared in more than ten. Address lookup was controlled in five places. Four different names covered overlapping settings. Two lines were simply wrong. One setting said the signaling server was “used only to find peers”, although the same server relays encrypted messages when a direct link fails. The other said to “pick this at room creation”, but Create offered no such choice.

## What changed

The new interface went live at 23:55 EET on 4 December. We counted the words a reader sees on each screen, before and after. The runs used Chromium and WebKit at 390 × 700 and 1366 × 800, against local services only. The test script’s route guard recorded no request leaving the machine.

| Screen                          |                       Before |                       After |
| ------------------------------- | ---------------------------: | --------------------------: |
| Create a room                   |                          167 |                          39 |
| Join a room (home)              |                           69 |                          49 |
| Guest join, before tapping Join |                      145–148 |                          43 |
| Settings                        |                          168 |           51, plus Advanced |
| Host after creating             | 38–41 (244 with folded text) | 44–45 (77 with folded text) |

Create is now one button. It makes a peer-hosted room and shows the link straight away. Its disclosure is two lines:

> p2party’s server sees your IP when someone joins. Messages and files are end-to-end encrypted; members see each other’s IP.

A guest who opens the link sees **Join this room** and:

> Members see your IP and messages. p2party’s server sees your IP and whose room you join; a VPN may not hide it.

The host screen gained a few visible words because that one line now sits beside the link instead of inside “Room details”. Settings keeps three choices: **Connect only to my inviter**, **Use an address lookup** and **Connect only with known peers**. Signaling and STUN addresses, the cover schedule, cell padding, volunteer forwarding and introduction operators moved under **Advanced**, with one line each. On a cold visit the home page loads 19 scripts instead of 21. [The change](https://github.com/p2party/p2party.com/commit/9d48ced)

The named room still exists. The Join field accepts a link, or two words and a PIN. Words and a PIN still open a named room, creating it if needed. If a peer-hosted introduction fails or is too slow, the room dialog offers one trade-off: “Use words and a PIN instead (our server will see who joins)”. That is the only room-type choice left, and it appears at the moment the person would give something up.

> **Update, 5 December.** On an iPhone on 5G this room connected in 5 of 8 attempts, and a link to it showed the home page before the dialog. The room now opens on the room page that words-and-PIN rooms use, a failed join is tried once more and then offers **Try again**, and the offer reads “Use words and a PIN instead (opens a separate room; our server will see who joins)”. [A phone on 5G](/blog/a-phone-on-5g/)

Some screens are not done yet. The blind-chat page, the volunteer dialog and the wallet still carry long text. Peer-hosted rooms do not yet appear in **Your rooms**.

## Why there is no room-type choice: one month of evenings

Picture five friends who meet in a room every evening for a month. Each of them opens the room on each of the 30 evenings.

**In a named room**, the signaling server records which identity keys are in which room, and when each connects and disconnects. It sees their IP addresses. If a direct link fails, it relays encrypted messages and sees their size and timing. By default it keeps an offline identity for 90 days so the person can return. After a month the operator could hold an attendance register: 150 sessions, each tied to one of five long-lived keys, with arrival and departure times and addresses. [What is protected](/security/#what-is-protected)

**In a peer-hosted room**, the browsers keep the signed member list. Each person who arrives through the link contacts our introduction service. That service sees their IP address and the time, and it pairs them with the room they join. While the room is open, its coordinator keeps asking the service for newcomers, so the service also sees that the room is open and from which address. No one registers an identity or a membership. The service never learns the member list, who left or what was said. The keys that pair a guest with a host are derived from the link and the current time window, so they differ from one evening to the next.

The second register is much thinner, but it is not empty. Five visits every evening from the same home addresses can tie the evenings together through IP addresses and timing. A VPN may not hide that, as the guest-join text says. Our introduction service has no address column and writes no access log. It deletes sponsored bookings after seven minutes and keeps paid checkouts. Those are properties of our code and deployment, not of the protocol. An operator who wanted to log could log what it sees.

Given that comparison, the peer-hosted room is the better default. A person who wants words and a PIN can still have them, after one sentence telling them what that costs.

## The direction: one room with an optional door

This part is **planned, not shipped**.

The goal is a single kind of room, kept by its members. Its members keep the certified member list, introduce newcomers, recover each other, and seal every message separately for each recipient. A room would have several doors. The private doors are an invitation link, an introduction by a contact and, later, a door run by a member. The optional door is **words and a PIN**, guided by a signaling server for people who prefer to type two words. One switch at Create, **off by default**, would open it, with this disclosure: “Let people join with words and a PIN: our server will see you and anyone who joins that way.”

One member who opts in, the door holder, would keep one connection to the signaling server. An arrival would authenticate with the PIN through the same password-authenticated key exchange named rooms use today, so a mistyped or guessed PIN fails there. The server and the door holder would both limit guessing. The door holder would pass the admission request to the coordinator inside the room. Once admitted, the arrival would close its signaling connection. If the door holder leaves, another opted-in member can take over the door. If none does, the door closes and the room carries on.

| Who or what                              | What the signaling server would learn              |
| ---------------------------------------- | -------------------------------------------------- |
| A room without a PIN door                | introductions only                                 |
| The member holding the PIN door          | IP address and when they are online                |
| Each person entering by words and PIN    | IP address, time and which door holder they joined |
| Members who entered privately            | nothing from the door, under the two rules below   |
| The member list, departures and activity | never                                              |

A member who arrived by link still passed through an introduction. Separate planned work aims to let members introduce newcomers themselves.

Two rules would keep the doors apart. First, a member who did not enter through an operator never uses that operator’s relay or address lookup. If a direct link fails, another member forwards sealed envelopes instead. Second, **Connect only to my inviter** stays available. Even a member who entered by PIN could not learn the IP address of a member who chose it.

Not built yet: the written wire specification, the room as an SDK module, the door itself, the retirement of today’s two room types (with no compatibility path), and tests in which an operator checks what it can see. Each would need verification on physical devices across independent networks before we claim the table above.

## How others place the member list

Signal’s private groups keep the group on Signal’s server, but the server stores the membership list encrypted. Members prove they belong with anonymous credentials. [M. Chase, T. Perrin and G. Zaverucha, _The Signal Private Group System and Anonymous Credentials Supporting Efficient Verifiable Encryption_, ACM CCS 2020, IACR ePrint 2019/1416](https://eprint.iacr.org/2019/1416)

SimpleX groups exist only on members’ devices, as pairwise connections with no global group identifier. The inviting member introduces a newcomer and relays traffic while connections form. That resembles our coordinator’s role. [E. Poberezkin, _SimpleX Chat Protocol_, revision 2 (2024)](https://github.com/simplex-chat/simplex-chat/blob/stable/docs/protocol/simplex-chat.md)

Cwtch runs groups through untrusted servers. Without a member’s help, the server should never learn who is in a group or which messages belong to it. New members download every message and try to decrypt each one. [Open Privacy, _Cwtch Secure Development Handbook_, “Cwtch Server”](https://docs.openprivacy.ca/cwtch-security-handbook/server.html)

Briar has no central server. Devices sync over Bluetooth, Wi-Fi or Tor, and each forum subscriber keeps a copy. [Briar, _How it works_](https://briarproject.org/how-it-works/) Keet, developed by Holepunch on its Pear runtime, says that messages, calls and files are exchanged directly between participants. [Keet](https://keet.io/)

These systems make different trade-offs, and we have not measured them against each other. The comparison here concerns one question: who holds the member list, and what a server must see for someone to join. Ours runs in a browser tab and treats the server as an optional door, not a register. Whether that holds up for a group meeting every evening from the same homes is something only a measurement can settle.
