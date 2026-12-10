# Web client reference

The [field notes](https://p2party.com/blog/) teach browser cryptography and democratic representation through worked examples and original papers. [Follow one delegated vote](https://p2party.com/blog/how-to-delegate-one-vote/).

Create a room on the homepage and share its link; its members keep the room on their own devices, and no server holds its member list. Browsers send text and files over authenticated peer connections. The protocol page publishes measured stake-backed payout and receipt performance. [Rooms](https://p2party.com/r/) · [Scaling study](https://p2party.com/protocol/#how-many-payments-can-the-network-settle)

A browser client for peer-to-peer messaging and resumable file transfers.
Rooms combine X25519 and ML-KEM for key exchange, seal every message and file separately for each recipient and verify file chunks against a Merkle root. A guest who opens a room's link is introduced through two hosted introduction stores, with a backup way in at a signaling server. [Room handshake](https://p2party.com/protocol/#how-browsers-agree-on-keys) · [Transfer recovery](https://p2party.com/protocol/#how-file-transfers-resume) · [Blind rendezvous experiment](https://p2party.com/protocol/#blind-rendezvous)
Built with React, Vite, and TypeScript, with Capacitor projects for Android
and iOS. Licensed under [AGPL-3.0-only](LICENSE.md).

The [homepage](https://p2party.com/) introduces private rooms, the proposed relay economy and community voting infrastructure. The [protocol guide](https://p2party.com/protocol/) illustrates the commitment tree, reversible delegation and the difference between a pending offline signature and a payment prepared for a particular shop. Each visible illustration advances every 1.8 seconds and offers pause, manual stepping and a reduced-motion mode. The [field note](https://p2party.com/blog/paying-with-both-wallets-offline/) records the local four-validator experiment, timing results and primary research.

**Opening and sharing a room.** Choose **Create a room** on the homepage. The room opens on its own page with its invitation: choose **Copy link** or **Show QR code**. A guest opens the link, reads who will see their address and chooses **Join**. If the room has words and a PIN turned on, a guest can instead type its two words and four PIN words under **Join a room**; joining another room while in one asks first, then leaves the first properly. Words and a PIN are off by default, only the member managing invitations can turn them on, and any member can turn them off. [Room protocol](https://p2party.com/protocol/#joining-a-room)

**Writing messages.** Type in the full-width message field. Press Enter or choose **Send** in the bottom-right corner. Shift+Enter adds a line. Files and voice notes sit on the left. [Sending and recovering a message](https://p2party.com/protocol/#sending-and-recovering-a-message)

On phones, the menu beside the logo holds the people in the room, its invitation, settings and site navigation. The room name and status share a row with **Leave**. The account menu remains available from the top bar.

**Blind discovery.** On the [two-person blind chat page](https://p2party.com/blind-chat/), choose **Create free invite link** and send it privately to one person. Both people choose **Connect to peer** within three minutes. The second check-in starts a one-minute introduction. Once connected, both people can continue chatting after that minute. A later disconnect requires a new invitation. A host can also pay one test P2PARTY for both seats. Each browser checks the two stores’ signed settings and reads the same padded windows. The hosted stores share an operator who can correlate connection times and addresses. Chat messages travel directly over WebRTC. The hosted 500 ms interval downloads about 34 MB per browser during that minute. [Start a blind chat](https://p2party.com/blind-chat/) · [Privacy, browser compatibility and measured performance](https://p2party.com/protocol/#blind-rendezvous)

**Keeping a room.** The members keep the room's member list. Guests can open its link, scan its QR code or paste the link into **Join a room**. The link keeps working across admissions and host changes until the room revokes it. Separate sponsored introductions allow simultaneous visitors. The remaining members elect a host automatically and see a notice under the room’s header. A same-tab refresh can restore the identity and local history for 15 minutes after activity. A join that fails is tried once more by itself, then says what went wrong in one sentence and offers **Try again**. Every try, and a reload within 15 minutes, comes back as the same identity: a room that had already added the guest gives it its own seat, and a seat nobody takes is retired after 15 minutes. A room that is open in the tab stays open while you read another page: it is listed under **Your rooms** and the header links to it as **Your room**. Room links made before room format 6 (5 December 2026), and the words-and-PIN rooms our signaling server kept, are retired and say so. The connection choices and the introduction operators are in **Settings**. [Connection choices and operator visibility](https://p2party.com/protocol/#private-groups) · [Browser check](e2e/blind-private-group.mjs)

**Volunteer introductions.** Open **Account → Volunteer introductions** or the same control in room settings. Enabling volunteering on this device lets you create private links for two people. Both return a reply and exchange contact codes through a channel they trust. The volunteer forwards the encrypted group introduction. The two people then use the regular peer-hosted group for chat, files and voice, even after the volunteer leaves. Opening an offer uses the ordinary homepage. The offline reader can inspect it without contacting the website. Run `node e2e/volunteer-introduction.mjs` against a built preview to check private review, both endpoints and cross-tab opt-out. A field note compares multi-hop routing options and proposed rewards. [Read the study](https://p2party.com/blog/can-browsers-help-peers-reconnect/)

**Measuring the release.** Run `APP_URL=https://p2party.com node e2e/page-loads.mjs` to measure decoded JavaScript in fresh mobile Chromium contexts. The landing page loads the room application when a visitor approaches a room action. The hosted wallet loads its signer when a wallet action requires it. To measure a sponsored introduction, start the loopback website and TLS gateway fixture, set `APP_URL` and `BLIND_HOSTED_LOOPBACK_PORT` to their local ports above 5000, and run `BLIND_JOIN_DELAY_MS=5000 node e2e/hosted-blind-chat.mjs`. The two browsers exchange messages through a locally booked introduction. The test reports authentication time, delivery time and store requests. To reproduce the late-write regression locally, set `P2PARTY_SDK_CHECKOUT` to the SDK checkout and run `BLIND_STORE_RTT_MS=84 node e2e/blind-peer-chat.mjs` against a built preview. [Wallet build and offline copy](wallet/README.md)

**Signed payments.** A wallet verified a median 521.53 independently signed payments/s on four local validators with 2,048 payments offered at 1,000/s. The public testnet has one operator. [Matched workload and receipt latency](https://github.com/p2party/p2party-server/blob/9889a5b6db7a341d067243845f1c017e6f302f0d/tools/ordering/payment-capacity.md)

**Research-stage software.** The project has not completed an independent
security audit. The introduction stores and the signaling server see who comes
in through them, and when; Sybil resistance is not a shipped guarantee.
Read the [security policy](SECURITY.md) before relying on it for sensitive use.

The protocol guide records a funded development ledger paying 1,024 recipient keys in one signed transaction. It includes local validator and replay timings and explains the public testnet’s supply limit. [Payouts and measurements](https://p2party.com/protocol/#paying-a-thousand-recipients)

The web client uses **@p2party/rooms 0.1.0** and signaling protocol **8**; the versions it runs are in [src/content/releases.json](src/content/releases.json). The testnet switches its payment rules at height 4 while preserving the old genesis, balances and signed receipts. A wallet can spend an existing unit and pay an older request in one transaction. [Wallet and network rules](https://p2party.com/protocol/#testnet-1-upgrade-at-height-4)

The wallet derives both generations of commitments from the existing backup, verifies public receipts locally and checks the node’s pinned rules before submitting a payment. The explorer reads all supported formats. [Protocol references and wallet walkthrough](https://p2party.com/blog/recovering-transfers-and-verifying-ledger-moves/#how-an-offline-wallet-crosses-an-upgrade) · [Measured costs](https://p2party.com/blog/recovering-transfers-and-verifying-ledger-moves/#reading-a-signed-payment-without-wasting-a-copy)

The browser re-establishes missing peer connections and keeps live session keys
in memory. The P2Party testnet remains operated
by one public validator. A second validator has been exercised on separate local
PostgreSQL databases. Replicas can compare a trusted genesis fingerprint with the public JSON-RPC method `demos_getGenesisHash` before replaying transfers. [Protocol guide](src/content/protocol.md#the-public-testnet) · [Room recovery notes](src/content/blog/10-room-history-and-purge.md) ·
[Changelog](CHANGELOG.md) · [Signaling health](https://signaling.p2party.com/health)

Choose **Account → Open wallet** to create a testnet wallet or restore one on another browser with its encrypted backup and separate recovery code. Create and Restore run in place at **p2party.com/wallet/**. The wallet loads its own signing code, separate from the room application. Its **Receive** screen creates a public request. After an offline payment, **Balance** checks history and shows what can be spent at the verified height. **Account** displays an amount only when the wallet holder has explicitly shared it with that tab. **Restore account** uses your 24 recovery words, signing algorithm and any passphrase you set. [Wallet](https://p2party.com/wallet/) · [Testnet explorer](https://p2party.com/explorer/testnet/) · [Mainnet status](https://p2party.com/explorer/mainnet/)

The [interactive walkthrough](https://p2party.com/protocol#walkthrough) illustrates encrypted rooms, the public ledger, the commitment tree from Figure 1, offline receipt discovery and the local stake-weighted consensus experiment.

The ledger v2 field note follows a signed payment through the development server and describes the evidence it returns or withholds after a verifier failure. It includes the 259-case local result, the open work on durable balances and references to the IETF standards for lattice-based and hash-based keys. [Read the field note](https://p2party.com/blog/recovering-transfers-and-verifying-ledger-moves/#when-a-validator-cannot-check-a-payment)

The public [protocol guide](https://p2party.com/protocol) explains the room handshake, metadata visibility and native testnet RPC. The [roadmap](https://p2party.com/roadmap) records measured results from the local two-store timing study and signed receipt-history proofs, and tracks work toward separately administered validators.

The [whitepaper](https://p2party.com/whitepaper) gives a worked purchase through two volunteer relays, specifies what a wallet checks against its receiving commitment and explains the local four-validator ordering experiment.

Two field notes cover the [November discrete-log and structured-LWE results](https://p2party.com/blog/ai-math-and-p2party-keys) and [an offline restore with both public wallet suites](https://p2party.com/blog/restoring-a-p2party-wallet).

A recipient can create one fresh request for one whole test unit, confirm the updated encrypted wallet backup, and share just the public request or QR. The payer can submit while the recipient’s device is offline. After restoring the updated kit, **Sync with validator** checks public history and matches the request locally at a reported height. An unavailable or stale result leaves the payment unconfirmed. [Receive P2PARTY](https://p2party.com/wallet/#receive) · [Wallet guide](https://p2party.com/wallet/help/)

The [public balance refresh](https://p2party.com/wallet/snapshot/) reads a pinned prefix of the testnet’s history and fetches later public receipt heights in fixed batches. Every visitor requests the same data for a given chain head. The signer verifies the native transfer suffix and matches its own commitments locally. The public site can show an amount and height voluntarily shared with this tab. It receives no list of wallet addresses.

The release checkpoint was reproduced from the published genesis and public RPC using the native C verifier. To prepare a new checkpoint, run `python3 scripts/wallet-checkpoint.py --native-verifier /path/to/demos-ledger-verify --output /path/to/candidate.json`, check the candidate against a second verified replay, and release the same reviewed prefix and pins to the signer and the public broker together. The current wallet reads up to 32 receipts per page from the common checkpoint to a fixed public head. It acknowledges each verified page before the broker fetches the next one. Both ends of the selected range are rechecked before the new balance is accepted. Older wallets can still use the single-response endpoint, with its 256-transfer and 8 MiB limits. This single-operator testnet still depends on the reporting validator for timely, complete history.

## How a peer-to-peer room connects

A guest opens an invitation link or enters words and a PIN. The introduction exchanges the records the two browsers need to set up WebRTC. Eligible links can use TURN when the endpoints cannot connect directly. Once admitted, the members keep a signed roster, send recipient-encrypted text and files, and can elect another coordinator. A coordinator can forward a ciphertext addressed to another member. A direct peer learns its counterpart's network address. [Room lifecycle and public methods](https://github.com/p2party/p2party-js/tree/rooms-v0.1.1/packages/rooms)

The session library pads active data frames to 65,490 bytes. A network observer can still count frames and see when the transfer starts and stops. A separate introduction protocol schedules public store reads. The SDK guide shows the practical cost of applying these formats to a Matrix extension or a LoRa gateway. [Padding, relay visibility and transport budgets](https://github.com/p2party/p2party-js/blob/rooms-v0.1.1/docs/transport-adapters.md)

On an Apple M2 Max, ten pairs of fresh Chromium contexts admitted their second member in a median 170.9 ms on loopback with an application-supplied invitation carrier. Production journeys include the time to find the other peer and open a network path. [Timings and reproduction steps](https://github.com/p2party/p2party-js/blob/rooms-v0.1.0/docs/benchmarks.md) · [Earlier mobile-data measurements](https://p2party.com/blog/what-one-computer-could-not-show-us/)

## November 29 field note

Room pages preload their route code, and each field note ships as HTML with its own diagrams. The latest report traces a file through two receiver reloads and explains which checks a node must perform after a native v2 signature verifies. It links the SDK measurements, the commitment paper, the signature standards and the consensus papers. [Read on p2party.com](https://p2party.com/blog/recovering-transfers-and-verifying-ledger-moves/)

## What works

- Text and file transfers with authenticated receipts and selective retry.
- Room links whose secret stays in the URL fragment, and optional words and a
  PIN that a room can turn on.
- Automatic reconnection and targeted repair of missing peer connections;
  authentication failures require an explicit retry.
- Optional account recovery phrases. A phrase restores
  the account created from it. Old randomly generated keys and deleted messages
  cannot be recovered with a phrase.
- Immediate delivery or scheduled timing cover. Scheduled cover has been
  measured on loopback and is not a claim of resistance to traffic analysis.

The client integrates the SDK; cryptographic and transport implementation lives
in the separate library repository.

| Repository                                                  | Responsibility                                                    |
| ----------------------------------------------------------- | ----------------------------------------------------------------- |
| [p2party.com](https://github.com/p2party/p2party.com)       | UI, invitations, browser integration, static build, native shells |
| [p2party-js](https://github.com/p2party/p2party-js)         | Handshake, ratchet, WebRTC mesh, transfers, and local storage     |
| [p2party-server](https://github.com/p2party/p2party-server) | Signaling service, using Bun and PostgreSQL                       |

The P2Party testnet is live at the JSON-RPC endpoint on the signaling host.
Its genesis defines 128 units without monetary value and one validator orders
native post-quantum transfers. Using rooms requires neither a wallet nor a test unit.
The first grant funded one unit. Ethers spent it with ML-DSA-65 at height 2
and viem spent the same unit with SLH-DSA-SHA2-192s at height 3. Both clients
verified historical balances and recovered their original receipts on retry.
[Testnet guide and client examples](https://github.com/p2party/p2party-js/blob/master/docs/testnet-1.md) · [Native library](https://github.com/p2party/libdemos)

## Run locally

Use Node **26.13.1** and npm **12.2.3** to match CI. Bun **1.4.5** runs tests;
npm and `package-lock.json` are the dependency authority.

```bash
npm ci
npm run provenance:check
npm run dev -- --host 127.0.0.1
```

Open `http://localhost:3000`. npm installs the exact SDK package versions from the lockfile. No deployment credentials are needed to develop
or test the frontend.

A build names its servers with `VITE_SERVER_DIRECTORY`,
`VITE_INTRODUCTION_STORES` and `VITE_INVITE_ORIGIN` (see
`src/lib/siteServers.ts`); without them it uses the public p2party services.
`e2e/one-room-stack.sh` starts local servers and builds the site against them.

## Security and privacy boundaries

A room link carries its secret in the URL fragment, so it is absent from the
HTTP request for the room page, and the page removes it from the address bar at
once. Direct WebRTC connections reveal network metadata to peers.

The four PIN words stay in page memory. A reload within 15 minutes comes back as the same identity from a tab-scoped record, also in the middle of a join; a fresh tab or **Leave room** needs the link or the words again. [Room access and limitations](https://p2party.com/protocol/#joining-a-room)

Identity keys, received content, and pending transfers use browser storage. A compromised
browser, extension, or application origin can access them. Keep recovery phrases
and room invitations out of issue reports, logs, screenshots, and analytics.

Peer text is rendered as text. External message links accept only explicit HTTP
or HTTPS URLs and open without an opener or referrer. Script-bearing attachments,
including HTML and SVG, are downloaded instead of executed as documents on this
origin. Downloaded files still require the recipient's judgment before opening
in another application.

The hosted blind chat pilot connects a pair of browsers through two stores run by one operator. That operator can correlate addresses and timing. Peer-hosted groups use these pairwise introductions to admit several guests and continue after a host handoff. Running the stores under separate operators and measuring recovery across independent mobile networks remain open. [Hosted measurements and limits](https://p2party.com/protocol/#blind-rendezvous)

## Cryptography dependencies

The release manifest identifies the SDK bundled with the browser. Its WebAssembly combines libsodium 1.0.22-stable and mlkem-native 2.1.0, compiled with Emscripten 7.0.1. The native ML-KEM implementation supports parameter sets 512, 768 and 1024. [Bundled release](src/content/releases.json) · [SDK build provenance](https://github.com/p2party/p2party-js/blob/crypto-v0.1.4/packages/crypto/src/libcrypto.provenance.json)

The signaling server verifies tagged ML-DSA-65 and SLH-DSA-SHA2-192s login proofs with its native verifier, and Ed25519 login challenges through `@ondemos/core` 0.2.11. That JavaScript package embeds a WebAssembly build of libdemos with libsodium 1.0.22. SwiftPM 0.2.4 pins the same native source for Swift clients. Spending on the testnet uses ML-DSA-65 or SLH-DSA-SHA2-192s with its native ledger verifier. [Signaling source](https://github.com/p2party/p2party-server/tree/master/src/utils) · [Binding release](https://github.com/p2party/libdemos-ts/releases/tag/v0.2.11) · [Native C source](https://github.com/p2party/libdemos/tree/6f985d65e2f7bac33e919cc6c15e5248a181113d) · [Swift package](https://github.com/p2party/libdemos-swift/tree/v0.2.4)

## SDK artifacts

The site installs exact versions of the scoped SDK packages. Each package’s lockfile integrity must match the SHA-512 published with its GitHub release. The site serves its own copy of the cryptography module. [Release manifest](src/content/releases.json) · [Browser WASM loader](src/protocol/wasm.ts)

After updating packages with npm, copy the installed crypto WASM into its versioned public directory and update the browser’s path and integrity. Run `node scripts/sdkSizes.mjs --write`, `npm run provenance:check` and the tests. The provenance check compares the public WASM with the installed package and checks its SHA-512 against the package’s build record.

## Validate changes

```bash
npm run provenance:check
npm run format:check
npm run lint:check
npm test
npm run build
npm audit
```

The build includes TypeScript checking, a browser bundle, server rendering, and
static prerendering. It does not need PostgreSQL or a browser binary. Unit tests
cover room access, identity entry points and outcomes, invitation validation,
layout, and external-link safety.

For room or network changes, also run the [browser tests](docs/browser-testing.md)
against disposable local signaling state. They exercise real WebRTC separately
from the unit suite and are not currently part of CI. Exact earlier artifacts,
measurements, and limitations are preserved in
[Recorded validation history](docs/validation-history.md); a newer dependency
version does not inherit a previous version's browser test result.

## Deploy

The web build is static HTML and assets under `dist/`. Deploy with an HTTPS
origin that serves the prerendered routes. The currently configured Cloudflare-to-S3 website endpoint supports HTTP only. Origin authentication is an open infrastructure item. For the included S3-compatible
uploader, fill in a local `.env` using the names in `.env.example`, then run:

```bash
npm run upload
```

Deployment credentials are Node-only variables. Never prefix them with `VITE_`,
commit them, or copy them into `public/`. The uploader checks the association
files, rejects symlinks, uploads assets before the entrypoint, and keeps remote
pruning disabled unless explicitly enabled.

For pages with an email link, the uploader sets `Cache-Control: no-transform`. Visitors can read and use the public contact address with JavaScript disabled, and React receives the same HTML the site rendered. [Cloudflare email address obfuscation](https://developers.cloudflare.com/waf/tools/scrape-shield/email-address-obfuscation/)

The uploader gzip-compresses WASM for transfer, retaining `application/wasm`
and setting `Content-Encoding: gzip`. The local and public WASM files stay
unchanged; browsers decode the response before checking the SDK's integrity pin.
Use `curl --compressed` when downloading a deployed WASM file for hash checks.

Android verified links require the production certificate fingerprint in
`public/.well-known/assetlinks.json`. A web-only deployment can explicitly use
`AWS_S3_REQUIRE_ANDROID_APP_LINKS=false` until that file is ready. Configure CSP,
HSTS, and the other response headers at the CDN or reverse proxy as described in
[Deployment](docs/deployment.md).

## Supported browsers and devices

The client is built for the current major of each browser, for Safari the
major's first release, because the iOS deployment target follows it. As
MDN's browser-compat-data listed them on 2026-11-26 that is Chrome and Edge
158, Firefox 161, and Safari 27 and Safari on iOS 27 (`BROWSER_TARGET` in
`vite.config.ts`). The web build and the Android and iOS apps use the same
target. The apps run it in the platform WebView, so they require:

- **iOS and iPadOS 27.0 or later**, the release that ships Safari 27. Per
  Apple, iOS 27 runs on iPhone 11 and later and iPhone SE (2nd generation and
  later), and iPadOS 27 on iPad Pro (4th generation and later), iPad Air (4th
  generation and later), iPad (9th generation and later) and iPad mini (6th
  generation and later). Older devices, and devices still on iOS or iPadOS
  26 or earlier, cannot install the app.
- **Android 10 (API 29) or later**, the lowest version Chromium 158's Android
  System WebView supports. Android 9 and earlier cannot install the app. The
  app also needs Android System WebView at Chrome 158 or newer, which the
  system updates independently of the Android version; the one emulator run
  so far was on WebView 133.

Older browsers receive the same files. In rooms, missing base64 and hex byte
methods use the browser’s base64 codecs and the bundled hex helpers. Room
admission reads binary frames with `Blob.arrayBuffer()`. When
the browser lacks native Ed25519 or X25519, rooms use the SDK’s existing
WebAssembly cryptography for that algorithm. The hosted signaling and
introduction services require TLS 1.3, prefer X25519MLKEM768, and also
accept classical X25519. In an earlier hybrid-only deployment, the
Chromium 131.0.6749.0 test build's default TLS settings failed at the
signaling socket. Enabling its built-in `PostQuantumKyber,UseMLKEM` features
allowed a link join and two-way chat with Firefox on the hosted services.

With the default Chromium 131 settings, the host can choose **Invite to room →
Create a room code**. The guest opens the code, chooses **Join**, and sends the
reply back to the host. **Admit guest** completes the existing SDK invitation
exchange. The guest needs a working WebRTC path to the host and can use this
flow even when the signaling and introduction services are unreachable.

Compared with Vite's default target
(Chrome and Edge 111, Firefox 114, Safari 16.4), the build of 2026-11-26
differed only in CSS: no `-webkit-` prefixes for `backdrop-filter` and
`text-decoration`, and no fallback for `light-dark()` colours. An older
browser may draw those styles wrongly, and code added later may not run in it
at all.

## Android and iOS

`android/` and `ios/` are Capacitor 9 projects; the iOS app starts through a SwiftUI `App`. On November 27, the Android
debug and unsigned release APKs built for API 37. Keyboard resizing and status
bar behavior were checked on an Android 16 emulator. Android 17 permission
grant and denial, LAN access, and direct-path failure reporting still need device testing.
An earlier iOS 27 simulator build launched with Xcode 27.2. On December 6, on
Capacitor 9, the Android debug APK and the unsigned iOS simulator build
succeeded, and the iOS app showed its home page on an iOS 27.0 simulator. Native publication
still needs signing and physical-device validation. [Native build record](docs/native-builds.md)

Build the app's web client with `npm run build:native`, which adds the app's
Content-Security-Policy, then copy it into the projects with
`npx cap sync android` or `npx cap sync ios` and review the generated diff.
Both native builds stop when the copied client loads a different SDK version
than `package.json` vendors or lacks that policy. Run `npm run e2e:native-csp`
after any change to that policy or to the SDK version. See
[Native builds](docs/native-builds.md).

The iOS app requires iOS or iPadOS 27.0 and the Android app Android 10; see
[Supported browsers and devices](#supported-browsers-and-devices).

The SDK accepts the iOS app's `capacitor://localhost` WASM source
and verifies the fetched bytes against its integrity pin. The native WebKit
check in `e2e/native-csp-webkit.swift` exercises this path on macOS.

Keep native archives, signing keys, provisioning profiles, and copied web build
outputs out of Git. The application ID is `com.p2party.app`; public association
files contain identifiers and certificate fingerprints, never private keys.

## Homepage room preview

The landing page shows a scripted transfer using the room’s shared message and file components. The receiver keeps three verified chunks through a disconnect and requests the final two on reconnect. The animation pauses offscreen and offers playback controls. With reduced motion it opens on the completed transfer. [Preview source](src/components/custom/HeroDemo.tsx) · [Room protocol](https://p2party.com/protocol/#how-file-transfers-resume)

## Contribute

Read [CONTRIBUTING.md](CONTRIBUTING.md) and the
[Code of Conduct](CODE_OF_CONDUCT.md). Discuss protocol, privacy, persistence,
and room-policy changes in an issue before implementation. Use synthetic data
and explain what was tested and what remains uncertain.

Report suspected vulnerabilities privately to **security@p2party.com** according
to [SECURITY.md](SECURITY.md), rather than opening a public issue.

To inspect the upload locally, run `node scripts/uploadAllToS3.mjs --dry-run` after building. Each output row gives the object key, encoding and sizes. `AWS_S3_BROTLI=true` prepares quality-11 Brotli for text assets when it saves bytes. This option defaults to off. The existing Wasm upload uses gzip. Dry runs require no storage credentials and make no bucket requests.

## Discovery and crypto agility

Peer-hosted groups and one-to-one blind chat share the SDK’s WASM-backed MLKEM768-X25519 introduction. The room session has a separate hybrid key exchange. Members choose their signing algorithm when creating or restoring their account. The outer blind introduction still requires a temporary Ed25519 credential. The local demo runs both stores in the browser. The protocol guide links to the [two-person blind chat experiment](https://p2party.com/blind-chat/). [Run the local discovery trial](https://p2party.com/blind-chat/demo/) · [SDK implementation and native HQC-3 measurements](https://github.com/p2party/p2party-js/tree/d13c94e4868a2f4f5da4d5e60569835de4c186b2/examples/browser-rendezvous#which-algorithms-protect-the-introduction) · [Research review](https://p2party.com/blog/ai-math-and-p2party-keys/)

The Firefox-host, Chromium-guest regression opens the same link a visitor copies from the homepage. It checks two-way delivery after a temporary gateway outage and a lost successful reservation response. With the local site and TLS store fixture running, set `APP_URL` and `BLIND_HOSTED_LOOPBACK_PORT`, then run `node e2e/private-group-invitation.mjs`. Set `BLIND_GUEST_CLOCK_SKEW_MS=5000` and `BLIND_GUEST_START_DELAY_MS=19000` to repeat the test with a fast phone clock and a late guest. The fixture checks the downloaded file against the sender’s SHA-256 digest.

Room admission and new wallet operations read [the release policy](src/content/crypto-policy.json). Wallet backup decoding remains independent of retirement, and the testnet validator determines which payments it accepts at each height. [Protocol, limitations and references](https://p2party.com/protocol/#retiring-cryptographic-algorithms)
