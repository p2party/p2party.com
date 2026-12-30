# Web client changelog

## December 30 · Room controls and delivery

- Move from the temporary Rooms patch to the published Rooms 0.1.10, Crypto 0.1.5, Session 0.1.2 and Net 0.1.2 releases. Rebuild both discovery modules against the same WebAssembly and pin the installed Rooms files.

- Choose **Save and close** in a supported room after opting into device storage. Check how long a saved room has left, forget one room, or clear all return keys. **Leave and clear** asks for confirmation.
- Hosts can close invitations without removing members. Check the report for any entry method that could not be closed. An admission already signed can still finish.
- Compare room words in person using a locally generated QR code. Mark a comparison for this session and undo it if needed.
- Text drafts survive browsing the site in the same tab. Sending from older messages returns to the latest page. Delivery details distinguish live receipts from stored copies and pending recipients.
- File batches show progress and individual errors. Retry an unconfirmed file while the same members are present. A retry can create a duplicate.
- Load saved attachments a page at a time and respect offline storage retry delays.

## December 24 · Room navigation and invitation QR codes

- Browsing p2party in the same tab keeps the room connected. Use Back or **Rooms** to return, even while waiting for the first guest. **Leave room** clears the local return key and room history.
- **Show QR code** in **Invite someone** opens the code in its own view so the entire square and **Hide QR code** fit on screen.
- Each open room gets its own unread count and local alerts. Select the count to jump to the first unread text. Replying or choosing **Mark as read** clears it locally. Browsing away stops active or pending microphone and camera capture.

## December 23 · Offline texts, room alerts and smaller QR codes

- Hosted rooms can send a signed, encrypted text to a previously connected member while everyone else is offline. **Stored for pickup** means both validators accepted the outstanding copies. **Delivered** requires separate live receipts.
- Verified pickup and live delivery receipts trigger deletion. Reachable validators remove the encrypted body immediately. Other copies can clear on retry or expire up to 24 hours after storage. A small marker prevents replay until the original expiry. The shared operator can link the requesting IP to the deleted copy.
- Volunteering to relay copies and remembering rooms after closing a tab are separate opt-ins. Volunteer copies clear on the next public sync after deletion or at expiry.
- Added unread counts and optional local notifications, with a choice of generic Web Push alerts when the app is closed. Push needs operator configuration and can reveal the receiving subscription to the relay.
- Packed invitation bytes into shorter fragments while retaining the legacy reader. Six fresh invitation links shrank from 816 to 400 characters. Manual exchanges use smaller QR frames. Physical camera checks are still pending.
- The site applies `vendor/rooms-0.1.9-offline.patch` to the installed Rooms package during `npm ci`. The registry release is unchanged. The two field notes, privacy and service terms, room guides, and support instructions describe this build.

## December 10 · One room page and shorter invitations

Creating, joining and using a room now share `/r/`. The redundant `/rooms/` page is removed, with no redirect or duplicate entry flow. Account backup and restore open from the same room layout, which owns one set of dialogs for both menus and direct account links.

Shared invitations now use `/r/#invite=…`. Only the URL prefix changes: the signed invitation and its validation remain the SDK's. Paste, QR, tab reloads and native links use the same conversion. The fragment still never reaches the website.

Room routing and guide names, account actions, modal layout, native wallet URLs and call-offer decisions each have one implementation. Obsolete SDK feature guards and unused legacy layout and attachment components were removed.

## December 9 · One palette, who sees what, and words to check a key

Every surface is now white in the light theme and black in the dark one: the page, the sidebar and its drawer, the room header, the message input and its waiting state, the messages, the install bar, and the panels on the landing, protocol and explorer pages. The grey page behind the room on wide screens, the off-white sidebar and the grey input are gone. Panels that were set apart by a tint are set apart by a border. While a room waits for its guest, the input has a dashed border instead of a grey fill.

A room's sidebar lists, under **Server**, what each server it uses can see: the site, the introduction servers, the signaling service, the address lookup and the relay, and what the other members can see. Each line names the most the protocol lets that party see, for the servers this room's settings use. The list stays closed until opened, and the saved offline client does not show it.

Each other member in the sidebar and the room menu has a fingerprint button. It opens eight words worked out from the room and both people's identity keys, the same eight on both screens. Say them aloud, or read them over another channel: matching words mean no one swapped a key between you. The words do not change when a connection certificate rotates, and a call or recording is not checked by them. The panel is closed until you open it.

The saved offline client can show a room code and a guest's reply as short QR frames that repeat until the other device scans them. Scanning is optional, opens inline, and fills the same code field as pasting; the room still checks each invitation cryptographically. The host's room-code QR is offered only in the saved client, where a guest can scan it without a server. Copy and paste still work, and the hosted link entry is unchanged.

## December 9 · Rooms open offline

The site now keeps copies of its own public pages and files, so a room page opens when the device has no connection or the site's server is slow to answer. It keeps nothing that depends on you: no room address, message or file, and nothing from the wallet. Nothing it keeps leaves your device, and a new version of the site replaces the copies of the old one. A first visit downloads about 0.4 MB to start, and about 1.5 MB more afterwards unless your browser asks to save data.

## December 9 · Install p2party as an app

On a phone or tablet, the site now offers to install itself. Chrome on Android shows a bar that opens its own install dialog. Safari on an iPhone or iPad shows a bar that opens the steps: **Share**, **Add to Home Screen**, **Add**. Turning the bar down keeps it away for 30 days, recorded only in your browser’s local storage. A small service worker, which keeps no cache and stores nothing, lets browsers install the site and shows a short page when the device is offline. The wallet is left alone.

The favicon is now the cat on the orange tile of the app icon. Google Search shows ICO and PNG favicons rather than SVG, so the site also links `/favicon.ico` and `/apple-touch-icon.png`.

## December 9 · Host reloads and live media

Guests can reconnect when the host refreshes even if their only link was to the host. Refreshing a second time during recovery keeps the seat. A room whose permissions were cleared still contacts nobody. Blind introductions start gathering connection candidates earlier where no public address lookup is required. The in-tab demo loads separately from the live discovery code; both reuse the site's verified WASM.

Encrypted call data no longer uses the padding reserved for text and file cells, so packet sizes and timing are visible. A brief disconnect preserves listening preferences. File delivery can start for each reachable recipient without waiting for another recipient.

## December 8 · Incoming room calls

When a member shares a camera or microphone, peers see Watch or Listen. Accepting plays only that member’s selected medium and leaves local capture off. The call panel follows the room’s light or dark theme, and the message input aligns with the room header.

On phones, **Watch** and **Listen** sit together with camera and speaker icons. A filled button shows which stream you have selected. In chat, Return adds a new line and Send posts the draft. Longer drafts expand above the keyboard and scroll inside the text box. When you are hosting alone, the header reads **You are the host**.

## December 8 · Room addresses and manual entry

The room header, sidebar and mobile menu follow the device’s light or dark theme. On the room entry page, Create comes first and the room words and PIN are directly below it. An invitation link opens its own join screen. Each active room has an address, including rooms opened by words. While a reusable invitation is available you can copy the address bar to invite someone. After revocation, the address identifies the room only in its original tab.

## December 8 · Room entry

The homepage links to the room entry page and the existing identity controls. Hosts see their room words and PIN. Reusable invitations survive a guest refresh before admission, and guests can try another entry method during a slow join.

## December 8 · Room calls and faster guest reloads

Rooms now offer microphone and camera controls, a camera grid with self-view, microphone activity and peer playback counts. Incoming audio and video can be switched off locally by participant or room. The host can copy the link from the address bar. New rooms also offer words and a PIN by default.

Adaptive call quality gives speech priority on a congested connection. Compatible peers use Opus and VP8 with a separate encryption key for each recipient. A forwarded call continues over the padded room channel. You can turn off adaptive call quality in settings for rooms you open next.

The call gallery scrolls when the tiles outgrow the room. Open the whole gallery in full screen, or minimize it to chat while the microphone, camera and incoming audio keep running. Restore returns to the same call.

Fast guest reconnection lets a returning browser try the named signaling server early. A physical iPhone guest received a message 3.09 seconds after reloading. During a separate cellular-to-Wi-Fi switch, the participant confirmed that audio and video resumed automatically. [Field note](/blog/a-room-call-from-cellular-to-wifi/)

A two-person room now uses the existing signed standby authority when its host closes the peer transport. A host that reloads verifies the successor’s invitation and can exchange messages again. In four desktop trials using public signaling servers, first delivery took 2.24 to 3.43 seconds. [SDK measurements](https://github.com/p2party/p2party-js/blob/43010a6/docs/benchmarks.md)

## December 7 · Returning to a room on a phone

Opening a shared URL takes the recipient to **Join**. The host shares it with **Copy link**. A tab that wakes from the background checks whether the existing link can still carry a reply. The original host remains available for a returning member during the recovery grace period.

## December 7 · Rooms recover through their peers

The room shows which connections are still working. Members can keep messaging reachable peers while another reconnects, and can queue text when every path is down. A message shows as delivered once its recipients confirm receipt. Members who share a second room can use that connection to exchange fresh ICE information. An eligible operator relay can help restore a direct path and can carry encrypted content if the direct attempts fail. [Recovery and file tests](https://p2party.com/blog/the-packages-are-on-npm/#recovering-a-room-through-another-shared-room)

## December 7 · The site uses the published SDK packages

Rooms and account recovery now use the scoped SDK packages. The wallet uses the same wallet and ledger-client packages available to other applications. Each SDK package has its own version and release checksum. [Developer guide](/developers/)

A received attachment now keeps a readable copy after the SDK removes its temporary transfer file. The two-room browser regression downloads four files, including two with the same name and different contents, and checks their SHA-512 digests across three profiles.

Rooms show one notification at a time above the conversation. Ordinary notices disappear after eight seconds and can be dismissed sooner. Showing or clearing a notice preserves the visible message and scroll position. When you take over hosting, your device says “Hosting transferred automatically to you.”

## December 6 · The ledger network is called the testnet

- **One name.** The ledger experiment is no longer called Hazel (earlier Testnet 1). The pages, guides, status list, wallet, explorer, protocol walkthrough, privacy policy and terms now say "the testnet": the explorer's network is **Testnet**, the home section is "The testnet, a ledger experiment" and the token page is "P2PARTY on the testnet". The network itself is unchanged: its genesis, chain IDs, receipts, backups and receive requests are as before.
- **Links keep their addresses.** `guideHeadingId` maps the renamed headings to the fragments already published: `/protocol/#what-hazel-still-needs`, `/protocol/#testnet-1-upgrade-at-height-4` and `/developers/#sign-an-upgraded-testnet-1-payment`. `tests/prerenderedSite.test.ts` now checks the first one too.
- **Not renamed.** The `network` value in `vendor/rendezvous-pilot.json` copies the manifest p2party-server deploys, and changes with it. `wallet/format.mjs`, `wallet/snapshot.mjs` and the shared `wallet/browser` modules keep the old name in a few error messages for now; another change is moving them.
- **History too.** Past changelog entries, field notes and `docs/validation-history.md` use the new name. Two passages keep it because the name is their subject: the 30 November bullet that named the network, and field note 13's paragraph on where the name came from. `guideHeadingId` keeps the published fragment of the renamed 30 November changelog heading.

## December 6 · Words and PIN fold away; Join room waits for the page

- **The words section folds.** `RoomWords` is a `<details>` that starts closed. Its summary is one line, "Words and PIN" and the state: On, Off, Waiting for members, or Stopped working. Opening it shows the words and PIN first, then the switch and its line of who is seen: above the messages it shares the room status region's height budget (`max-h-[25%]`), and in the first version the PIN fell below that region's fold. It aligns with the room's notices there (`.room-status > .room-words`). The browser keeps it open or closed. It was about 136 px tall on a 390 by 700 screen, above the messages. The summary shares the site's existing summary style. Tests: `tests/roomWords.test.tsx` (it starts closed; the line names each state). `e2e/one-room.mjs` opens it before reading the words (`wordsSection`).
- **Join room waits for hydration** (`useHydrated`, as the other pre-rendered forms do). A press before the script ran submitted the form natively, reloaded `/rooms/?` and lost the words. The production test hit it twice in six desktop runs, and once in three on the iPhone. A disabled submit button also blocks the Enter key's implicit submission. Test: `tests/roomEntry.test.tsx`.

## December 6 · One room

**Breaking.** There is one kind of room, kept by its members, and the words-and-PIN rooms our signaling server kept (signaling protocol 7) are retired with no compatibility path. Needs SDK 0.24.0 (`p2party/room`) and p2party-server 0.13.0 with signaling protocol 8. Not deployed: it waits for a run on a phone on mobile data, and for the signed server directory to list a signaling server under the key of the operator that runs the introduction stores, without which the link's backup way finds no server. [Field note 27](https://p2party.com/blog/one-room-and-the-ways-into-it/)

- **The room comes from the SDK** (31c5c2c). The site's copy of the room protocol and transport, 45 modules under `src/lib` and their tests, is deleted. `src/lib/roomEnvironment.ts` configures the SDK's room once per entry point, and `src/lib/siteServers.ts` is the one build-time server configuration (`VITE_INVITE_ORIGIN`, `VITE_SERVER_DIRECTORY`, `VITE_INTRODUCTION_STORES`). The signed directory's entries ship in `src/content/server-directory.json`. Problems are worded by the SDK's `describeProblem` plus the site's own refusals.
- **The rooms our server kept are retired** (5fe77e7). Their hooks, storage, worker, invitation and PIN dialogs, QR, address book, blacklist, diagnostics, pending transfers, saved-rooms list and live-stack e2e runners are deleted, with the npm `e2e` script. Old links (`/r#v5.`, `#v4.`, `/r/#local.`, `/rooms/#name-v3=`) show the older-format notice and make no request beyond the static page (`e2e/retired-group-links.mjs`), and `forgetRetiredRooms` removes their saved keys at startup. A browser that had saved such rooms says so once on **Your rooms**, and the agreements those rooms recorded no longer count: the site asks again, under a new key. **Create a room** is the only way to start a room.
- **Three ways in** (aefa5ba). A link joins through `joinByLink`: the private introduction first, then, after about 6 s or at once if it fails, the link's backup way in at the signaling server of the operator that runs the link's stores; the first to admit wins, and each step shows as the progress line. Create has a switch, **Let people join with words and a PIN**, off by default, with the line "Our server will see you and anyone who joins that way." (the owner's wording, plan 08). When it is on, the room shows the generated words and PIN beside its link. The `/rooms` form opens the same room page through `enterThroughDoor`. Every member sees the switch: the coordinator can turn it on or off; anyone else can turn it off while it is on, and otherwise reads that only the person managing invitations can turn it on. Where the link uses introduction operators chosen in Settings, the switch adds that the words are held at our signaling server.
- **Retries stay in the page** (6376210). A failed attempt closes its room and the next one opens another as the same identity; the page no longer reads that close as the member leaving. A guest whose link was cut as it was added or seated now comes back. The SDK's problems for the ways in through our server are worded once in `src/lib/roomFailure.ts`, with no "door" in any phrase the page shows.
- **The discovery module's WASM is back** (179f3e5): a reloaded member needs it to find its way back to its seat.
- **One reader per ciphertext** (SDK). Every text and file is sealed separately for each recipient. [Field note 28](https://p2party.com/blog/one-reader-per-ciphertext/)
- **Review fixes.** `npm run upload` first runs `scripts/serverDirectory.mjs --check`, which also fails when no signaling server is listed under the operator key of the hosted introduction stores; `e2e/one-room-stack.sh` runs signaling and the stores as two servers under one key, as production will. The words switch shows to every member: the person managing invitations can turn it on, anyone can turn it off, and others see why they cannot turn it on. A join that has stopped says what to do ("Nobody let you in. Check the words and PIN, then try again.") and never that it keeps trying; the words in `src/lib/roomFailure.ts` are the only wording. A reload during a join by words comes back as the same identity, and joining another room from a room asks first, then leaves properly. Saved rooms of the retired kind are named once on **Your rooms**, and consent to an introduction server moves to its own key. The room option types and origin checks come from `p2party/room`; the 21 unreferenced SDK tarballs are gone; `scripts/vendorSdk.mjs` writes formatted JSON. The developers example takes our signaling server from the bundled directory and runs in `e2e/developers-example.mjs`. The README, security, self-hosting and privacy pages drop named rooms and safety numbers.
- **SDK 0.24.0-room.6.** Links begin `#p2party-group-blind-v5.` and reload records use `p2party.groupReload.v4`, both from the SDK's constants. The SDK keeps the one list of retired links and records: `isRetiredRoomLink` replaces the site's `retiredRoomLink` and its pattern, and `forgetRetiredHandoffs` the site's tab-key cleanup; a tab reloaded out of an earlier room now opens the older-format notice. `peerInviteFragment` and `privateGroupInviteFragment` take the room page's path, so `signedForm` is gone. Every problem and step is shown in the SDK's words (`connectionProblemWords`, `roomStepWords`); the site's `plainer` table and `problemWords` are deleted, and only its end sentences remain, for which the SDK has none. A returning member is answered without waiting for a live link: the SDK proves the member's key before seating it. `scripts/serverDirectory.mjs` takes the door protocol from the SDK (`DOOR_PROTOCOL_VERSION`).
- **SDK 0.24.0-room.7.** A link's backup way in is looked for once in the whole signed directory, so it is found when the stores and the signaling server are two servers, as in production; on the two-server stack the guest never knocked before. The SDK's main entry keeps only the identity, its backup, the purges, their errors and `VERSION`: its signaling-protocol-7 Redux store, signaling, WebRTC and named-room functions are removed, and its script bundle (`index.min.js`) goes from 669,097 to 54,943 bytes (204,525 to 20,039 compressed). **Purge all data** closes the page's room before the purge (`flushSync(closePeerRoom)` in `usePurge`), as the SDK's `purge()` now also deletes the rooms' files; the membership receipt, its warning tone and the server-acknowledgement lines are deleted, as the SDK no longer returns one, and the purge report says only what the SDK deletes. The reload record no longer sets `namedRoom`. An `AdmissionEnded` shows its own words (`link`, `retired`, `introduction-ended`), tested. `scripts/vendorSdk.mjs` runs `npm install` itself when a release changes its dependencies; this one drops `@reduxjs/toolkit`. `e2e/one-room.mjs` gains a purge case: the room closes, and no file, database record or tab record is left. On the two-server stack in Chromium (390 by 700 / 1366 by 800), from **Join** until the composer is enabled: a link through the stores 8,232 / 7,900 ms, with the stores blocked 2,398 / 2,505 ms, words and a PIN 1,159 / 1,161 ms, a reload during a words join 49,219 / 49,198 ms (with a 4 s hold); the developers example 1,232 ms.
- **Security review of 6 December.** The relay rule in the privacy policy (section 3.3), on the protocol page, on the roadmap and in field note 27 now says what SDK 0.24.0-room.7 does, in one wording. A link that may not use a relay is closed when the browser sees a relay at either end, or an address an operator publishes as its relay's; the rule that also closed a link whose path the browser could not explain is gone from the SDK, and the copy no longer claims it. Publishing relay addresses is built (`roles.relay.addresses`, server 0.13.0), not planned. A member who has not contacted a door's operator never asks it for a relay or an address lookup; a malicious member it links to directly can still run its own end through a relay to show its address to the relay's operator, which the browser cannot see, and a limit per grant on the relay server is the later safeguard. The self-hosting guide names `P2PARTY_RELAY_ADDRESSES`. A join kept across a reload, by a link or by words, now checks the permissions it was kept under, as a restored room did: after a purge it contacts nobody and says so, and a record without them is refused too (`usePeerRoomSession.tsx`). `tests/memberInvitationConsent.test.mjs` (formerly `.browser.mjs`, run by hand) is part of `npm test`, against the site `tests/support/site.ts` builds. Its reload step seeded a record without a room-format version, which the SDK drops unread, so it tested nothing; it now leaves each kind of record through the SDK's `GroupReload`, a room's with a founder's real checkpoint (`tests/support/consentPage.ts`), and also counts WebSockets. `docs/deployment.md` says why a rollback of the site after the cutover leaves identities unreadable.
- **SDK 0.24.0-room.8.** Joins by link finish before the backup way is tried. The coordinator tells a guest it is in as soon as the room has certified it, and prepares a room of two's standby after that, once the guest's consent to direct links is stored; the guest's admission work for a free introduction runs in a Web Worker made from a `blob:` URL while the introduction module loads; with `useStun: "auto"`, as the site sets it, each side looks at its own candidates while the two browsers meet (`DynamicGroup.scout()`), and the room's link takes that look for 30 s. After a reload, the coordinator of a room of two comes back as a member and the other member coordinates. The site needed no code change: nothing stands in for a room, so no stub needed `scout()`, and `BlindPeerChat` passes no `loading` to `connectBlindPeer`, which is now optional. The production Content-Security-Policy already allows the worker: `worker-src 'self' blob:`, set by the Cloudflare rule in p2party-server `deploy/terraform/p2party_frontend_headers.tf`, the line in `docs/deployment.md`, and the header p2party.com and p2party.com/r/ served on 6 December. Under that header, from a local server, a guest joined by link in Chromium, its admission worker started from a `blob:` URL and answered, and no violation was reported; with `blob:` removed from `worker-src`, Chromium refused the first `blob:` worker and the room could not be created. The SDK's measurement (its `docs/one-room.md`, this site's build in Chromium at 390 by 700): **Join** to the composer through the stores took 3,691 ms on average over five joins, with the backup way contacted in none (room.7: 6,971 ms, contacted in 5 of 6). On the two-server stack against p2party-server `25c906c` in Chromium (390 by 700 / 1366 by 800), from **Join** until the composer is enabled: a link through the stores 3,844 / 4,576 ms, with the stores blocked 2,332 / 2,328 ms, words and a PIN 1,098 / 1,108 ms, a reload during a words join 49,160 / 49,059 ms (with a 4 s hold); the developers example 1,350 ms. `e2e/one-room.mjs` gains a case for the reload of a coordinator of a room of two: its page says "Hosting transferred automatically", texts go both ways once neither page says "Reconnecting…", and a third browser joins by the same link. In one run at 390 by 700 the reloaded page was back in the room between 6.9 and 7.9 s after the reload, and the third browser joined in 6,333 ms. A draft typed in the composer while that page said "Reconnecting…" was gone once it reconnected. The protocol page, the roadmap and the public changelog give these times and say that our signaling server did not see the newcomer in those joins; the protocol page says that a coordinator of a room of two who reloads comes back as a member, and the developers page that the SDK's `blob:` workers need `worker-src blob:`. `docs/validation-history.md` records the run.
- **Dependencies.** Updated within their majors with npm 12.2.3, and the lockfile regenerated: `@aws-sdk/client-s3` 3.1185.0, `@capacitor/filesystem` 8.1.6, `@playwright/test` and `playwright` 1.65.2 (with their Chromium), `globals` 17.15.0, `jose` 6.3.0, `mermaid` 12.4.1, `prettier` 3.10.2 (which reformats nothing), `vite` 8.4.1. `framer-motion` is removed: no file of the site imported it, and the built site is byte-identical without it (all 242 files of `dist` compared by SHA-512); `tests/builtAssets.test.ts` no longer looks for it. TypeScript stays at 6.0.3 beside the 7.0.2 that typechecks: as the only TypeScript, 7.0.2 typechecks the site, but typescript-eslint 8.74.0 refuses it ("typescript-eslint does not support TS 7.0") and the tests that use the compiler API fail (`ts.ScriptTarget` is undefined: 7.0.2 has no JavaScript API).
- **The Capacitor CLI's `tar`.** `@capacitor/cli` 9.1.0, the newest, asks for `tar` ^7.5.3, and `npm audit` reported two high advisories that only `tar` 8 fixes ([GHSA-25mm-r35j-6hgm](https://github.com/advisories/GHSA-25mm-r35j-6hgm), [GHSA-mhqm-9wj8-w7r4](https://github.com/advisories/GHSA-mhqm-9wj8-w7r4)). An `overrides` entry gives the CLI `tar` ^8.1.3; `npm audit` now finds 0 vulnerabilities. The CLI calls only `require("tar").extract({ file, cwd })`, which `tar` 8 keeps: the CLI's own `extractTemplate` unpacked all five of its templates, and `npx cap sync` copied the site into both apps and changed no tracked file. The CLI is a build tool and ships in neither the site nor the apps. Drop the override when a Capacitor CLI release accepts `tar` 8.
- **Capacitor 9.** The native apps move to Capacitor 9 (`cap migrate` with npm 12.2.3): core, CLI, Android and iOS 9.1.0; App, Status Bar and Screen Orientation 9.0.2; Filesystem 9.0.0. `@capawesome-team/capacitor-file-opener` stays at 8.1.1, its newest release, whose peer range (`@capacitor/core >=8.0.0`) accepts 9. Android: Cordova support is optional in Capacitor 9 and the app has no Cordova plugin, so the `capacitor-cordova-android-plugins` project and its `flatDir` repositories are gone; `MainActivity` calls `EdgeToEdge.enable`; release builds shrink with R8 (`minifyEnabled true`), as the template does (no release APK was built here). The template drops `targetSdkVersion` from `defaultConfig`, which leaves the target to AGP's default, the compile SDK; the app sets it explicitly (`targetSdk = rootProject.ext.targetSdkVersion`, API 37), and `tests/nativeBuild.test.ts` requires that line and a target no lower than the compile SDK. iOS: a SwiftUI `App` (`App.swift`, `CapacitorView.swift`) owns the one scene and forwards URL opens and universal links to `SceneDelegateProxy`; `AppDelegate` keeps no window and forwards orientation to `ApplicationDelegateProxy`, so `@capacitor/screen-orientation`'s lock still holds; `SceneDelegate` is empty; `Main.storyboard`, `UIMainStoryboardFile` and the scene configurations in `Info.plist` are removed; the `CapacitorCordova` pod is dropped. Both native builds refused every bundle since a56f7a6 (4 December), because the discovery module's own WASM path (`/vendor/p2party-0.20.0/`) counted as a second SDK; the Gradle and Xcode checks now set that one pinned path aside, and `tests/nativeBuild.test.ts` covers both. `./gradlew assembleDebug` (JDK 21) built a 29,618,423-byte debug APK; the unsigned simulator build succeeded with Xcode 27.2, and on an iOS 27.0 simulator (iPhone 17) the app showed the home page with the status bar in the page's colours.
- **SDK 0.24.0.** The release replaces 0.24.0-room.8, vendored with `scripts/vendorSdk.mjs` (tarball SHA-512 `507eeac8…9714d6`; browser bundle `sha512-sdIr5tO3…L+QncQ==`, the digest of https://cdn.p2party.com/@0.24.0/p2party.min.js; WASM unchanged). The script now lays out `src/protocol/wasm.ts` with prettier as it does the JSON files: with the shorter version the WASM path fits on one line, and `format:check` failed after the script ran. Its JavaScript differs from room.8's only in the version string, which the site checked by comparing the two tarballs. The site's links into the `v0.24.0` tag (35, to the SDK's documents and sources) name files and headings that exist there, and the release page, its tarball and `CHANGELOG.md` at the tag resolve. The protocol page, the roadmap, the developers page and the deployment guide name 0.24.0 where they named a release candidate. On the two-server stack against p2party-server `25c906c`, every scenario passed in Chromium at 390 by 700 and 1366 by 800, with the developers example. The Android debug APK (29,888,941 bytes, target API 37) and the unsigned iOS simulator build succeeded on a `build:native` copy; the app showed its home page on an iOS 27.0 simulator; and `e2e/native-csp-webkit.swift` under `capacitor://localhost` opened the room dialog and finished the local crypto proof with no violation or page error.
- **Public copy.** The protocol page describes the one room, its three ways in, who sees what on each, the relay of a door's operator and its known limit, and what signaling server 0.13.0 keeps. The roadmap marks the one room ready, not deployed; the status list drops words-and-PIN rooms and the fixed sending rhythm. The privacy policy, the terms, the home page, the protocol walkthrough and the developers page and its example follow. Field notes 27 and 28.
- **The door operator's address lookup** (SDK 0.24.1, vendored with `scripts/vendorSdk.mjs`: tarball SHA-512 `8874a9b1…10dd32bb`, browser bundle `sha512-YDIwCY1p…lQGvQ==`, WASM unchanged). Found by the phone test on production right after the deploy: joining by words and a PIN failed 4 times in 4 from an iPhone on 5G (`research/reports/2026-12-06-phone-gate-production/`). The words form now adds "a VPN may not hide it", as a link's Join screen does for its lookup. A guest by words and a PIN, or by a link's backup way in, and the member keeping the door may use the address lookup of the operator whose door it reached, when it is the lookup the visitor agreed to: `usePeerRoomSession` gives the room `confirmContactedLookup`, which returns the SDK's `consentedLookupUrls` for the `afterIntroduction` consent, under the one permission check the introduction's lookup also uses. Before, every room link of such a guest named no ICE server, and a phone on mobile data never reached a computer behind a home router. The bundled directory now keeps each operator's signed name, which that match needs (`scripts/serverDirectory.mjs`, refreshed with `--write`; `--check` passes). The privacy policy (section 3), the protocol page and the self-hosting guide say when the lookup is used. `e2e/one-room.mjs` checks that every room link on both doors, the guest's and the maker's, names the operator's lookup.

Measured on local services in Chromium at 390 by 700, from **Join**, or from the reload, until the composer is enabled. With SDK 0.24.0 on the two-server stack: a link through the stores 3,996 ms (the SDK's own five joins, on the candidate whose code 0.24.0 is: 3,691 ms on average, none knocking at the backup way); a link with the stores blocked, through the backup way, 2,340 ms; words and a PIN 1,092 ms; the coordinator of a room of two back in the room 7,150 ms after a reload, and a newcomer in by the same link 3,325 ms after that. With SDK 0.24.0-room.5: a reload back to the same seat 1,299 to 1,649 ms; a guest whose link was cut as it was added was back in its seat 2,176 ms after the cut, and one cut as it was seated 13,131 ms after. Not measured on a phone or on the hosted servers.

## December 6 · Signaling server 0.12.2: relay grants counted by address

The SDK 0.23.0 row of `releases.json` now reads server 0.11.0 to 0.12.2. That release, live since 6 December at about 11:00 EET, closes a way to take the hosted relay's whole capacity over the public grant path (`/service/relay-grant`): an account is a signing key, a fresh key is free, and the only limit was four grants an hour per account, so in a local test thirteen keys from one address took all 50 grants, each relaying for 15 minutes. Every grant the relay issues, to accounts, seats and signaling sockets, now also counts against the client's address: 4 an hour for an IPv4 address or IPv6 /64, and 8 for its /24 or /48. The counts live only in the issuing process's memory; no grant row holds an address. The signaling host's Caddy passes the client's address to the relay host in `X-Real-IP`, which the relay host trusts only from the signaling host, and a Caddy reload closes open signaling WebSockets ten minutes later instead of at once. Found by a security review of 6 December. Checked on production: `/health` reports 0.12.2, the proxy and relay settings are in place, and one real grant was issued in 242 ms and returned. The signaling protocol is unchanged. [Release 0.12.2](https://github.com/p2party/p2party-server/releases/tag/v0.12.2)

- **Protocol:** the relay paragraph says every grant, whichever account, seat or door asks, counts against its address since server 0.12.2, in memory only.
- **Privacy policy, section 7, Data Retention:** every grant counts for an hour toward the limit of the address that asked and of its /24 or /48; those counts are held only in memory, and no stored grant record holds an address.
- **Run a p2party server:** the relay must see the client's address: the front end overwrites `X-Real-IP`, and the server trusts it with `TRUST_LOCAL_PROXY=true` or `TRUSTED_PROXY_ADDRESSES`; otherwise every visitor shares the front end's budget.
- **Roadmap and status:** shipped, relay grants counted by address.
- **Field note 29,** [Counting relay grants by address](https://p2party.com/blog/counting-relay-grants-by-address/): the problem, why accounts alone could not limit it, what is counted and what is not stored, what it costs people behind one carrier address, and what was checked.

## December 6 · The room's cat stays still

The cat behind a room's messages was sized from the message area, whose height changes with every line in the message box, notice and panel. Each change moved it, and a resize made WebKit redraw the image, which showed as a flicker on iPhones. It now sits behind the whole room, on its own layer (`RoomPage.tsx`, `site.css`). Measured on production at 390 by 700 in WebKit: before, it moved on each of four composer lines and shrank at the fourth; after, it kept one position and size through four lines and three incoming messages. `e2e/named-room.mjs` finds the message log by its place in the transcript instead of next to the cat.

## December 5 · Signaling server 0.12.1: TLS 1.3 and the post-quantum hybrid

The site names signaling server 0.12.1 as the release it connects to (`releases.json`). That release, live since 5 December (23:50 to 00:20 EET), makes signaling.p2party.com, validator-1.p2party.com and validator-2.p2party.com accept TLS 1.3 only and one key exchange, X25519MLKEM768, with ECDSA P-384 certificates; turn.p2party.com:443 accepts TLS 1.3 only, with classical X25519 until its host has OpenSSL 3.5. The change responds to the NSA's call of 2 December for an immediate transition to post-quantum cryptography ([NSA](https://www.nsa.gov/Press-Room/Press-Releases-Statements/Press-Release-View/Article/4662430/nsa-advises-immediate-transition-to-post-quantum-cryptography-to-protect-nation/)), the joint statement on transition to post-quantum cryptography the same day ([statement](https://openai.com/index/joint-statement-post-quantum-cryptography/)) and Anthropic and OpenAI's statement of 5 December on recent advances in cryptography ([statement](https://www.anthropic.com/news/joint-statement-cryptography)). The signaling protocol is unchanged, and the site's own Cloudflare edge is unchanged: the Terraform setting that would require TLS 1.3 there is written in the server repository and not applied. [Release 0.12.1](https://github.com/p2party/p2party-server/releases/tag/v0.12.1)

- **Protocol:** a new section, Connections to our servers, with what the hosts accept, what stays classical and which clients connect. The limits paragraph reads "since server 0.12.0".
- **Security:** a threat-model row, "A quantum computer later: connections to our servers": recorded traffic is protected by the hybrid, server authentication is still classical, and TURN over TLS uses X25519.
- **Run a p2party server:** the hosted TLS policy, a Caddy snippet that serves the same (`key_type p384`, `protocols tls1.3`, `curves x25519mlkem768`), which clients connect, and TURN over TLS. The setup example and the retention defaults name server 0.12.1; the server's 0.12.1 documents state the same defaults as 0.10.1.
- **Developers:** from Node, use 24.8 or later built on OpenSSL 3.5, or Bun; Node 22 and older cannot reach the hosted servers or the testnet endpoint.
- **Roadmap and status:** shipped, the hybrid required on the hosted servers; planned, post-quantum certificates once Let's Encrypt issues them, the relay host on Ubuntu 26.04 and TLS 1.3 at the website's edge. A status line on the developers page links the field note.
- **Privacy policy, section 9, Data Security:** browsers reach the signaling service and the stores with TLS 1.3 and the hybrid, under classical P-384 certificates; TURN over TLS uses X25519.
- **Field note 26,** [Post-quantum TLS on our servers](https://p2party.com/blog/post-quantum-tls-on-our-servers/): why now, what was asked, the Ed25519 refusals measured in Chromium, Firefox, WebKit and curl, who is locked out, what stays classical and what is not verified.

## December 5 · A join that breaks at the last step returns to its seat

**Breaking: room format 6.** Rooms and links made before this release are retired. Links now begin `#p2party-group-blind-v4.`; a `v3` link and a version 5 hand-carried invitation show the older-format notice, and a reload checkpoint from an earlier room does not restore. The site’s copy of the room changes; the SDK’s copy needs the same change before the site takes the room from it.

A room cannot know that a guest received its admission. Until now the guest was a voting member from the moment the room certified the addition, so a link that dropped just then left a room of two with a member that did not know it was one: the room could neither retire that seat nor admit anyone, and the guest’s next try arrived as a stranger. Three things change.

- **Added, then seated.** An `add` certificate now lists the newcomer under `arriving`. It votes on nothing, counts toward no majority and receives no messages. When it installs that certificate it signs the room’s head and sends the proof to the coordinator, and the members certify a new change, `seat`. A seat nobody took blocks nothing, and the coordinator retires it 15 minutes after the addition by an ordinary certified removal that needs no observed disconnect and no Leave vote. A seat whose member proved it is kept on an involuntary disconnect, as before. A paused member returns straight to its seat.
- **One identity per invitation.** The automatic second try, **Try again** and a reload within 15 minutes join as the identity the tab first used, with the name it gave. It is kept where the reload handoff already keeps room keys; a join not yet seen through is saved as a second kind of handoff.
- **Returning to a seat.** A coordinator that receives a newcomer’s answer from an identity that already holds a seat sends the certified history again with nothing new to grant. The guest proves its seat if it was arriving, or is a member again if the room had seated it.

`tests/dynamicGroup.browser.mjs --seats` cuts the link after the addition, after the guest’s proof and after the seat, in rooms of two and three. `e2e/peer-room-retry.mjs` does the same on the room page: the guest’s first link brings everything 400 ms late and is cut once the host’s member list shows the addition, or the seat, and the guest must come in without a tap. It also checks that a third person is admitted past a seat nobody took and that someone who leaves and comes back is a new member. Every join now takes one more certified change and one more round trip. Not verified on a phone.

**The same files until Join.** Every visit to `/r/` and `/rooms/` now fetches the peer room’s code once the page is idle: 8 more scripts on `/r/`, 296 KB or about 86 KB with Brotli, and 10 on `/rooms/`, about 94 KB. Until **Join**, a room link asks the website for the same files as `/r/` alone or a saved words-and-PIN room’s address, which `e2e/peer-room-retry.mjs` checks in Chromium and WebKit. After **Join** the kinds differ, and the privacy policy now says so: measured through a logging proxy in both browsers, a room link then fetches six scripts and an older copy of the crypto module, from SDK 0.20.0, that a words-and-PIN room does not, and a words-and-PIN room, which opens on `/rooms/`, fetches its PIN worker. The website can tell which kind of room was joined, not which room. A words-and-PIN room talks to our signaling server and a room link to the introduction stores, so those servers know the kind too. Fetching everything both kinds need on every visit would add about 870 KB more with Brotli, so it is not done. Links that open on the home page are not covered.

**The room page.** A room this tab has open is listed first on **Your rooms**, and the header’s rooms link reads **Your room** and leads back to it from other pages. After a reload the room shows only “Reconnecting…” until a link is live. Message rows in both kinds of room name a sender without a name by the first eight characters of their identity, and a peer room’s text states its size and, where this tab knows it, the sealed bytes it cost on the wire. Sizes on the wire are not shown for a peer room’s files. When a guest’s introduction breaks, the host reads that the introduction stopped and the invitation is still open, not the sentence meant for the guest.

## December 5 · The room has a page of its own

**Create a room** opens its peer-hosted room on the room page, `/r/`, with the header, menu, message rows, file cards and composer that words-and-PIN rooms use. The dialog that held it is deleted. One `RoomPage` draws both kinds of room from a `RoomView`: `useNamedRoomView` reads the SDK store, and the peer-hosted session publishes its view from above the routes, so the room stays open while you read another page. New links read `https://p2party.com/r/#…`. Links to the home page still work. The fragment leaves the address bar before anything else happens, and nothing contacts a server before **Join**.

A join that fails with a dropped link, a slow or unreachable introduction, or an unnamed error is tried once more without a tap, then offers **Try again**, then a separate words-and-PIN room. Every failure is shown as one of the sentences in `connectionProblemWords`. No error text from a library or a server reaches the page. The connection report records the kind of problem and the error’s class name, never its message. `e2e/peer-room-retry.mjs` checks a join that recovers by itself, one that needs **Try again**, and an unreachable introduction store.

Not fixed: an introduction takes as long as before. If a link drops in the moment after the host has admitted a guest and before the guest learns of it, the host keeps that seat. In a room of two the guest’s later tries fail and the room can admit nobody else, so the host has to make a new room. On local services, with the link closed 50 ms after it opened, six tries over three and a half minutes all failed. On an iPhone on 5G, before this change, the peer-hosted room connected in 5 of 8 attempts in 14.6 to 26.5 seconds, and the words-and-PIN room in 4 of 4 in about 2 seconds or less. The new page has not been on a phone yet. [A phone on 5G](https://p2party.com/blog/a-phone-on-5g/)

One thing the website now learns: a room link used to open on the home page, where every visitor fetches the room’s code. It now requests the room page and that code, about 85 KB compressed that a words-and-PIN visit to the same page does not fetch. The website can tell that a room link was opened. It cannot tell which room, because the fragment stays in the browser. The privacy policy says so.

## December 5 · Navigation, roadmap and protocol brought up to date

The navbar, the compact room header and the room drawer read Protocol, Roadmap, Blog and Rooms. Whitepaper and Explorer moved to the footer, and every link to the blog says Blog. The roadmap lists what shipped in December, the one-room work under way and what comes after it, in order, with planned work marked as planned. The protocol page describes the rooms that run on SDK 0.23.0 and signaling server 0.12.0, who sees what in the RoomFacts wording, what each server keeps and what is coming. Every anchor other pages link to is kept, and a test checks that each link into /protocol/ or /roadmap/ lands on an element. The site names signaling server 0.12.0 as the release it connects to. [Roadmap](https://p2party.com/roadmap/) · [Protocol](https://p2party.com/protocol/)

## December 4 · One room interface

**Create a room** makes a peer-hosted room in one step and shows its link, with 39 words on screen instead of 167. **Join a room** takes a link, or two words and a PIN. A guest who opens a link sees two lines about who sees what and one **Join this room** button. [One room, fewer words](https://p2party.com/blog/one-room-fewer-words/)

## SDK 0.23.0 · Faster HQC-5 in constant time

HQC-5 is about 20 times faster under Bun and 29 times faster in Chromium, with no branch or memory address that depends on secret data. Prekey encapsulations are precomputed when adverts arrive, and capsules open in a pool of up to four workers. Groups allow up to eight texts in flight to each recipient. Words-and-PIN rooms changed their wire format again. [Twenty-nine times faster HQC](https://p2party.com/blog/faster-hqc-in-constant-time/)

## SDK 0.22.0 · A fresh key for every message, and envelopes for groups

Each message in a words-and-PIN room takes a single-use ML-KEM-1024 and HQC-5 key for each recipient from a small pool. Peer-hosted groups seal every message for its recipients, so a forwarding member that is not a recipient cannot read it; until this release it decrypted group text. Groups created earlier were retired. [A fresh post-quantum key for every message](https://p2party.com/blog/fresh-post-quantum-key-every-message/) · [The forwarder was reading](https://p2party.com/blog/the-forwarder-was-reading/)

## December 4 · Named rooms use fresh keys for each message

Create a new named room and send its new invitation. The new room requires both ML-KEM-1024 and HQC category 5 for every new message or file, separately for each recipient. Earlier named invitations are retired. If a direct connection fails, an ordinary room can use its operator’s capped relay for messages and files up to 1 MiB. Larger files resume automatically when the direct path returns. Rooms with a fixed sending schedule wait for a direct connection.

## SDK 0.20.0 · New invitations and account fingerprints

Create a new room and share its invitation after updating. Named rooms, member-kept invitations and signed group histories now use SHA-512. Opening an earlier invitation shows a replacement notice before contacting an operator. A room made with the same spoken words and PIN gets a new identity. Messages in a retired room do not carry over.

Ed25519 accounts retain their public-key identifiers. ML-DSA and SLH-DSA accounts use new SHA-512 fingerprints. Restoring the same key can prove ownership of its new identifier. The hosted server keeps the old records inactive and grants no access to them through the new identifier.

## December 3 · Joining from a different clock or IP network

A member-kept invitation now accepts a guest whose clock is a few seconds behind. A host with IPv6 also looks up an IPv4 address when its guest may need one. Two Chromium browsers on one Linux machine exchanged messages and verified files through separate routers at both five-second clock offsets and with an IPv4-only guest. The home Wi-Fi to mobile-data retest is still open. [Network lab measurements](docs/validation-history.md)

## December 3 · Copy a room's connection report

Both people can copy a timeline from their own browser. It records when the other person was found, which connection the browsers selected and when the other browser acknowledged a message. For an invitation kept by members, it also records booking refusals and how many bytes the two stores sent. [Measurements](docs/validation-history.md) · [Two-person retest](docs/validation/2026-12-03-room-retest.md)

## December 2 · Inviting someone from another device

In **Create a room**, use the suggested name or choose **Create peer-hosted group**. **Show QR code** lets a phone open either invitation. The named-room code fills in the name. The peer-hosted group code opens a reusable invitation. For a named room, **Copy invite** also includes the four PIN words. Members keep the peer-hosted group roster on their devices. A named room asks for explicit agreement to its server’s IP disclosure, Terms and Privacy Policy before connecting. [Joining a room](https://p2party.com/protocol/#joining-a-room) · [Peer-hosted groups](https://p2party.com/protocol/#private-groups)

Two browsers could both check in and still miss each other if their clocks disagreed. We reproduced this with a two-second offset. Browsers now use both introduction servers’ clocks to find the same batch of encrypted offers and can keep looking for the rest of the booked minute. The original phone test stopped during discovery, before either browser could test the direct connection. [Browser fix](https://github.com/p2party/p2party-js/commit/6268354ca926a13a42a005b2c2b0e05b4b5ad371) · [Introduction server fix](https://github.com/p2party/p2party-server/commit/7ca8b0217f82f3d0dcaa6143eb4e33cd3ea19abb)

A volunteer can introduce two people into the same peer-hosted group used for messages, files and voice. Volunteering is off by default. Both guests verify each other’s contact code, then their browsers finish the introduction. Three local browser profiles verified that files still arrived after the volunteer stopped forwarding. [How volunteer introductions work](https://p2party.com/blog/can-browsers-help-peers-reconnect/)

## December 2 · Choose your account’s signing algorithm

Open **Account** to create or restore your account with Ed25519, ML-DSA-65 or SLH-DSA-SHA2-192s. Keep the algorithm name with your recovery words. Your browser can authenticate a peer who chose a different algorithm. Private groups use fresh keys for each group, and hosted blind introductions still use a temporary Ed25519 credential. [How account signing works](https://p2party.com/protocol/#retiring-cryptographic-algorithms)

## December 2 · Learning about cryptography and representation

The field notes now include a worked example of delegating and reclaiming one voting unit. The homepage identifies the official site and publisher for search engines, while each article names its own URL and author. File-card text is easier to read on the orange background in the room and in the homepage preview.

The protocol, wallet help and other guides now render their prose at build time. Readers can use the interactive walkthrough and check live data without downloading the Markdown parser. The earlier field notes on packet sizes, key storage and reconnection now link directly to the relevant standards.

## December 2 · What a private group shares

The group dialog pairs each recipient with what they can learn and how the exchange works. Hosts can choose a reusable hosted link or exchange an offer and reply themselves. The address lookup switch also governs blind introductions and reconnections. Account creation and recovery explain who receives a signing proof and where the recovery words stay. [Private group guide](https://p2party.com/protocol/#private-groups)

## December 2 · Opening a group invitation

- A private group link opens from the address bar or either field in **Join a room**. Sponsored bookings retry transient failures with the original reservation. Guests see the actual join outcome and can retry a reusable link.
- Room creation explains the name-and-PIN and private-link choices beside one action. The homepage introduces the testnet through a wallet-verifiable transfer.
- The protocol guide identifies the hybrid used for blind introductions, the reliance on Ed25519 for identity, and the measured cost of a code-based KEM. [Research review](https://p2party.com/blog/ai-math-and-p2party-keys/)

## December 1 · Keep private invitations open when the host leaves

- Use one reusable hosted link until the group revokes it. Guests get individual sponsored introductions and an incoming guest can open the original link after an automatic host handoff. The status banner names the new host. Candidate selection and reconnect checks now overlap. [Browser test](e2e/blind-private-group.mjs)

- Keep an arriving guest on the original link when the daily allowance runs out. The tab displays the next retry in local time. An idle host also sends half as many repeat lookups while waiting for a guest. [Measurement and retry behavior](docs/rolling-group-membership.md#invitations-during-a-handoff)

## December 1 · Blind introductions for private groups

- Share one link from the homepage. The established blind chat connector introduces each guest and the private group's existing certificates admit them.
- Restore a certified member and chat history on a same-tab refresh. Hosted links enable automatic blind recovery, with a peer-only option in settings. Prepared attachments retain their original recipients across roster changes.
- Use direct peer connections for messages, voice and attachments. Honor prior relay-only preferences by requesting permission before exposing an address to a peer. [Connection choices](https://p2party.com/protocol/#private-groups)

## Private-group attachments

- Use the existing room composer to send files and voice messages over the group's authenticated direct or coordinator-forwarded connections. Recipients verify the SDK's standard file cells and content hash before acknowledging completion. Membership changes stop an active transfer. [Peer-hosted groups](https://p2party.com/protocol/#private-groups)
- Tested file delivery across Chromium, Firefox and WebKit with default address lookup, and through an inviter on the offline Chromium client. Turning off STUN prevented the mixed-browser group from forming in one local run. [Browser results](docs/rolling-group-membership.md#forwarding-group-messages-and-receipts)

## 1 December 2026 · Volunteer signaling and group discovery

Named-room invites now open with the name filled in. Guests can paste the complete invitation and connect after reading the server notice on the same form. The homepage offers private groups directly and explains their reply step. [Named-room browser check](e2e/named-room.mjs)

Private group v3 gives guests one **Join group** action, prepares alternate connections, and streams signed changes as the group grows. A departing coordinator can wait for a certified handoff. A prepared two-person group can continue if the coordinator disappears. There is no fixed membership or history quota. Members can browse earlier texts while their tab stays open. Two direct witnesses can help other voters verify a lost guest in a larger group. [Protocol](https://p2party.com/protocol/#private-groups) · [Admission, chat and succession tests](e2e/rolling-private-group.mjs)

Three-person private groups exchange invitations and replies out of band. Guests can exchange signaling through the host, verify a direct connection and continue after the host leaves. The downloadable client embeds the application and its pinned WebAssembly module. [Protocol](https://p2party.com/protocol/#private-groups) · [Browser integration test](e2e/private-group.mjs)

Account and room settings now let a volunteer introduce two people. A private invitation opens inside the ordinary homepage and can be inspected with a saved offline reader. The protocol and roadmap also record a three-member blind discovery trial and a selected-contact message exchange. The whitepaper describes what a future capped fee would buy. [Field note](https://p2party.com/blog/can-browsers-help-peers-reconnect/) · [Group experiment](https://p2party.com/protocol/#blind-rendezvous)

## 1 December 2026 · Direct chat continues when store access ends

The one-minute booking covers blind discovery for both people. Afterwards an authenticated chat stays open while its WebRTC channel lasts. Eight local browsers started four conversations at once. A fifth pair reused the expired seats and all five conversations exchanged messages. The original four pairs made zero further store requests. [Reproduce the concurrency check](e2e/hosted-blind-chat.mjs) · [Capacity on the testnet](https://p2party.com/protocol/#blind-rendezvous)

## 1 December 2026 · Blind invitations and first-visit downloads

The free invitation is the host's first action. Both people see one connection status and can tell when their shared minute begins. A free reservation makes one booking request. Each browser verifies both store signatures when it connects. Participating stores can deliver the checkpoint and all five cover chunks in one authenticated window read. The wallet welcome screen loads a 3.7 KB launcher and verifies the signer when a task needs it. The offline download includes both.

Cold mobile Chromium visits loaded 318 KB of JavaScript for blind chat (previously 1.63 MB) and 316 KB for the landing page (previously 1.62 MB). Sizes are uncompressed script bytes observed three seconds after load. The hosted chat test reports invitation creation, peer authentication, confirmed delivery in both directions and request counts. [Page measurement](e2e/page-loads.mjs) · [Hosted chat measurement](e2e/hosted-blind-chat.mjs) · [Wallet verification](wallet/README.md)

When a store closes its window before a signed offer arrives, the SDK retries that copy in an earlier replication slot. With 42 ms added to each direction of a local gateway connection, a previously stalled Chromium pair exchanged messages in 6.94 seconds. Firefox and WebKit delivered both messages through the public gateways in 4.98 seconds from the second person's click. The test used two profiles on one machine. [Cause and recovery](https://github.com/p2party/p2party-js/tree/8f2cc9aba3a7aa29c70d1590fb839b7122aa6125/examples/browser-rendezvous#late-offers-on-wide-area-links) · [Local latency regression](e2e/blind-peer-chat.mjs)

## Blind-chat invitations can be opened at different times

Hosts and guests can choose Connect in either order. Both have three minutes to arrive, and their shared minute begins when both are ready. The browser reports whether it is checking the invitation, opening the direct route or authenticating the channel. On the public site a WebKit guest waited 65 seconds for a Firefox host. Both received verified messages 8.49 seconds after the host clicked Connect. The browsers shared one network. Local Chromium tests also passed. [Open a blind chat](https://p2party.com/blind-chat/) · [Protocol and browser verification](https://p2party.com/protocol/#blind-rendezvous)

## Testnet validator reads · 30 November 2026

The explorer reads the second validator’s separately replayed database by default. Its network details let visitors check the same receipt against either public RPC. The protocol guide, roadmap and token page explain the shared ordering authority. [Explore the testnet](https://p2party.com/explorer/testnet/)

## Hosted blind-chat introductions on the testnet

A host can create a sponsored invitation, share a link and connect directly to a guest. An optional one-unit checkout opens the existing testnet wallet for explicit approval. The hosted stores use the compact carrier, signed settings and fragmented WebRTC offers. They share one operator. [User guide](https://p2party.com/blind-chat/) · [Economics and privacy](https://p2party.com/whitepaper/)

## November 30 · Smaller blind-chat downloads and faster payment verification

Open **Create a room → Other ways to connect → Try blind chat** to invite someone. The host supplies two store addresses. The guest opens the private invitation. The browser finds the matching signed settings automatically. The handshake code examples stay in the developer lab.

The compact blind-chat profile uses 89.8% fewer carrier bytes per public scan and carries large offers across fixed slots. The on-device demonstration and participant-store chat both support it. [Try with a peer](/blind-chat/) · [Read the measurements](/blog/what-twelve-seconds-of-blind-discovery-costs/)

Four local validators reached 521.53 wallet-verified payments/s under a 1,000/s offered workload, compared with 468.19/s in matched reference runs. The public testnet continues with one operator. [Benchmark and limitations](https://github.com/p2party/p2party-server/blob/9889a5b6db7a341d067243845f1c017e6f302f0d/tools/ordering/payment-capacity.md)

## Faster blind introductions and wallet receipts

Two visitors can now use participant-provided HTTPS stores to exchange encrypted messages. The regular testnet wallet downloads two bounded receipt batches concurrently, and the one-tab discovery trial starts on the fast schedule. [Open blind chat](/blind-chat/) · [Refresh a testnet wallet](/wallet/).

Six trials completed in 654–731 ms and each retained full cover reads. Four-validator payment bursts reached 496.51 wallet-verified payments/s. [Discovery results](/blog/what-twelve-seconds-of-blind-discovery-costs/) · [Payment timings](https://github.com/p2party/p2party-server/blob/3cb12ba06ba3f57ecccab78a9615ae6e192c99c8/tools/ordering/payment-capacity.md)

## Room preview and measured discovery

The original headline now accompanies the room’s actual message bubbles and file card. The demo shows a transfer resume after a dropped connection. The homepage introduces hybrid key exchange, the two-store browser experiment and the testnet payment network. The experiment uses the measured slot schedule and shows elapsed time and the aggregate bytes handled by its local stores. [Study and earlier research](https://p2party.com/blog/what-twelve-seconds-of-blind-discovery-costs/)

## Browser discovery and crypto agility

- The homepage keeps the room actions beside the animated courtyard. Three links below the illustration lead to resumable files, the hybrid handshake and the two-store experiment.
- Two ephemeral peers can run blind discovery in the Crypto lab using the SDK's protocol and WASM. The result checks matching cryptographic handoffs in one tab. Named rooms use signaling v5.
- Room creation and reconnect check the shared release policy. The wallet obtains suite names from the ledger client and can close new uses of a suite while still reading an older backup. [Release policy](src/content/crypto-policy.json)

## November 30, 2026

Refresh an active room in the same tab within 15 minutes of local activity to reconnect. Leaving ends this access immediately. The room watermark scales to the conversation area below the invitation. The homepage courtyard illustrates an actual SDK ciphertext sample with a third cat observing the wire. The hero links to peer-to-peer transfer recovery, hybrid key exchange and the two-store blind rendezvous prototype. [Room protocol](https://p2party.com/protocol/#joining-a-room) · [Blind rendezvous](https://p2party.com/protocol/#blind-rendezvous)

On phones, the room menu now sits beside the p2party logo and Account. The next row holds the room name, status, connection choice and Leave. Open the room menu for people, invitations or the site’s other pages.

The composer gives each line of a draft the full field width. Send stays in the bottom-right corner with attachment, voice and relay controls on the left. A long draft scrolls inside the field, and Shift+Enter adds a line. Voice recording supports pointer and keyboard activation.

Check the room’s effective ICE configuration before switching a message to TURN. When no TURN URL is configured, the sender keeps the draft and can continue on the established connection.

The homepage puts **Create a room** and **Join a room** together on phones and desktops. Creating a room opens with an editable, randomly generated name. In an empty room, **Copy invite** copies the name and PIN together. **More sharing options** holds the QR code and name link. Selecting a topic in the protocol walkthrough brings its chart into view. [Rooms](https://p2party.com/rooms/) · [Walkthrough](https://p2party.com/protocol/#walkthrough)

Every new room now uses a two-word name and a browser-generated four-word PIN. QR codes and links prefill the name and guests still enter the PIN. The website, SDK and browser examples use the same creation path. SDK integrations create invitations with `createNamedRoom()`. [Room guide](https://p2party.com/protocol/#joining-a-room)

The local committee reached 185.23 verified payments/s in 256-payment bursts. Median retrieval and verification of an individual payout unit fell from 891.80 to 6.36 ms. The protocol page reports the bottlenecks, slower alternatives and two-browser room timings. [Results and limits](https://p2party.com/protocol/#how-many-payments-can-the-network-settle)

Add a one-time TURN choice at the composer for text, attachments and voice notes. The composer restores the usual room connection after delivery and keeps the draft if a relay cannot reach everyone. SDK 0.15.4 enforces the route during recovery.

Connection settings explain automatic and relay-only routes. The navbar spans the screen and shares the room sidebar’s color. [Enter a room](/rooms/)

The funded wallet paid 4,096 recipients in three transactions. Four local stake validators certified independent payments at 28.2 per second in bursts of 64. A wallet verified a 1,697-recipient payout with one validator offline. [Measurements and limits](https://p2party.com/protocol/#how-many-payments-can-the-network-settle)

- Publish the funded-ledger atomic payout, four signed wire sizes, rollback and recovery results, and ten local PostgreSQL measurements. The ledger client 0.4.0-testnet.1 is available with its source. [Protocol guide](https://p2party.com/protocol/#paying-a-thousand-recipients)

- Publish the measured native transfer trees for 1,024 and 4,096 recipients, and the byte budget for a proposed 1,024-recipient atomic payout. [Protocol guide](https://p2party.com/protocol/#paying-a-thousand-recipients)

- Introduce private rooms, relay payments and community voting in three short landing-page lists. Add reversible delegation and an offline-counter comparison to the protocol illustrations, with automatic 1.8-second steps, pause and reduced-motion support. Publish the local payment measurements, mainnet gaps and bounded relay contract proposal. [Protocol guide](https://p2party.com/protocol/) · [Experiment](https://p2party.com/blog/paying-with-both-wallets-offline/)

- Name the existing public testnet Hazel. Network activation needs no wallet action. The wallet and native client retain existing receive requests, balances and keys. [Wallet help](https://p2party.com/wallet/help/#upgrading-an-existing-unit) · [Sui and Cosmos references](https://p2party.com/blog/recovering-transfers-and-verifying-ledger-moves/#how-an-offline-wallet-crosses-an-upgrade)

- Update the native ledger client download to 0.2.0-testnet.2. It contains the same executable code as testnet.1 and new examples for a format-2 request, owner-signed upgrade and payment through ethers or viem. [Developer guide](https://p2party.com/developers/#sign-an-upgraded-testnet-1-payment)

- Enable ownership upgrades in the hosted wallet after verifying the live 0.4.0 validator's chain, genesis, activation height and native rules. The three signed receipts at heights 1–3 matched the pre-deployment copies byte for byte. [Testnet 1 explorer](https://p2party.com/explorer/testnet/)

- Ship SDK 0.15.3 in Rooms. Its runtime codecs preserve the peer protocol, and its bundled cryptography matches the preceding release byte for byte. [SDK release](https://github.com/p2party/p2party-js/releases/tag/v0.15.3)

- Compute wallet snapshot fingerprints with native SHA-256 in Bun or Web Crypto. A replay compares the two complete, canonically ordered output sets directly. The saved fingerprint remains byte-for-byte compatible with earlier snapshots. [Wallet implementation](wallet/snapshot.mjs)

- Add in-place ownership upgrades, new-format payment requests and receipt replay to the wallet and explorer. A restored wallet checks both formats and can verify an incoming payment after reconnecting. The signer checks the published rule set before transmitting a signed record. The field note reports native serialization timings for both signature suites. [Wallet guide](https://p2party.com/wallet/help/#upgrading-an-existing-unit) · [Codec measurements](https://p2party.com/blog/recovering-transfers-and-verifying-ledger-moves/#reading-a-signed-payment-without-wasting-a-copy)

- Document the server's local v2 move checks, its behavior after a verification process fails, and the key formats used by the two post-quantum signature families. The protocol, roadmap and field note link to the implementation, vectors and primary standards. [Validator field note](https://p2party.com/blog/recovering-transfers-and-verifying-ledger-moves/#when-a-validator-cannot-check-a-payment)

## November 29, 2026

- Signaling server 0.3.0 is live on protocol 5. The public validator returned the original genesis and the wallet’s three pinned receipts after cutover. [Release source](https://github.com/p2party/p2party-server/tree/4ce8f27146ddd7e1b4e0bc77c27be4d04a732eb7)

- Serve each field note as HTML with only its own diagrams. Fetch room code on navigation intent and reuse one logo asset. The browser study reports the first-paint and hydration tradeoff for Rooms on an emulated phone. [Test conditions](docs/browser-testing.md#cold-page-loads)
- Explain the transfer-recovery measurements, v2 ownership checks and ordering work in the site’s field-note layout. [Field note](https://p2party.com/blog/recovering-transfers-and-verifying-ledger-moves/)
- Keep public contact links usable with JavaScript disabled. Pages with an email link now ask the CDN to preserve the HTML sent by the website. [Cloudflare email address obfuscation](https://developers.cloudflare.com/waf/tools/scrape-shield/email-address-obfuscation/)

## November 27, 2026 · Wallet on p2party.com

- Create, restore, receive and check a balance in the [wallet](https://p2party.com/wallet/). Create and Restore open within the same page. An encrypted backup and its separate recovery code still work when moving to another browser.
- [Wallet help](https://p2party.com/wallet/help/) covers recovery and late payments and lets you look up a single public receive request.
- Articles, legal pages, the explorer, the crypto lab and the wallet use the same typography, spacing and navigation as the landing page. The empty Rooms screen now puts the invite and create actions first.

## November 27, 2026 · Account and wallet navigation

- **Account** opens wallet actions and account recovery. Shared testnet balances show their observation height inside this menu. **Rooms** remains a direct navigation link.
- The wallet now lets you restore using the latest backup and its recovery code, or create a wallet. Receive, check an offline payment and display a balance each open the corresponding wallet task. [Wallet](https://p2party.com/wallet/)

## November 27, 2026 · Signaling server 0.2.4

- The signaling server now verifies Ed25519 room login challenges with `@ondemos/core` 0.2.11. The Linux release archive passed 353 server tests, including authentication through two signaling workers. The binding and SwiftPM 0.2.4 both pin the libdemos C revision that uses libsodium 1.0.22. [Signaling source](https://github.com/p2party/p2party-server/tree/40f1267531815a06207dace538566631c9fcbcff) · [Binding release](https://github.com/p2party/libdemos-ts/releases/tag/v0.2.11) · [Native C source](https://github.com/p2party/libdemos/tree/6f985d65e2f7bac33e919cc6c15e5248a181113d) · [Swift package](https://github.com/p2party/libdemos-swift/tree/v0.2.4)
- Serve the web app manifest as `application/manifest+json` so browsers receive the correct media type.
- The protocol guide identifies the separate keys and algorithms used for room authentication and for spending Testnet 1 units. The genesis fingerprint RPC added in 0.2.3 remains available. [Protocol guide](src/content/protocol.md)

## November 27, 2026 · SDK 0.15.2 and signaling 0.2.3

- Ship the SDK’s verified Linux archive and its versioned cryptography module. Emscripten 7.0.1 produced the same WebAssembly bytes used by SDK 0.15.1. Rooms still use signaling v5 and peer protocol v4. [SDK release](https://github.com/p2party/p2party-js/releases/tag/v0.15.2)
- Document the public Testnet 1 genesis fingerprint. A replica can compare the read-only RPC response with its trusted pin before applying transfer history. The live single-validator testnet retained its first three receipts. [Protocol guide](src/content/protocol.md#the-public-testnet)
- Pin Android builds to Gradle 9.9.3. Debug and unsigned release builds each packaged the verified SDK 0.15.2 WebAssembly module. [Native build record](docs/native-builds.md#last-verified-on-2026-11-27)

## November 27, 2026 · Rendezvous timing results

- The roadmap links to the schedules, reproduction steps and both sets of loopback trials for the two-store rendezvous experiment. [Timing results](src/content/roadmap.md#tested-locally)
- Updated ESLint to 10.16.0 and refreshed compatible locked dependencies used by the web build and Markdown pages.

## November 27, 2026 · Receive while offline

- The landing page, wallet menu, rooms sidebar and guide link directly to the separate wallet’s receive screen. The guide covers fresh, backup-confirmed requests, sending while the recipient is offline, and checking inclusion at a verified height after restore.
- Validator sync streams a common public history in bounded pages. The signer confirms each page and keeps its previous observation if the endpoint fails or the selected public head changes. The earlier single-response endpoint remains available.

## November 27, 2026 · Animated protocol walkthrough

- The protocol guide now lets readers play or step through a peer handshake, native spend, commitment tree, local consensus vote and offline payment. Each illustration identifies its source and deployment status.

## November 27, 2026 · Wallet balances in navigation

- The restored wallet totals its unspent Testnet 1 units locally. Each displayed total has a ledger height. Visitors can refresh using the same public history as everyone else.
- A wallet holder can explicitly show just the amount and height in the p2party.com navigation and rooms for one tab, or hide and forget them.

## November 27, 2026 · Relay pricing, holder privacy and bonded voting

- Put **Restore a wallet** in the first view of the homepage and wallet guide. The browser accepts a dropped file or pasted backup and unlocks spending with its separate recovery code.
- Publish the cap and route selection rules, per-hop refusal measurements, replacement-route settlement, and the evidence still needed before mainnet.
- Document four-process stake-weighted voting, recovery and challenge-based wallet checkpoints, and distinguish the public amount on one receive request from holdings matched locally across a wallet. [Whitepaper](src/content/whitepaper.md)

## Unreleased

- The landing page says in one sentence what p2party is, puts the button that starts a room on the first screen, explains the three steps and lists what is live from one shared list. New pages: [developers](src/content/developers.md), with a two-browser example an automated check runs; [security](src/content/security.md), with the reporting route and a threat-model table; [self-hosting](src/content/self-hosting.md); [about](src/content/about.md); a [changelog](src/content/changelog.md) with a live status line; and [P2PARTY on Testnet 1](src/content/token.md).
- The privacy policy covers what the wallet, explorer and status checks send to the validator host. The Terms allow good-faith security research and say the testnet units have no value.
- A directory's `index.html` address shows its page, and the build refuses a route that would publish a not-found page.
- The wallet guide walks through restoring spending access in the local companion with a file and a separately saved recovery code. A watch-only QR or link opens one public handle in a second browser and lets its holder choose when to query the validator.

## November 27, 2026 · Site navigation and ledger research

- Public pages now share the landing and room UI’s cat mark, typography, square borders and orange accents. The protocol, roadmap and whitepaper include section links. The explorer retains receipt lookup, permanent links and the prelaunch mainnet view.
- Published field notes on [recent AI-assisted cryptography research](src/content/blog/11-ai-math-and-p2party-keys.md) and [recovering a wallet](src/content/blog/12-restoring-a-p2party-wallet.md).
- The [wallet guide](src/content/wallet.md) documents the two private files needed to restore a testnet receive commitment. Its read-only balance lookup accepts a public handle and checks the network before querying.
- The [whitepaper](src/content/whitepaper.md) describes choosing and paying multiple relays, how validators vote on transaction order, and how a wallet can verify an owner commitment and unspent state. The [roadmap](src/content/roadmap.md) distinguishes local experiments from the live single-operator testnet.

## November 27, 2026 · P2PARTY ledger explorer

- Browse [Testnet 1](https://p2party.com/explorer/testnet), inspect signed transfer bytes and share a receipt by move ID or height. The [mainnet page](https://p2party.com/explorer/mainnet) shows its prelaunch status.

## November 27, 2026 · Public protocol and roadmap

- Link the landing page and field notes to the [protocol guide](https://p2party.com/protocol) and [roadmap](https://p2party.com/roadmap). Both pages are prerendered and indexed.
- Surface the direct and relayed file checks, public testnet receipts and local two-store timing results on the landing page. The roadmap records the locally verified receipt proofs and signed checkpoints alongside the milestones for an independent operator and wallet state proofs.

## November 27, 2026 · SDK 0.15.1 and signaling 0.2.2

- Repair missing peer connections after signaling returns. Room history loads without duplicate entries, and internal completed requests release their tracking records. The SDK was exercised with 20,000 stored messages.
- Move the contacts-only preference off legacy localStorage keys containing the room capability. Relay-only mode filters host and server-reflexive addresses. Browser storage v24 discards old ratchet records and keeps the identity, messages and room settings.
- Report unacknowledged room leaves after identity or full-device purge. The production signaling service applies 90-day offline retention. SDK regression tests cover leftover timers and test-order dependencies.
- A second validator reproduced transfers and balances in a local two-database test. The public valueless testnet remains single-operator. [Release article](src/content/blog/10-room-history-and-purge.md) · [Public testnet](https://github.com/p2party/p2party-js/blob/master/docs/testnet-1.md)

## November 27, 2026

- The public web client uses SDK 0.15.0 and signaling protocol 5. Room peers continue to encrypt with protocol 4. Self-hosters should upgrade signaling before updating clients.
- Contacts and blocks follow a proved identity key after a reconnect. Legacy history remains readable. A message without an authenticated key cannot be used to add or block a contact.
- Retained files can resume after sender reload. Interrupted cleanup can retry on restart. Local browser tests verified 16 MiB recovery and a 64 MiB interrupted send byte for byte.
- Two fresh Chromium pairs verified persisted text and a byte-exact 32 KiB disk-backed file through the public service. Browser statistics confirmed one direct ICE path and one forced TURN path.
- Android now targets API 37. Debug and unsigned release builds passed, alongside an Android 16 emulator check for keyboard and status bar behavior. Android 17 permission and physical-device validation are outstanding.
- The release article links to P2Party Testnet 1, a live single-validator experiment. All six public downloads matched the release assets. A fresh wallet installation checked both chain IDs and read the genesis head.
- One grant funded a valueless unit at height 1. Ethers spent it with ML-DSA-65 at height 2 and viem spent it with SLH-DSA-SHA2-192s at height 3. Both verified receipts, historical balances and exact signed retries. [Query the receipts](https://github.com/p2party/p2party-js/blob/master/docs/testnet-1.md#verify-the-first-public-transfers)

[Release article](src/content/blog/09-rooms-after-signaling-v5.md) · [SDK release](https://github.com/p2party/p2party-js/tree/v0.15.0) · [Native build record](docs/native-builds.md)

## September 9, 2026

SDK 0.14.10 and server 0.1.4 addressed peer reconnection and durable transfer recovery. [September release notes](src/content/blog/08-after-the-desync-fixes.md)
