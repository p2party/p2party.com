---
title: "A room call from cellular to Wi-Fi"
slug: "a-room-call-from-cellular-to-wifi"
description: "An iPhone and a desktop exchanged sound, video and chat on the live site. Here is what survived a network switch, how long a guest reload took, and what a browser contributed to a separate file transfer."
author: "p2party"
date: "2026-12-08"
series: "Field notes"
seriesOrder: 33
status: "published"
storyPeriod: "2026-12-08"
commitAnchors:
  - "7b278ae"
  - "18e2865"
tags:
  - "rooms"
  - "webrtc"
  - "transfers"
---

An iPhone 15 Pro was in a room with a desktop browser on p2party.com. The person holding the phone turned on the microphone and camera. Safari started playing the desktop’s moving picture and sound without a separate tap on a video tile. The desktop received audio and decoded video from the phone. Then the phone moved from cellular to Wi-Fi. The person on the phone saw the picture and heard the sound resume without touching either call control. We did this switch once and did not time it.

## What the two people see

Joining opens the room for chat. The microphone and camera start off. Tapping either control enables that kind of media and allows call negotiation. Turning on the camera adds a self-view alongside the other open cameras. The microphone indicator responds to the sound it picks up. The audience counts reflect playback reported by peers. They can tell you that another browser is playing your audio, even if the person has turned down their device volume.

You can silence one participant or turn off incoming media for the whole room on your device. Other people keep their own playback settings. Chat stays available during the call. [Room client](https://github.com/p2party/p2party.com/tree/7b278ae/src/components/room)

## Timing a guest’s return

We also reloaded the iPhone guest’s tab. We started the clock at reload and stopped it when a chat message arrived. That took **3.09 seconds**. A message had travelled in both directions by **3.20 seconds**. In a separate test, bringing Safari back from the background took **0.32 seconds** to first delivery. Those are single observations of different actions.

A returning guest can try the signaling server early. That server can associate the guest’s IP address with the room. The join screen names the server and lets the guest turn off fast reconnection to try the blind introduction first. On desktop, first delivery took 2.50 seconds with the setting enabled and 6.07 seconds with it disabled in our live comparison.

## When the host reloads

A two-person room has a different problem when its host reloads. The other member holds the host’s signed permission to take over. When the old host comes back, it must verify the successor and the invitation before it can exchange messages again. An earlier local test took 27.5 seconds. We found two delays. The standby waited for network recovery even after the host closed its connection. Then the returning host could lose track of the invitation ticket it needed to verify the new host.

We fixed both in the rooms SDK. With public signaling servers and a Chromium guest, we reloaded the host’s tab and timed the first chat message it received. Two Chromium runs took 2.24 seconds each. Desktop WebKit took 2.48 seconds and Firefox took 3.43 seconds. All four hosts replied. These trials ran on one computer. [SDK measurements](https://github.com/p2party/p2party-js/blob/43010a6/docs/benchmarks.md)

## A browser can also carry a piece of a file

In a separate transfer experiment, the sender closed their browser after two storage operators signed receipts for their shares. A browser helper supplied 16 MiB during pickup of a 41,940,481-byte file. We checked the exported file against an independent SHA-512 digest. The pickup link carries the decryption key, so anyone it reaches can read the file. A volunteer uses a different link to help serve encrypted pieces. The SDK and demo are available for experiments. A public transfer service is still on the roadmap. [Transfer demo and instructions](https://github.com/p2party/p2party-js/tree/transfers-v0.1.0/packages/transfers)

## Calling on a constrained connection

In a separate desktop test, we limited a link to 512 kbit/s with 2% packet loss. With adaptive call quality enabled, 95% of the measured camera frames appeared within 147 ms of capture. At 115 kbit/s and 5% loss that rose to 669 ms, and the audio decoder concealed 12% of the samples. The camera can reduce resolution and frame rate or pause to leave bandwidth for speech. The microphones and cameras still start off. [Measurements and method](https://github.com/p2party/p2party-js/blob/2a35ceb/docs/benchmarks.md)
