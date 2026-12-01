# p2party.com

Create and join a room on the homepage or Rooms page with a two-word name and four generated PIN words. Visitors can choose automatic WebRTC routing or a TURN-only connection on their device. The protocol page publishes measured stake-backed payout and receipt performance. [Rooms](https://p2party.com/rooms/) · [Scaling study](https://p2party.com/protocol/#how-many-payments-can-the-network-settle)

A browser client for peer-to-peer messaging and resumable file transfers.
Public rooms combine X25519 and ML-KEM for key exchange, use a Double Ratchet for messages and verify file chunks against a Merkle root. Two people can also meet through the hosted blind-chat stores with a private link. [Room handshake](https://p2party.com/protocol/#how-browsers-agree-on-keys) · [Transfer recovery](https://p2party.com/protocol/#how-file-transfers-resume) · [Blind rendezvous experiment](https://p2party.com/protocol/#blind-rendezvous)
Built with React, Vite, and TypeScript, with Capacitor projects for Android
and iOS. Licensed under [AGPL-3.0-only](LICENSE.md).

The [homepage](https://p2party.com/) introduces private rooms, the proposed relay economy and community voting infrastructure. The [protocol guide](https://p2party.com/protocol/) illustrates the commitment tree, reversible delegation and the difference between a pending offline signature and a payment prepared for a particular shop. Each visible illustration advances every 1.8 seconds and offers pause, manual stepping and a reduced-motion mode. The [field note](https://p2party.com/blog/paying-with-both-wallets-offline/) records the local four-validator experiment, timing results and primary research.

**Opening and sharing a room.** Choose **Create a room** on the homepage, keep the suggested two-word name or edit it, then choose **Copy invite** in the room. Guests open the name-prefilled link, enter the four PIN words or paste the complete invitation, then choose **Enter room**. The first-time server notice appears before that action. **More sharing options** includes a name-only link and QR code and an optional check word for spoken invitations. [Room protocol](https://p2party.com/protocol/#joining-a-room)

**Writing and routing messages.** Type in the full-width message field. Press Enter or choose **Send** in the bottom-right corner. Shift+Enter adds a line. File, voice and **Relay once** sit on the left. The relay toggle applies to the next text, file selection or voice note. Open **Connection** for a persistent preference. [Connection guide](https://p2party.com/protocol/#joining-a-room)

On phones, the menu beside the logo holds room invitations, people and site navigation. The room name and status share a row with **Connection** and **Leave**. The account menu remains available from the top bar.

**Blind discovery.** From **Create a room → Other ways to connect → Try blind chat**, choose **Create free invite link** and send it privately to one person. Both people choose **Connect to peer** within three minutes. The second check-in starts a one-minute introduction. Once connected, both people can continue chatting after that minute. A later disconnect requires a new invitation. A host can also pay one test P2PARTY for both seats. Each browser checks the two stores’ signed settings and reads the same padded windows. The hosted stores share an operator who can correlate connection times and addresses. Chat messages travel directly over WebRTC. The hosted 500 ms interval downloads about 34 MB per browser during that minute. [Start a blind chat](https://p2party.com/blind-chat/) · [Privacy, browser compatibility and measured performance](https://p2party.com/protocol/#blind-rendezvous)

**Private groups.** Choose **Host a private group** on the homepage to chat, share files and exchange voice messages with the member list held on participants’ devices. File delivery uses the standard room composer and SDK file cells. Each recipient verifies the full file before confirming receipt. A guest chooses **Join group** and sends a reply privately. The host pastes it to admit them. Browsers manage direct delivery, forwarding, membership votes and coordinator replacement. The site permits STUN lookup when needed. The saved client starts with lookup off. Both can admit more guests and stream signed membership history as the group grows. [Setup and privacy](https://p2party.com/protocol/#private-groups) · [Browser and database checks](https://github.com/p2party/p2party-server/blob/master/tools/peer-signaling/private-group.md)

**Volunteer introductions.** Open **Account → Volunteer introductions** or the same control in room settings. Enabling volunteering on this device lets you create private links for two people. Both return a reply, exchange contact codes directly and chat after the volunteer leaves. Opening an offer uses the ordinary homepage. The offline reader can inspect it without contacting the website. Run `node e2e/volunteer-introduction.mjs` against a built preview to check private review, both endpoints and cross-tab opt-out. A field note compares multi-hop routing options and proposed rewards. [Read the study](https://p2party.com/blog/can-browsers-help-peers-reconnect/)

**Measuring the release.** Run `APP_URL=https://p2party.com node e2e/page-loads.mjs` to measure decoded JavaScript in fresh mobile Chromium contexts. The landing page loads the room application when a visitor approaches a room action. The hosted wallet loads its signer when a wallet action requires it. To measure a sponsored introduction, run `APP_URL=https://p2party.com BLIND_JOIN_DELAY_MS=5000 node e2e/hosted-blind-chat.mjs`. It exchanges two real messages, reports authentication and delivery times, and counts the store operations. Each run uses one sponsored booking. To reproduce the late-write regression locally, set `P2PARTY_SDK_CHECKOUT` to the SDK checkout and run `BLIND_STORE_RTT_MS=84 node e2e/blind-peer-chat.mjs` against a built preview. [Wallet build and offline copy](wallet/README.md)

**Signed payments.** A wallet verified a median 521.53 independently signed payments/s on four local validators with 2,048 payments offered at 1,000/s. Public Hazel has one operator. [Matched workload and receipt latency](https://github.com/p2party/p2party-server/blob/9889a5b6db7a341d067243845f1c017e6f302f0d/tools/ordering/payment-capacity.md)

**Research-stage software.** The project has not completed an independent
security audit. The signaling service sees room membership and timing;
server-blind rendezvous and Sybil resistance are not shipped guarantees.
Read the [security policy](SECURITY.md) before relying on it for sensitive use.

The protocol guide records a funded development ledger paying 1,024 recipient keys in one signed transaction. It includes local validator and replay timings and explains the public Hazel supply limit. [Payouts and measurements](https://p2party.com/protocol/#paying-a-thousand-recipients)

The web client uses SDK **0.17.1** and signaling protocol **5**. Hazel switches its payment rules at height 4 while preserving the old genesis, balances and signed receipts. A wallet can spend an existing unit and pay an older request in one transaction. [Wallet and network rules](https://p2party.com/protocol/#testnet-1-upgrade-at-height-4)

The wallet derives both generations of commitments from the existing backup, verifies public receipts locally and checks the node’s pinned rules before submitting a payment. The explorer reads all supported formats. [Protocol references and wallet walkthrough](https://p2party.com/blog/recovering-transfers-and-verifying-ledger-moves/#how-an-offline-wallet-crosses-an-upgrade) · [Measured costs](https://p2party.com/blog/recovering-transfers-and-verifying-ledger-moves/#reading-a-signed-payment-without-wasting-a-copy)

Peer encryption uses protocol **4**. The browser re-establishes missing peer connections after signaling returns and
keeps live session keys in memory. Identity and full-device purges report rooms
whose leave the server did not acknowledge. The public server expires offline
memberships after 90 days without authentication. P2Party Hazel remains operated
by one public validator. A second validator has been exercised on separate local
PostgreSQL databases. Replicas can compare a trusted genesis fingerprint with the public JSON-RPC method `demos_getGenesisHash` before replaying transfers. [Protocol guide](src/content/protocol.md#the-public-testnet) · [Room recovery notes](src/content/blog/10-room-history-and-purge.md) ·
[Changelog](CHANGELOG.md) · [Signaling health](https://signaling.p2party.com/health)

Choose **Account → Open wallet** to create a Hazel wallet or restore one on another browser with its encrypted backup and separate recovery code. Create and Restore run in place at **p2party.com/wallet/**. The wallet loads its own signing code, separate from the room application. Its **Receive** screen creates a public request. After an offline payment, **Balance** checks history and shows what can be spent at the verified height. **Account** displays an amount only when the wallet holder has explicitly shared it with that tab. **Restore chat identity** uses the separate 24-word room phrase. [Wallet](https://p2party.com/wallet/) · [Testnet explorer](https://p2party.com/explorer/testnet/) · [Mainnet status](https://p2party.com/explorer/mainnet/)

The [interactive walkthrough](https://p2party.com/protocol#walkthrough) illustrates encrypted rooms, the public ledger, the commitment tree from Figure 1, offline receipt discovery and the local stake-weighted consensus experiment.

The ledger v2 field note follows a signed payment through the development server and describes the evidence it returns or withholds after a verifier failure. It includes the 259-case local result, the open work on durable balances and references to the IETF standards for lattice-based and hash-based keys. [Read the field note](https://p2party.com/blog/recovering-transfers-and-verifying-ledger-moves/#when-a-validator-cannot-check-a-payment)

The public [protocol guide](https://p2party.com/protocol) explains the room handshake, metadata visibility and native testnet RPC. The [roadmap](https://p2party.com/roadmap) records measured results from the local two-store timing study and signed receipt-history proofs, and tracks work toward separately administered validators.

The [whitepaper](https://p2party.com/whitepaper) gives a worked purchase through two volunteer relays, specifies what a wallet checks against its receiving commitment and explains the local four-validator ordering experiment.

Two field notes cover the [November discrete-log and structured-LWE results](https://p2party.com/blog/ai-math-and-p2party-keys) and [an offline restore with both public wallet suites](https://p2party.com/blog/restoring-a-p2party-wallet).

A recipient can create one fresh request for one whole test unit, confirm the updated encrypted wallet backup, and share just the public request or QR. The payer can submit while the recipient’s device is offline. After restoring the updated kit, **Sync with validator** checks public history and matches the request locally at a reported height. An unavailable or stale result leaves the payment unconfirmed. [Receive P2PARTY](https://p2party.com/wallet/#receive) · [Wallet guide](https://p2party.com/wallet/help/)

The [public balance refresh](https://p2party.com/wallet/snapshot/) reads a pinned Hazel prefix and fetches later public receipt heights in fixed batches. Every visitor requests the same data for a given chain head. The signer verifies the native transfer suffix and matches its own commitments locally. The public site can show an amount and height voluntarily shared with this tab. It receives no list of wallet addresses.

The release checkpoint was reproduced from the published genesis and public RPC using the native C verifier. To prepare a new checkpoint, run `python3 scripts/wallet-checkpoint.py --native-verifier /path/to/demos-ledger-verify --output /path/to/candidate.json`, check the candidate against a second verified replay, and release the same reviewed prefix and pins to the signer and the public broker together. The current wallet reads up to 32 receipts per page from the common checkpoint to a fixed public head. It acknowledges each verified page before the broker fetches the next one. Both ends of the selected range are rechecked before the new balance is accepted. Older wallets can still use the single-response endpoint, with its 256-transfer and 8 MiB limits. This single-operator testnet still depends on the reporting validator for timely, complete history.

## November 29 field note

Room pages preload their route code, and each field note ships as HTML with its own diagrams. The latest report traces a file through two receiver reloads and explains which checks a node must perform after a native v2 signature verifies. It links the SDK measurements, the commitment paper, the signature standards and the consensus papers. [Read on p2party.com](https://p2party.com/blog/recovering-transfers-and-verifying-ledger-moves/)

## What works

- Text and file transfers with authenticated receipts and selective retry.
- Durable pending transfers that survive sender reload, with Retry and Cancel
  available after room navigation. Preparation must finish before a payload can
  be recovered; retained prepared transfers expire after 24 hours.
- Room invitations whose capability and policy stay in the URL fragment,
  optional PIN authentication, and per-room cryptographic policy.
- Automatic reconnection and targeted repair of missing peer connections;
  authentication failures require an explicit retry.
- Address-book identity verification and optional recovery phrases. Recovery
  restores identities created from a phrase; it cannot recover an older random
  identity or deleted messages.
- Immediate delivery or scheduled timing cover. Scheduled cover has been
  measured on loopback and is not a claim of resistance to traffic analysis.

The client integrates the SDK; cryptographic and transport implementation lives
in the separate library repository.

| Repository                                                  | Responsibility                                                    |
| ----------------------------------------------------------- | ----------------------------------------------------------------- |
| [p2party.com](https://github.com/p2party/p2party.com)       | UI, invitations, browser integration, static build, native shells |
| [p2party-js](https://github.com/p2party/p2party-js)         | Handshake, ratchet, WebRTC mesh, transfers, and local storage     |
| [p2party-server](https://github.com/p2party/p2party-server) | Signaling service, using Bun and PostgreSQL                       |

P2Party Hazel is live at the JSON-RPC endpoint on the signaling host.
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

Open `http://localhost:3000`. The SDK archive and cryptography module are
vendored, so a sibling SDK checkout is unnecessary. Other npm dependencies
still need to be downloaded. No deployment credentials are needed to develop
or test the frontend.

The room settings expose the signaling and STUN servers. Change them to your
local services before running network experiments. The default signaling
service is the public p2party service; connecting to a room introduces its
members to that service.

## Security and privacy boundaries

Room capability and policy are carried in `/r#v1.<capability>...`, so they are
absent from the HTTP request for the invitation page. With signaling v5 the
browser hashes the capability with SHA-512 and sends the resulting room
identifier to the signaling service. Direct WebRTC connections also reveal
network metadata to peers.

The four PIN words stay in page memory. To reconnect on refresh, the active named room can hand its derived 32-byte room authentication credential to the next document through tab-scoped session storage. The browser consumes that entry on read and accepts it only on a reload of the same saved room within 15 minutes of local activity. A fresh tab or explicit Leave requires the words. The credential can authenticate to that room, so it needs the same care as the PIN. Peers establish fresh encryption keys after a reload. [Room access and limitations](https://p2party.com/protocol/#joining-a-room)

Identity keys, received content, and pending transfers use browser storage. A compromised
browser, extension, or application origin can access them. Keep recovery phrases
and room invitations out of issue reports, logs, screenshots, and analytics.

Peer text is rendered as text. External message links accept only explicit HTTP
or HTTPS URLs and open without an opener or referrer. Script-bearing attachments,
including HTML and SVG, are downloaded instead of executed as documents on this
origin. Downloaded files still require the recipient's judgment before opening
in another application.

The hosted blind chat pilot connects a pair of browsers through two stores run by one operator. That operator can correlate addresses and timing. Independent operation, group delivery and recovery on mobile networks remain research topics. [Hosted measurements and limits](https://p2party.com/protocol/#blind-rendezvous)

## Cryptography dependencies

The release manifest identifies the SDK bundled with the browser. Its WebAssembly combines libsodium 1.0.22-stable and mlkem-native 2.1.0, compiled with Emscripten 7.0.1. The native ML-KEM implementation supports parameter sets 512, 768 and 1024. [Bundled release](src/content/releases.json) · [SDK build provenance](https://github.com/p2party/p2party-js/blob/v0.17.1/src/cryptography/libcrypto.provenance.json)

The signaling server verifies Ed25519 login challenges through `@ondemos/core` 0.2.11. That JavaScript package embeds a WebAssembly build of libdemos with libsodium 1.0.22. SwiftPM 0.2.4 pins the same native source for Swift clients. Hazel spending uses ML-DSA-65 or SLH-DSA-SHA2-192s with its native ledger verifier. [Signaling source](https://github.com/p2party/p2party-server/tree/4ce8f27146ddd7e1b4e0bc77c27be4d04a732eb7) · [Binding release](https://github.com/p2party/libdemos-ts/releases/tag/v0.2.11) · [Native C source](https://github.com/p2party/libdemos/tree/6f985d65e2f7bac33e919cc6c15e5248a181113d) · [Swift package](https://github.com/p2party/libdemos-swift/tree/v0.2.4)

## SDK artifacts

This checkout uses the SDK release archive `file:vendor/p2party-0.15.4.tgz`
from the [SDK Linux CI build for `19e71f0`](https://github.com/p2party/p2party-js/actions/runs/46046367358).
The Linux `.tgz` SHA-256 is `abf31f8235d59f44920f999f3d33a3c8012686cd51c78f7811f89005d7add898`. Its decompressed tar stream matches the local release byte for byte (SHA-256 `d3cb202e2c2958dc74308f050adbe7fb3d02d8d41532c56a6c0f21dc3e3e9fce`).
For local room tests, set **Settings → Signaling Server URL** to the WebSocket
URL of your signaling v5 server.
The app loads
`public/vendor/p2party-0.15.4/libcrypto.wasm` through `src/protocol/wasm.ts`.
The normal SDK loader verifies the WASM against its built-in SRI pin.
The experimental `/session-lab` entry receives fetched WASM bytes directly;
its release provenance is checked at build time rather than by browser SRI.

`npm run provenance:check` verifies the archive version and lockfile SHA-512,
its WASM provenance, and the byte-identical public WASM. It prints the artifact
and WASM SHA-256 values. CI runs it before installing dependencies.

To adopt a new SDK, download the validated release archive from the matching
`p2party-js` CI run and verify its SHA-256 against the build log. Copy it
into `vendor/`, update the `file:` dependency through npm, copy its packed WASM
into the matching `public/vendor/p2party-<version>/` directory, and update
`SELF_HOSTED_WASM_PATH`. Review the tarball, lockfile, source path, and public
WASM together. Never replace a published archive without changing its version.
Delete the previous version's `public/vendor/` directory in the same change:
the site loads only the version `SELF_HOSTED_WASM_PATH` names. Its files leave
the bucket on the next upload run with `AWS_S3_PRUNE=true`, which removes
objects the build no longer contains after a successful upload
([deployment](docs/deployment.md)).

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

An older browser receives the same files: nothing is lowered, polyfilled or
prefixed for it, and it is shown no notice. Compared with Vite's default target
(Chrome and Edge 111, Firefox 114, Safari 16.4), the build of 2026-11-26
differed only in CSS: no `-webkit-` prefixes for `backdrop-filter` and
`text-decoration`, and no fallback for `light-dark()` colours. An older
browser may draw those styles wrongly, and code added later may not run in it
at all.

## Android and iOS

`android/` and `ios/` are Capacitor 8 projects. On November 27, the Android
debug and unsigned release APKs built for API 37. Keyboard resizing and status
bar behavior were checked on an Android 16 emulator. Android 17 permission
grant and denial, LAN access, and TURN fallback still need device testing.
An earlier iOS 27 simulator build launched with Xcode 27.2. Native publication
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

[Run the two-store discovery trial](https://p2party.com/blind-chat/demo/). The [experimental module and reproducible build](https://github.com/p2party/p2party-js/tree/aaa74c2138b2a477d894335577c251947f485051/examples/browser-rendezvous) load on demand. The browser loads the two-store trial and reuses the integrity-checked room WASM. The two ephemeral stores stay inside the tab. The **Create a room** dialog links to blind chat. The setup page also links to the one-device demonstration.

Room admission and new wallet operations read [the release policy](src/content/crypto-policy.json). Wallet backup decoding remains independent of retirement, and the Hazel validator determines which payments it accepts at each height. [Protocol, limitations and references](https://p2party.com/protocol/#retiring-cryptographic-algorithms)
