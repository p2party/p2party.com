---
title: "What the files tell the website"
slug: "what-the-files-tell-the-website"
description: "Opening a room link asks p2party.com for files. The room's secret stays after the hash, but the files themselves can say what kind of room you opened. We made them the same until Join, measured what happens after it, and changed the privacy policy to say only that."
author: "p2party"
date: "2026-12-05"
series: "Field notes"
seriesOrder: 25
status: "published"
storyPeriod: "2026-12-05"
commitAnchors:
  - "bde1251"
  - "80c21e6"
tags:
  - "privacy"
  - "rooms"
  - "measurement"
---

When you open a room link, what does p2party.com learn from the files your browser asks for?

Not the room. A room link carries its secret after the `#`, in the part of an address called the fragment. A browser removes the fragment before it asks a server for anything. [RFC 3986, _Uniform Resource Identifier: Generic Syntax_, §3.5](https://www.rfc-editor.org/rfc/rfc3986#section-3.5) The website only sees which page and which files were requested. Those can still say something.

## The same files until Join

p2party has two kinds of room. A room made with **Create a room** is kept by its members, and its link opens the room page, `/r/`. A words-and-PIN room is found through our signaling server. Its invitation opens `/rooms/`, and a saved one reopens on `/r/` under an address that names it only in your browser.

Until this change, opening a room link fetched the code of a room kept by its members, and other visits to the room page did not. Now every visit to `/r/` and `/rooms/` fetches that code once the page is idle: 8 more scripts on `/r/`, 296,422 bytes or 85,673 with Brotli, and 10 more on `/rooms/`, 94,026 bytes with Brotli. Until you tap **Join**, opening a room link asks for the same files as `/r/` with nothing after it, or a saved words-and-PIN room's address. A browser check, `e2e/peer-room-retry.mjs`, compares the three in Chromium (35 files) and in WebKit (36). [The change](https://github.com/p2party/p2party.com/commit/bde1251)

## After Join

The first version of the privacy sentence went further. It said the files never tell the website which kind of room a visit is for. An automated review asked us to show it, so we measured it.

The visitor reached the local site through a proxy that wrote down every request the server received, scripts, workers and WebAssembly included. In Chromium and in WebKit, a guest opened each kind of room, joined, and exchanged one text each way with the host.

| Fetched only by      | Files                                                                                             | With Brotli             |
| -------------------- | ------------------------------------------------------------------------------------------------- | ----------------------- |
| A room link          | the `/r/` page, then after Join 6 scripts and an older copy of the crypto module, from SDK 0.20.0 | 855 KB after Join       |
| A words-and-PIN room | the `/rooms/` page and its 2 scripts, then the worker that derives the room from its name and PIN | 15 KB, besides the page |

Both browsers gave the same lists. So after Join, the website can tell which kind of room someone joined, though not which room. The servers differ too: a words-and-PIN room connects to our signaling server, and a room link to the introduction stores, and each knows the kind of room it serves.

We could fetch everything both kinds need on every visit. That would cost about 870 KB more with Brotli, and a words-and-PIN invitation would still open a different page. We kept the 86 KB and narrowed the sentence instead. The privacy policy now says what we measured: the same files until Join, and after it, the kind of room but not the room. [The wording](https://github.com/p2party/p2party.com/commit/80c21e6) · [Privacy policy, section 3.10](/privacy/)

## Two things we did not expect

A room link, after Join, fetches a script named `wallet` of 1.9 MB, 642 KB with Brotli, and a second crypto module, from SDK 0.20.0, beside the current one. A chat needs no wallet. The bundler may name a shared file after one of the modules in it, so the file may hold code the room needs. We have not looked inside it yet.

A words-and-PIN room requested the same crypto module 10 times within about 1.5 seconds of opening its invitation. The local server answers with `Cache-Control: no-cache`, so every request reached it.

## What we did not establish

- The website itself. The measurement used the local preview server. The site is delivered through Cloudflare, whose caching decides how many of these requests reach it, and we have not measured that.
- Timing. The proxy recorded when each file was requested, and the two kinds differ in that too. The policy says nothing about timing, and we did not try to hide it.
- A phone. Both browsers ran headless on a Mac.

What is in the 1.9 MB a room link fetches after Join? That is the next file to open.
