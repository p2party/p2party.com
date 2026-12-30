<p align="center"><img src="public/logo-cat-small.svg" width="72" alt=""></p>
<h1 align="center">p2party.com</h1>
<p align="center">Peer-to-peer rooms for chat, calls and files, in the browser.</p>
<p align="center"><a href="https://p2party.com/">Open a room</a> · <a href="https://p2party.com/developers/">Developer guide</a> · <a href="https://p2party.com/protocol/">Protocol</a> · <a href="https://p2party.com/roadmap/">Roadmap</a></p>

Create a room, share its private link, and send a message or file from one browser to another. Members keep the roster and encrypt each message for its intended recipients. This repository contains the React, Vite and TypeScript application, its prerendered pages, the testnet wallet UI and the Capacitor shells for iOS and Android. The JavaScript packages can also be installed in an independent application. [SDK and examples](https://github.com/p2party/p2party-js) · [Operator server](https://github.com/p2party/p2party-server)

## Run locally

CI uses Node 26.13.1, npm 12.2.3 and Bun 1.4.5. From a fresh checkout:

```sh
npm ci
npm run provenance:check
npm run dev -- --host 127.0.0.1
```

Open `http://localhost:3000`. The app uses the public service directory by default. For room links that return to your local instance, set `VITE_INVITE_ORIGIN=http://localhost:3000` when you start Vite. For isolated end-to-end testing, the browser harness starts local services and builds the site against them. [Browser test setup](docs/browser-testing.md) · [Client configuration](CLIENT.md#run-locally)

## Offline room delivery in this build

This checkout pins Rooms 0.1.9 and applies local changes for offline text delivery, file acknowledgments and loading saved attachments by page. A normal `npm ci` runs `scripts/applyRoomsPatch.mjs` with Git to apply `vendor/rooms-0.1.9-offline.patch`. Use a clean install after the patch changes. If install scripts were disabled, run `npm run postinstall` before building. Release provenance covers the upstream archive. [Review the patch separately](docs/deployment.md#rooms-patch) and remove it and the postinstall step when upgrading to a published Rooms release that includes these changes.

The two build-time hosted origins must serve the public text feed. The first can also relay Web Push. The gateway creates the database tables on startup. See [operator setup](https://github.com/p2party/p2party-server/blob/master/deploy/rendezvous/README.md#offline-room-text) for retention, limits and optional VAPID configuration. No push credentials belong in the site build. Room delivery still works without push.

Standard hosted rooms enable offline text delivery by default. After members exchange keys, a sender can leave a separate encrypted copy for each unreachable member on both servers. **Stored for pickup** means both servers accepted the outstanding copies. **Delivered** requires separate live receipts from the recipients.

After verifying and successfully processing a text, the recipient requests deletion from both validators. The sender also requests deletion on receiving a live receipt. Each reachable validator removes the encrypted body immediately on accepting the proof. A small marker prevents replay until the original expiry, 24 hours after acceptance. An unavailable validator can receive a retry or let its copy expire. Volunteer browsers remove matching copies at the next public sync or expiry.

The public feed and deletion proofs contain no names, participant identities or room identifier. The shared operator can link the requesting IP address to the deleted copy. It can compare IPs, timing and unpadded record lengths to infer who talks to whom. Optional Web Push can associate a requesting IP with a receiving subscription.

To pick up missed texts, reconnect in the same tab. To return after closing the tab, enable **Remember rooms on this device** before entering and select **Resume room** within 24 hours. Anyone using the same browser profile can resume. In a supported room, choose **Leave room** and then **Save and close** to save explicitly. **Leave and clear** deletes the local return key and history. **Forget** removes a saved room without reopening it. Joining as a new member cannot retrieve the old member’s texts. [Client settings and recovery](CLIENT.md)

New compact invitations use the updated web or native client. The site expands them locally before SDK validation and accepts existing links. Manual exchange and the standalone file require no text service. Browser settings and limitations are described in [the protocol guide](src/content/protocol.md#offline-texts-and-alerts).

## Follow a room connection

1. **Create and invite.** The founder opens a room and shares a private link or QR code. New rooms also provide a two-word name and four-word PIN by default. Members can turn that entry method off. The join screen explains which parties learn the guest's address.
2. **Find a peer.** A link uses introduction stores and can fall back to a signaling door. Typed words use their signaling door. The browsers negotiate a WebRTC data channel. Where the connection policy permits it, STUN discovers an address and TURN can carry traffic for a link.
3. **Send and verify.** Members certify the roster and seal messages for each recipient. The coordinator can forward encrypted traffic between members without a direct link. A file receiver verifies chunks against the author's signed root.
4. **Reconnect.** After a connection drops, reachable members can keep exchanging messages. The room tries surviving peer paths first. An eligible link can ask TURN to carry fresh connection information and, if needed, encrypted content. A queued text shows as delivered once its recipients confirm receipt. If the host refreshes, even twice during recovery, the tab can reclaim its seat. Guests with no direct link to each other can reconnect to the returning host. [Room SDK](https://github.com/p2party/p2party-js/tree/master/packages/rooms) · [Browser and operator visibility](https://p2party.com/protocol/)

Observers can see the sizes and timing of unpadded live audio and video packets and offline text records. Live text and file cells remain padded.

The host can copy the address bar or choose **Copy link** and send the URL. The recipient opens it and selects **Join**. The URL fragment carries the secret the browsers need to find the room.

Microphone and camera controls start off. When a peer shares media, choose **Watch** or **Listen** to receive it with your own camera and microphone off. The room shows your camera preview, microphone activity and how many peers report playback. Expand the gallery to full screen or minimize it to chat while the call continues. You can turn off incoming sound or video for one peer or the whole room on your device. With fast reconnection enabled, a returning member can contact the named signaling server earlier on reload, revealing the association between their IP address and the room. When the host closes its connection in a two-person room, its certified standby can take over and admit the returning host. [iPhone call and reconnect field note](https://p2party.com/blog/a-room-call-from-cellular-to-wifi/)

The partial-storage transfer experiment has separate [demo instructions](https://github.com/p2party/p2party-js/tree/transfers-v0.1.0/packages/transfers).

Each tab has one active room. Browsing the blog or protocol in the same tab keeps that room connected. Use Back or choose **Rooms** to return. To participate in two at once, open the second room link in another tab. Each tab has its own roster, transcript, files and reload record. If two people share both rooms, their surviving connection in one can carry an encrypted exchange to reconnect the other. Messages and files stay in the room where they were sent. Opening another room in the same tab asks you to leave the first.

Live text and file cells are padded to 65,490 bytes. That hides exact plaintext lengths within a frame-count bucket. Connection times, volume and direct peer addresses remain visible. Rendezvous uses a separate schedule for public store reads. The SDK guide works through what this means for an independent Matrix client or a LoRa gateway. [Padding and transport trade-offs](https://github.com/p2party/p2party-js/blob/master/docs/transport-adapters.md)

For measured behavior, see the [room and package benchmarks](https://github.com/p2party/p2party-js/blob/master/docs/benchmarks.md) and [mobile-network field note](https://p2party.com/blog/what-one-computer-could-not-show-us/).

## Where to make a change

| Area                                              | Start here                                                                                                                               |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Room entry, application state and UI              | [Entry](src/components/RoomEntry.tsx) · [Room view](src/components/PeerRoom.tsx) · [Session lifecycle](src/hooks/usePeerRoomSession.tsx) |
| Operator selection, SDK configuration and WASM    | [Server selection](src/lib/siteServers.ts) · [SDK wiring](src/protocol/sdk.ts) · [WASM loader](src/protocol/wasm.ts)                     |
| Two-browser example for another web app           | [Runnable guide](https://p2party.com/developers/) · [Example source](src/content/developers/two-browsers.html)                           |
| Field notes, public guides and published versions | [Content](src/content) · [Release manifest](src/content/releases.json) · [Client reference](CLIENT.md)                                   |
| Wallet, browser support and native builds         | [Wallet](wallet) · [Browser and device support](CLIENT.md#supported-browsers-and-devices) · [iOS and Android](docs/native-builds.md)     |

## Verify and deploy

```sh
npm run format:check
npm run lint:check
npm test
npm run build
npm audit --audit-level=high
```

The build produces static, prerendered HTML and assets in `dist/`. The installed SDK packages are pinned in the lockfile. The provenance check compares release digests and verifies the self-hosted crypto WASM. Real browser and physical-device tests exercise networking separately. [Browser tests](docs/browser-testing.md) · [Validation history](docs/validation-history.md)

For an authorized release, configure the S3-compatible uploader through its local environment and run `npm run upload`. It validates the operator directory and association files, builds the site, then uploads assets before the pages that reference them. The deployment guide covers caching, security headers, Android link verification and the origin’s TLS boundary. [Deployment](docs/deployment.md)

[Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md) · [AGPL 3.0](LICENSE.md)

<details>
<summary>Full client reference by topic</summary>

- <a id="how-a-peer-to-peer-room-connects"></a>[How a peer-to-peer room connects](CLIENT.md#how-a-peer-to-peer-room-connects)
- <a id="november-29-field-note"></a>[November 29 field note](CLIENT.md#november-29-field-note)
- <a id="what-works"></a>[What works](CLIENT.md#what-works)
- <a id="security-and-privacy-boundaries"></a>[Security and privacy boundaries](CLIENT.md#security-and-privacy-boundaries)
- <a id="cryptography-dependencies"></a>[Cryptography dependencies](CLIENT.md#cryptography-dependencies)
- <a id="sdk-artifacts"></a>[SDK artifacts](CLIENT.md#sdk-artifacts)
- <a id="validate-changes"></a>[Validate changes](CLIENT.md#validate-changes)
- <a id="deploy"></a>[Deploy](CLIENT.md#deploy)
- <a id="supported-browsers-and-devices"></a>[Supported browsers and devices](CLIENT.md#supported-browsers-and-devices)
- <a id="android-and-ios"></a>[Android and iOS](CLIENT.md#android-and-ios)
- <a id="homepage-room-preview"></a>[Homepage room preview](CLIENT.md#homepage-room-preview)
- <a id="contribute"></a>[Contribute](CLIENT.md#contribute)
- <a id="discovery-and-crypto-agility"></a>[Discovery and crypto agility](CLIENT.md#discovery-and-crypto-agility)

</details>
