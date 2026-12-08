---
title: "Watch a room call with your camera off"
slug: "watch-a-room-call"
description: "How a room separates an invitation to watch from permission to open a camera."
author: "p2party"
date: "2026-12-08"
series: "Field notes"
seriesOrder: 34
status: "published"
storyPeriod: "2026-12-08"
commitAnchors:
  - "0ae8c6b"
  - "32eead9"
tags:
  - "rooms"
  - "webrtc"
---

What happens when someone wants to show you something on camera and you want to keep yours off? When they turn on video, your room shows their name and a **Watch** button. If they also turn on their microphone, **Listen** appears beside it. You can choose either, and stop either independently.

The invitation travels over the authenticated room connection you already use for chat. Accepting tells that member which stream you want. The sender’s viewing count rises when your player confirms that it is playing. Your microphone and camera controls continue to show whether _you_ are sharing. [Room SDK](https://github.com/p2party/p2party-js/tree/rooms-v0.1.7/packages/rooms)

We tested a sender and a viewer in separate Chromium sessions at desktop and phone widths, then tested a Chromium sender with a WebKit viewer at phone width. We checked both the encrypted WebRTC media path and the encrypted room-data fallback. Before acceptance, the browsers exchanged zero media descriptions and candidates. After acceptance, the viewer decoded moving video and played audio with zero capture requests. Stopping video left voice and text working. These measurements used synthetic media on a local network. [Browser test](https://github.com/p2party/p2party.com/blob/master/e2e/one-room.mjs)
