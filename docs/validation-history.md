# Recorded validation history

## December 24 · Room navigation, unread texts and invitations

- Chromium at 390 × 700 and 1366 × 800 passed the two-server tests for
  offline pickup after the sender closed, host and guest navigation, explicit
  departure, revocation and two simultaneous rooms. Marking one room read
  left the other count unchanged. Its unread texts survived a reload.
- WebKit at 390 × 700 passed offline pickup, host navigation and two-room
  alerts with a local resolver for the test machine’s WebRTC candidates.
  The local worker tests simulated notifications and clicks.
- The hosted invitation fit without scrolling at 320 × 568, 568 × 320,
  390 × 700 and 1366 × 768. Chromium decoded the link at display size.
  A simulated camera completed the saved app’s two-way QR exchange with
  zero HTTP requests. Physical phone cameras still need testing.

## December 23 · Offline pickup and smaller invitations

- The local two-store scenario in `e2e/one-room.mjs` passed in Chromium and
  WebKit at 390 by 700. WebKit used a local resolver for the test machine.
  The recipient opted into remembering rooms, closed the tab and resumed
  after both stores had accepted the text and the sender had closed.
- The Rooms browser harness also tested volunteer delivery with both public
  feeds cleared. Push provider calls were simulated. No live alert was sent.
- Six new standard invitation URLs went from 816 to 400 characters and QR
  version 23 to 15 at error correction level M. The Chromium simulated camera
  collected the manual exchange in 19 and 17 frames, about five seconds
  each. Physical phone cameras still need testing.
- The production build passed the 98,000-byte gzip entry budget. The standalone
  room HTML grew from about 1.50 MB to 1.51 MB gzipped. These measurements
  exclude the public feed, which can add up to 128 MiB per host plus framing
  to a first scan. Later reads resume at the stored cursor.
- Both field notes, the blog index, protocol, roadmap, developer guide,
  changelog, security and self-hosting guides, privacy policy and terms fit
  a 360-pixel viewport in Chromium and WebKit using the local production build.

## December 6 · SDK 0.24.0 on the two-server stack

`e2e/one-room-stack.sh` against p2party-server `25c906c` (`fix/door-review-server`), every scenario, in Chromium at 390 by 700 and 1366 by 800, from **Join**, or from the reload, until the composer was enabled: a link through the stores took 3,996 and 3,340 ms, a link with the stores blocked 2,340 and 2,307 ms, words and a PIN 1,092 and 1,097 ms, and a reload during a join by words, with everything the room sent held 4 seconds, 49,176 and 49,192 ms. When the coordinator of a room of two reloaded, its page showed the handover and neither page said "Reconnecting…" 7,150 and 7,132 ms after the reload; a third browser then joined by the same link in 3,325 ms at both sizes. The developers example said hello in 1,287 ms. The release's JavaScript differs from 0.24.0-room.8's only in the version string.

On a `build:native` copy, the Android debug APK and the unsigned iOS simulator build succeeded after the move to Capacitor 9, and the app showed its home page on an iOS 27.0 simulator. `e2e/native-csp-webkit.swift`, macOS WebKit under `capacitor://localhost`, opened the room dialog and finished the local crypto proof with no violation or page error.

## December 6 · SDK 0.24.0-room.8 on the two-server stack

`e2e/one-room-stack.sh` against p2party-server `25c906c` (`fix/door-review-server`), every scenario, in Chromium at 390 by 700 and 1366 by 800, from **Join**, or from the reload, until the composer was enabled: a link through the stores took 3,844 and 4,576 ms, a link with the stores blocked 2,332 and 2,328 ms, words and a PIN 1,098 and 1,108 ms, and a reload during a join by words, with everything the room sent held 4 seconds, 49,160 and 49,059 ms. The developers example said hello in 1,350 ms. The SDK's own five joins through the stores, with this site's build, took 3,691 ms on average and contacted the backup way in none (0.24.0-room.7: 6,971 ms, 5 of 6; p2party-js `docs/one-room.md`).

The new `coordinator-reload` case, run once at 390 by 700: the coordinator of a room of two reloaded; its page said "Hosting transferred automatically" and was back in the room between 6.9 and 7.9 seconds after the reload (probed once a second), and a third browser joined by the same link in 6,333 ms. A draft typed while the page said "Reconnecting…" was gone once it reconnected.

The production Content-Security-Policy, as `docs/deployment.md` gives it and p2party.com served it on 6 December, was applied by a local static server to the same build, with signaling passed through that server's origin so that the policy needed no change. A guest joined by link: its admission worker started from a `blob:` URL and answered, and neither page reported a violation or logged one. The guest opened no WebSocket. With `blob:` removed from `worker-src`, Chromium refused the first `blob:` worker, with a `worker-src` violation, and the room could not be created.

## December 6 · A reload after a purge contacts nobody

In Chromium 159.0.8154.6 on one Mac, against the site built from the working tree with every other server blocked, each kind of record the room page keeps across a reload was written through the SDK's vault, a room's with its founder's real checkpoint. After a purge of the identity in the same profile, a reloaded room and a reloaded join by words each said "Room permissions were cleared" without a tap; a reloaded join by link showed Join, and said so after the tap. Each made zero fetches beyond the site, opened zero WebSockets and created zero peer connections. With the new check removed from the page, the link and words cases failed: neither showed the sentence within 30 seconds. A reloaded room whose server approvals were removed showed who sees what and waited for a tap, with every count at zero. The test now runs in `npm test`, which passed 1,211 bun tests across 55 files, with one marked to do, and the 16 wallet tests that run without a C verifier. [Browser test](../tests/memberInvitationConsent.test.mjs)

On the two-server local stack (`e2e/one-room-stack.sh`, p2party-server `b5b09e8`) in Chromium at 390 by 700, from **Join**, or from the reload, until the composer was enabled: a link with the stores blocked took 2,377 ms, words and a PIN 1,163 ms, and a reload during a join by words, with everything the room sent held 4 seconds, 41,090 ms. The developers example said hello in 1,316 ms.

## December 4 · Volunteer connections without an address lookup

On one Linux VM, three Chromium 159 browsers on a shared virtual Ethernet completed a volunteer introduction in 1.386 seconds, measured from verification until both guests saw the room. They exchanged messages after the volunteer left. Across three separate restricted NATs neither guest reached the room in 65.092 seconds. In both trials the lookup service counted zero requests from the three participants. ICE still uses peer-to-peer STUN connectivity checks.

On Mac at 390 × 700, Chromium, Firefox and WebKit showed the full Connect button and accepted a click without scrolling. Default browser profiles timed out in the same-device volunteer trial. Chromium with explicit loopback support completed the introduction. The saved offline invitation reader worked without networking. Physical iPhone Safari over 5G remains unverified. [Local volunteer flow](../e2e/volunteer-introduction.mjs)

## December 4 · First room message and idle backup

On one Mac, three Chromium 159 browsers waited until every direct peer link was ready before anyone typed. The coordinator forwarded a newcomer's first text to the third peer. Both recipients displayed it within 61 ms of the composer action. The next text used the direct connection and arrived within 67 ms. With the third peer's handshake held open, first delivery through the coordinator took 59 ms.

On the release build, three Chromium 159 browsers behind separate restricted NATs on one Linux VM displayed both texts in 223 and 220 ms. In a separate idle room the founder closed its tab before anyone typed. The survivors agreed on a successor in 11.871 seconds, then exchanged text in both directions. An earlier trial delivered the first text and timed out waiting for the second. Two detailed repeats and the final build delivered both. The cause of the earlier timeout is unknown.

## December 4 · Returning through the room coordinator

On one Mac, the prior website made four pair polls from two connected survivors while the third browser reloaded. In the room-scoped recovery candidate, `index-B6kyooKf.js`, four successive same-tab guest reloads restored the full three-member mesh. Each recovered the original native group certificate, transcript and two-way text. Each guest obtained one successful room booking. Both connected survivors made zero unsolicited pair polls. The continuing coordinator answered the matching booking. The operator could still observe attempts at occupied checkout positions. In a separate concurrent return, both guests obtained one booking each and their public membership histories and identities matched the original ones.

The same build restored a Firefox 159 guest with two Chromium 159 survivors, a guest in a two-member room, and a member in a group that explicitly chose manual invitations and operator-assisted recovery. Three Chromium browsers behind separately restricted NATs in one Linux VM restored the ordinary guest and delivered messages to all peers after 7.509 seconds. After the founder left and its two successors saw the certified transfer, a remaining member reloaded and delivered bidirectionally with the new coordinator after 7.253 seconds. Physical mobile networks remain unmeasured on this build.

## December 4 · Address lookup in a member-kept room

On one Mac, 50 fresh Chromium 159 profiles opened the same two-operator invitation on release candidate `index-CkaETvHT.js`. Three eligible lookup operators were selected 16, 13 and 21 times. Neither introduction operator nor its identified aliases were selected. The guest made zero operator requests and created zero peer connections before Join. After Join each guest requested only its displayed lookup operator’s signed entry. The room’s explicit pin, never and empty-directory cases passed. This browser trial measured selection and consent. The Linux network lab measured the STUN packets separately.

At 390 × 700 and 1366 × 800, Chromium 159, Firefox 159 and WebKit 27.2 showed both introduction operators, the selected lookup name and addresses, and Join in the viewport. The settings panel remained open through all 42 successful checks. Invitation signature and length tests covered Ed25519, ML-DSA-65 and SLH-DSA-SHA2-192s. The default without hints retained its original encoding. [Lookup policy tests](../tests/roomLookup.test.ts)

In the Linux VM, Chromium 159 exchanged text in both directions across two port-restricted NATs in 7.633 seconds with automatic selection and 7.315 seconds with a pinned lookup. Both browsers sent two STUN Binding requests each, all to their displayed operator. Across the same NATs an empty directory made zero STUN requests and the browsers did not connect within 65 seconds. On the shared virtual Ethernet link, empty-directory and lookup-disabled rooms delivered text in 4.798 and 4.777 seconds with zero STUN. A guest whose selected lookup directory went offline continued on that LAN without STUN or another operator. A previously authenticated invitation migrated from the preceding website and reopened without a tap. Physical mobile networks have yet to be measured with this entry.

In the release before the room recovery change, a connected survivor can still ask the introduction operator about an individual lost peer. The lookup selection change applies to the STUN route used by recovery.

## December 4 · An unfamiliar private invitation asks before connecting

On the previous website entry, `index-DSFjFzDN.js`, a Chromium 159 guest joined a member-kept room and exchanged messages. Opening a different room with the same introduction servers then made 113 operator requests and created one peer connection before the guest touched Join. Both browsers ran on one Linux machine behind separate port-restricted NATs.

On candidate `index-D8dzO4hp.js`, a first invitation, a different room with the same servers and a replacement link for the same room each made zero operator requests, opened zero WebSockets and created zero peer connections before Join. Each exchanged text in both directions after one tap. The original, previously authenticated link rejoined and exchanged text without a tap. All four cases passed with the default service and repeated with two named operators. A profile carried forward from the previous website asked for one tap before its first authenticated admission on the candidate and then remembered the invitation.

The release entry, `index-C8jYdNn6.js`, also passed a two-tab check in Chromium 159 on one Mac. Two simultaneous first admissions were remembered. Clearing the browser identity in one tab prevented a delayed admission in the other from restoring its permission. Chromium 159 and WebKit 27.2 showed the Join button in all 24 phone- and desktop-width checks and both operator names in all 16 two-operator cases. These width checks ran on macOS. [Repeat the loopback consent and purge checks](../tests/memberInvitationConsent.test.mjs)

## December 3 · What the introduction operator saw

Three Chromium 159 browsers opened cold pages on separate simulated restricted NATs on one Linux runner. The same operator saw each browser at the website, booking gateway, stores and STUN lookup. Each guest exchanged text with the founder, in 7.729 seconds and 12.903 seconds from tapping Join. An earlier run measured 6.659 and 13.036 seconds. The two guests also exchanged text.

The operator could link all three pairs by credential. The founder used a separate booking to meet each guest. Each guest starts with the first opening derived from the invitation. The second guest presented that opening’s checkout credential and received HTTP 409 because the first booking had finished. This rejected request exposed a link between the two guests without giving the second guest a seat in the first booking. [Measured events and findings](validation/2026-12-03-operator-view-baseline.json) · [Local reproduction](../e2e/netlab/README.md#what-an-operator-can-see)

In the dual-stack lab, Chromium 159, Firefox 159 and WebKit 27.2 sent mDNS host candidates from the member without microphone permission. In each engine the other member, with microphone permission, sent numeric private IPv4 and global-scope benchmark IPv6 host candidates. The peer also received a numeric address from STUN in both conditions. Firefox and WebKit opened a synthetic audio track. Chromium granted permission and returned a track error. [Descriptions received by each browser](validation/2026-12-03-operator-view-candidates.json)

## December 3 · Consent before a member-kept introduction

Chromium 159.0.8154.6 opened an invitation on one Mac using a local site and a mocked booking gateway. Before **Join**, the page made zero JavaScript fetches, constructed zero peer connections and requested zero bookings. Choosing **Join** produced one booking request. Opening the link again in the same browser produced one request automatically. Changing one introduction server or reloading a saved group without stored approval showed the summary again with all three counts at zero. Correction, 6 December: the step's record carries no room-format version, so once the reader of reload records began to require one, it dropped the record unread and the step checked nothing until it was rewritten; see December 6. [Browser test](../tests/memberInvitationConsent.test.mjs)

## December 3 · Room invitation failure messages

On one Mac, Chromium 159 opened a member-kept invitation on a local copy of the site. A mocked gateway returned the former daily-limit response. The guest saw “Private introductions are full right now,” opened the named-room creator and reached its name field. The trial intercepted one reservation request and blocked external traffic. The join form also rendered at 390 and 1366 pixels. [Phone-width screenshot](validation/2026-12-03-rooms/join-390.png) · [Desktop-width screenshot](validation/2026-12-03-rooms/join-1366.png)

In the transport test, one guest reservation and one host lookup led to one failed direct attempt on each side. Neither side requested another reservation. The named-room tests supplied separate peer events for a busy relay and an unsuccessful relay connection and checked that the copied report excluded both peer identifiers. A real relay, a slow link and the two physical devices still need a run with this change.

## December 3 · A dual-stack host meets an IPv4-only guest

With SDK 0.18.3 a member-kept room stalled when Chromium exposed the host’s IPv6 address and its guest had only IPv4. The host skipped the IPv4 lookup on the connection that admits the member. The SDK also missed Chromium’s bracketed IPv6 address in its report. With the lookup fixed and SDK 0.18.4, both room types found an IPv4 path. The report keeps only a yes/no flag for visible IPv6.

On one Linux VM, each browser used a separate restricted NAT router. The host reached the lab over IPv6 and the guest had only IPv4. With Chromium 159.0.8154.6 and its usual address masking, the named room delivered the first text in 3.16 s and the member-kept room in 7.44 s. With microphone permission granted to the host, those times were 2.69 s and 7.94 s. Firefox 159.0 delivered in 1.65 s and 6.43 s. Each recipient in all six trials saw the other person’s message and verified the SHA-256 of their 1,000,000-byte file.

Playwright WebKit 27.2 passed the named-room trial in 1.80 s. Its member-kept room admitted both people and acknowledged their texts. The sender then reported “Browser storage unavailable” and the file never reached the guest. On the same WebKit build a fresh ephemeral profile could store 1,000,000 bytes in IndexedDB as a typed array, but failed to save the same bytes as a `File`. A persistent profile saved and read back both. All eight room trials used two reflexive candidates and zero relay grants. Each member-kept trial spent one reservation. [Both sides of the eight trials](validation/2026-12-03-room-lab-ipv6-fix.jsonl) · [WebKit’s storage change](https://results.webkit.org/commit?id=307572%40main&repository_id=webkit)

Repeating the WebKit room pair on the preceding site build with SDK 0.18.3 produced the same sender storage error at the same step. The lab used `cabc70b`, whose application and tests match public commit `62167dd`. [Pre-change WebKit control](validation/2026-12-03-room-lab-webkit-control.jsonl) · [Clock-fix source](https://github.com/p2party/p2party.com/commit/62167dd)

## December 3 · Guest clock and signed admission

The member-kept baseline reached an encrypted session but did not admit a guest whose clock was five seconds behind. With the host’s signed grant and the guest’s clock reproduced in a unit test, the previous admission check rejected that guest as too early. The fix lets the guest and voters accept the signed grant from 30 seconds before its issue time until 30 seconds after its expiry. The last instant is excluded. Tests cover both boundaries, the signed vote timestamp and later verification of an already completed certificate.

On the same restricted-router pair, both browsers received text and downloaded byte-identical 1,000,000-byte files in both directions in all four trials. The member-kept room delivered its first text in 7.47 s with the guest 5,001 ms behind and 7.92 s with the guest 4,995 ms ahead. The named-room controls took 3.19 s in both directions of clock skew. Each member-kept trial spent one reservation. These were Chromium 159 browsers on one Linux VM. The December 2 physical attempt had stopped earlier, during store discovery. [Both browsers’ post-fix measurements](validation/2026-12-03-room-lab-clock-fix.jsonl)

## December 3 · Room network lab baseline

Two stock Chromium 159.0.8154.6 browsers ran behind separate Linux routers on one ARM64 virtual machine. They used website `80d9bf4`, SDK 0.18.3 and server `ace40bc` with the testnet ledger off. The machine served its own DNS, HTTPS, signaling, introduction stores and STUN inside a network with no uplink. The lab checked both routers’ UDP mappings and filtering, and a fresh browser on each side had to resolve the shipping STUN hostname and gather a reflexive candidate. [Lab and repeat instructions](../e2e/netlab/README.md)

Twelve room trials passed all assertions, eight failed at least one, and six depend on the capped TURN role. A delivery pass means **both people received the other’s text and downloaded a 1,000,000-byte file matching the sender’s SHA-256**. Times below measure the first text visible to its recipient after the guest submits the named-room PIN or opens the member-kept invitation. They are individual observations. Among the twenty executed trials, every named room spent zero sponsored reservations, every member-kept room spent one, and the browsers requested zero relay grants. [Measurements and both browsers’ reports](validation/2026-12-03-room-lab-baseline.jsonl)

| Simulated link                                                               | Named room                                                                   | Member-kept room                                                                                                                                                 |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cone ↔ cone                                                                  | Passed, 2.73 s                                                               | Passed, 6.90 s                                                                                                                                                   |
| Restricted ↔ restricted                                                      | Passed, 3.15 s                                                               | Passed, 7.43 s                                                                                                                                                   |
| Symmetric ↔ cone                                                             | Passed, 2.65 s                                                               | Passed, 7.91 s                                                                                                                                                   |
| Symmetric ↔ restricted                                                       | Failed. Both pages showed “Waiting for others” at the 20-second deadline.    | Failed. Both pages still showed the direct connection opening.                                                                                                   |
| Symmetric ↔ symmetric                                                        | Failed. Both pages showed “Waiting for others” at the deadline.              | Failed. Both pages still showed the direct connection opening.                                                                                                   |
| Restricted ↔ restricted, 2 Mbit/s, 150 ms                                    | Passed, 18.22 s                                                              | Failed. Both checked in with the stores. Neither reported finding a peer. The guest saw “Couldn’t join the group” and had no slow-link action.                   |
| Guest clock 5 s behind                                                       | Passed, 3.22 s                                                               | Failed. The guest reached two secure sessions and stopped before membership. Its measured clock offset was −5,005 ms.                                            |
| Guest clock 5 s ahead                                                        | Passed, 2.72 s                                                               | Passed, 7.47 s. The guest’s measured clock offset was +4,996 ms.                                                                                                 |
| Dual-stack host ↔ IPv4-only guest, ordinary permissions                      | Passed, 2.70 s                                                               | Passed, 7.95 s                                                                                                                                                   |
| Same links, host permitted to use a microphone                               | Both files arrived. The report failed to recognize the exposed IPv6 address. | Failed. The initial secure introduction succeeded. The host gathered no IPv4 reflexive candidate on the subsequent group connection, and the guest never joined. |
| TURN path upgrade, capacity refusal, direct connection without an allocation | All three pending the capped relay role                                      | All three pending the capped relay role                                                                                                                          |

On the nominal 50 Mbit/s links, one-megabyte TCP transfers measured 22.50–34.09 Mbit/s, with median UDP round trips of 20.2–27.2 ms. The nominal 2 Mbit/s links carried 1.785–1.786 Mbit/s with median round trips of 151.2–154.5 ms. The physical Wi-Fi and mobile-data failure on 2 December also stopped in store discovery. These measurements establish one way to reach that stage. The cause on the two physical devices is still open. [Two-person retest](validation/2026-12-03-room-retest.md)

In the IPv6 rows, the host reached the hub over IPv6 and the guest had only an IPv4 route. A separate Chromium probe returned mDNS names with normal permissions. With microphone permission it returned the benchmark IPv6 address surrounded by brackets. No audio was captured. The SDK 0.18.3 observer expects a leading 2 or 3 and therefore reported `globalIPv6=false` even with the literal address available. [SDK observer at the tested version](https://github.com/p2party/p2party-js/blob/v0.18.3/src/utils/iceObservation.ts)

All four existing Chromium regressions passed in a separate loopback fixture with a default route into the isolated lab. They covered named rooms, rolling group membership, blind hosted introductions and volunteer introductions. These results came from the local Linux VM. At the time of this record GitHub Actions was disabled for the website repository and GitHub had refused the workflow-file push because the active login lacked workflow permission.

## December 3 · Where a room invitation stopped

Both people can copy a report from their own browser with SDK 0.18.3. The following runs used one Mac, a loopback signaling server, two local stores and local STUN.

| Room               | Browsers                             | Observed on loopback                                                                                                                                                                                                                                                                              |
| ------------------ | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kept by members    | Chromium 159 on both sides           | Three HTTP 503 replies appeared before either browser attempted ICE. After a later booking reply was lost, retrying recovered the same booking. Both people received text and one downloaded the matching 140,193-byte file. Their first receipts came at 7,337 and 4,099 ms.                     |
| Kept by members    | Firefox 159 host, Chromium 159 guest | Both found a peer through the stores. Firefox reported zero local candidates and ICE failed. Neither side reached admission. An isolated Firefox peer connection also returned zero candidates under the Mac’s loopback restriction.                                                              |
| Kept by the server | Chromium 159 on both sides           | Both people received text and could copy their reports. First receipts came at 3,077 and 430 ms. The guest downloaded the matching 140,193-byte file before and after refreshing. Initial authentication after entering the room took 104 ms, refresh 217 ms and PIN re-entry 507 ms in this run. |

An earlier SDK, 0.18.2, sampled WebRTC statistics as soon as ICE connected. Chromium’s subsequent certificate check repeatedly reported a missing or mismatched remote certificate. Refresh timed out in three runs. In a separate comparison, disabling just the extra statistics call gave 89 ms for initial authentication and 165 ms for refresh. The previous website release, 0.18.1, gave 83 and 163 ms on the same local setup. Version 0.18.3 reads the selected pair from the handshake’s existing sample. The tagged build passed the browser certificate checks. [SDK change](https://github.com/p2party/p2party-js/commit/dcbedecbba98d4ff61715d3ffae7c227b7c8c8a8)

The 2 December home Wi-Fi and mobile-data attempt stopped during store discovery. The physical-device retest is outstanding. [Two-person retest and how to read the report](validation/2026-12-03-room-retest.md)

## December 2 · SDK 0.18.0 on the public service

Two fresh Chromium profiles signed in to the public named-room service using ML-DSA-65 and SLH-DSA-SHA2-192s. The browser test checked each suite tag and signature-frame length, exchanged text and downloaded the original 140,193 bytes before and after refreshing. In this single run, the room-to-authenticated waits were 5.11 seconds on entry, 5.20 seconds on refresh and 5.40 seconds after entering the PIN again when the session expired. Both profiles used one device and internet connection. [Browser test](../e2e/named-room.mjs) · [Public account and signing guide](https://p2party.com/protocol/#retiring-cryptographic-algorithms)

After the release, fresh mobile and desktop runs of Lighthouse 13.6.0 scored 100 in all four categories on the protocol guide and the updated cryptography article. Both pages showed a largest contentful paint of 1.1 seconds on mobile and 0.3 seconds on desktop, with zero cumulative layout shift. The previous full-site sweep is recorded below. [Protocol guide](https://p2party.com/protocol/) · [Cryptography field note](https://p2party.com/blog/ai-math-and-p2party-keys/)

These are measurements of the named artifacts. They do not certify a later
SDK package, browser, native build, or production network. Raw browser reports
under `logs/` are local and ignored because captures can contain sensitive data.
The reproducible runners remain in `e2e/`; see [Browser testing](browser-testing.md).

## Public website and field notes, 2 December 2026

We tested the production HTTPS URLs from the sitemap. All 38 returned HTTP 200
at their canonical address with one page title, description and main heading.
Every page had an incoming link from another page. Each of the 17 field notes
identified its author and publisher in its article metadata. A missing article
returned the site's 404 document and `noindex`. The development hostname also
sent `noindex`. A separate browser check followed a link into an article and
back to verify that its canonical address and structured data changed with
the visible page. [Public sitemap](https://p2party.com/sitemap.xml)

On the final release, **37 of the 38 pages scored 100 in all four Lighthouse
categories on both profiles**. This includes the homepage, blog index, all 17
articles, protocol guide and changelog. Performance, Accessibility and Best
Practices scored 100 on all 76 visits. The two lower SEO scores were on the
signing wallet.

The [Lighthouse measurements](lighthouse-2026-12-02.csv) include a pre-release
sample and complete mobile and desktop runs of website revisions `7d1f9ba`
and `4a8e89a`. Each row records a fresh browser session, its time, four
category scores, paint and blocking times, layout shift, and the number of
bytes transferred for scripts. Lighthouse 13.6.0 ran sequentially in Chrome
for Testing 159 on one machine. We used its default simulated mobile profile
(412 × 823, 150 ms RTT, 4× CPU slowdown) and desktop preset (1350 × 940,
40 ms RTT, 1× CPU). The data describe these lab visits. Real visitors and
search rankings require separate measurements.

On the protocol guide, moving Markdown processing into the build reduced
script transfer from 197.5 to 146.7 KiB in the paired mobile runs. Total
blocking time went from 144 to 0 ms. Across three fresh mobile visits to the
new guide, blocking time measured 0 ms in each and largest contentful paint
ranged from 1.056 to 1.063 seconds. On the changelog, a browser could
previously reach the signaling health endpoint but could not read the reply.
The host now allows the official website to read the public response. A
phone-size and a desktop browser both read signaling protocol 5 and testnet
height 3 following the change.

The signing wallet declares `connect-src 'none'` in the document. Lighthouse
tries to fetch `/robots.txt` from that document and records a CSP violation.
Fetching the same robots file as a crawler succeeds. The wallet earned 92 for
SEO on both profiles and 100 in each other category.
[Production robots file](https://p2party.com/robots.txt)

To repeat a mobile visit, run the following command with Chrome for Testing
available to Lighthouse. Add `--preset=desktop` for the desktop run. The two
full sweeps used this command for each URL in the sitemap.

```sh
npx --yes lighthouse@13.6.0 https://p2party.com/protocol/ \
  --only-categories=performance,accessibility,best-practices,seo \
  --chrome-flags="--headless=new --disable-extensions --mute-audio" \
  --output=json --output-path=protocol-mobile.json
```

## Public web release on November 27, 2026

The web app served SDK 0.15.0 with protocol-5 signaling. The canonical Linux SDK archive has SHA-256 `d2eb1fbc40a585da0144413a0da9bbf5b17a03536cd5f982e0c20d429078353b`. Rebuilding the site with those exact archive bytes reproduced the same 100-file distribution deployed before this article was added. Website CI run `45984358051` · [SDK CI](https://github.com/p2party/p2party-js/actions/runs/45984544053)

| Environment                                      | Exercise                                                                          | Observation                                                                                                                                                                                                             |
| ------------------------------------------------ | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public site, two fresh Chromium profiles         | Exchange a short random message and a 32 KiB file with ordinary ICE               | Both browsers selected a direct host/server-reflexive candidate pair. The receiver read the text back from storage and byte-compared the disk-backed file.                                                              |
| Public site, two further fresh Chromium profiles | Repeat text and 32 KiB file verification with relay-only ICE on both peers        | Both browsers reported relay/relay candidates and verified the same delivery checks.                                                                                                                                    |
| Local release harness                            | Drop a chunk during a 16 MiB receive and interrupt a 64 MiB send                  | The receiver verified the received bytes after reload. The 64 MiB resume also preserved the sender's identity key.                                                                                                      |
| Android native shell                             | Build for API 37, then exercise keyboard and status bar on an Android 16 emulator | Debug and unsigned release APKs built. Opening and dismissing the real keyboard changed the PIN viewport from 775.2 to 467.0 CSS pixels and back to 775.2. Android 17 permission and physical-device tests remain open. |

[Local browser report](https://github.com/p2party/p2party-js/blob/v0.15.0/docs/e2e/release-0.15.0.md) · [Native build record](native-builds.md)

## Mobile viewport and chat scroll regression — 2026-09-09

The pre-change chat fixture failed 40 of 104 Chromium checks. Async message
layout and browser scroll anchoring could leave the latest message outside the
visible list without removing its SDK record or DOM text. Switching rooms with
the same channel name also carried an unrelated reading position. A separate
WebKit case combined a PIN failure, pending transfers, a send error and a long
draft above a simulated keyboard; the message area collapsed to zero height.

The room shell and dialogs now share visual-viewport measurements, including
keyboard panning. The composer no longer adds a second keyboard margin; mobile
vertical padding is four pixels and the shell removes the home-indicator padding
when the keyboard covers that area. Draft growth is bounded by available height.
The toolbar occupies normal document flow within the shell, and status/error/
transfer content shares a bounded scrolling area instead of covering messages.

Chat keeps the live edge across async bubble growth and keyboard changes, while
preserving the visible message row when reading history through a width change.
Anchor lookup uses logarithmic row measurements. Room changes and sending move
to the current conversation; explicit scrolling, keyboard focus and text
selection can leave it. Correction of WebKit's post-layout scroll adjustment is
limited to a short window after resizing, rather than permanently forcing the
reader to the bottom.

The final `e2e/chat-scroll.mjs` matrix passed 540 checks: 180 each in Chromium,
Firefox and WebKit at widths 320, 360, 390, 430, 768, 1024 and 1440, plus 740×320
landscape. It includes 47/34-pixel simulated iPhone safe areas, intermediate
frames during keyboard shrink/pan/expansion with long drafts, visible message
geometry, exact history anchors, room/channel navigation, reload, sending,
focus and selected-text reveal, combined error/queue states, and reachable PIN
retry and transfer cancellation. There were zero uncaught page errors. Browser
Find coverage uses a matched range plus explicit reveal where the engine does
not scroll automatically; it does not automate browser chrome or VoiceOver.
Reports are `logs/chat-scroll/final-{chromium,firefox,webkit}.json`.

The production build, lint, formatting, SDK provenance, and 134 unit tests with
507 assertions passed. All 15 prerendered routes hydrated under the production
CSP without violations, page errors or external requests. A separate built-app
WebKit audit passed nine viewport configurations, and Chromium pinch scaling
returned to the original layout at portrait and landscape sizes. Native iOS
keyboard/IME behavior still requires physical-device validation; these local
measurements do not establish a universal absence of animation or flicker.

## Responsive dialogs and QR canvas permissions — 2026-09-09

These are local regression results for the responsive changes, not a deployment
record. `e2e/dialog-layout.mjs` uses production React, the real dialog components
and compiled site CSS. Its pre-change Chromium/Firefox baseline failed all 32
cases under controlled keyboard-overlay or viewport-pan geometry: final fields
and actions remained outside the visible area despite scrolling. At 320 pixels,
the Alert layout also produced a 356-pixel scroll width.

The shared dialog wrappers now use the application's visual-viewport geometry
for one scrolling area, keep tall panels from shrinking, reduce mobile padding,
wrap long text and action rows, and keep touch input text at least 16 pixels.
The final matrix passed all 48 cases in Chromium, Firefox and WebKit at widths
320, 360, 390, 430, 768, 1024 and 1440, plus an 844×390 landscape viewport.
It recorded 1,368 element geometry and hit-test checks with no clipped controls,
uncaught page errors or CSP violations. The matrix included 72 openings of the
actual Settings, PIN-join and QR dialogs, long unbroken signaling URLs, field
editing and primary-action clicks after keyboard geometry changes, scrolling
back to the title, dropdown selection, nested confirmations and focus return.
SDK and room-hook boundaries use synthetic local state; no room connection is
created by this fixture. The baseline and final reports are
`logs/dialog-layout/baseline.json` and `logs/dialog-layout/result.json`.

A follow-up matrix exercised nine actual dialog screens across the same three
engines and eight viewport sizes: 24 passing cases, 216 dialog openings and
1,080 additional geometry/hit-test checks. Alongside Settings, PIN-join and QR,
it covered advanced room setup with PIN and scheduled-cover controls, identity
backup options, identity restore with an invalid synthetic phrase, Address Book
and Blacklist tables containing 20 entries, and diagnostics containing 20 peers
and messages. Long contact names, signaling URLs and existing content stayed
within the dialog or their intended table scroll area; final actions remained
reachable after simulated keyboard movement. There were no clipped checks,
uncaught page errors or CSP violations. Identity creation/restoration and room
generation were not invoked. The report is
`logs/dialog-layout/actual-dialogs.json`.

The companion `e2e/room-qr.mjs` run passed 33 cases across the same three browser
engines. QR display now draws between canvases without extracting their pixels.
With canvas readback/export APIs deliberately blocked, the QR remains displayed;
an explicit download reports a copy-link fallback, and allowing export while
the dialog remains open permits retry. The suite also checks downloaded PNGs,
generation failure recovery and stale invitation/native-save completions.
Its report is `logs/room-qr/result.json`. This extends the earlier 22-case QR
regression recorded below; it does not weaken the site's CSP.

WebKit automation exercises that engine, not a physical Safari device. Keyboard
overlay and pan are controlled visual-viewport simulations; these results do
not establish behavior with a real iOS/Android keyboard, IME composition and
candidate windows, native browser chrome or physical pinch gestures. Canvas
permission restrictions and native filesystem completions are simulated API
boundaries, not automated operating-system/browser permission prompts or native
device writes. The reports remain local and ignored.

## Room QR dialog regression — 2026-09-09

A user report exposed a blank room-sharing QR code after the header rollout.
The earlier route and room-delivery checks did not open the sharing dialog.
The focused `e2e/room-qr.mjs` fixture reproduced eight blank canvases across
Chromium and Firefox, covering initially open/closed dialogs and reopening.
These failures occurred with zero CSP violations: generation read the canvas
ref before the dialog portal mounted and returned without retrying.

Generation now follows the mounted canvas. Downloads stay disabled until a QR
has rendered, rendering/export failures offer the copy-link fallback, and stale
async results are discarded when the invitation or dialog changes. The QR also
has a four-module clear margin. Both browsers passed all 22 focused cases,
including eight rendering observations and nonblank 1024×1024 PNG downloads
matching the displayed canvas. Native completion tests use a mocked filesystem
boundary and do not establish behavior on a device. PNG checks verify image
content and dimensions; automatic QR payload decoding and physical camera
scanning were not verified. The strict CSP remains unchanged. This isolates the
application bug; it does not identify the source of inline-script
warnings in a browser with an unknown extension configuration.

## Completed production Cloudflare rollout — 2026-09-09

Frontend tag `deploy-2026-09-09.2` was deployed with SDK 0.14.10 and signaling
server 0.1.4 (protocol 4). The public homepage, room, saved-room and new
release/research article HTML matched the tested local build byte-for-byte.
The decoded self-hosted WASM retained SHA-256
`7fc91b615f6ca7f7f61497b784c8e75102751cdc84251bcadcd688aaa17c4d76`,
with `application/wasm` and gzip encoding.

The reviewed Terraform apply created one Cloudflare response-header ruleset,
changed no other resources and destroyed none. A subsequent full Terraform plan
reported zero changes. The public frontend now returns the exact CSP,
Permissions-Policy, Referrer-Policy, HSTS and X-Content-Type-Options values in
[Deployment](deployment.md).

An independent production Chromium run checked all 15 routes and 66 distinct
same-origin page/asset responses with the actual edge headers. No headers were
injected and no responses were rewritten. All five header values matched;
there were no executable inline scripts, inline event handlers, failed resource
loads, CSP violations, uncaught page errors or console errors. Client navigation
from the homepage to the blog and then the new article passed. WebSockets were
blocked for this route-only check, and none were attempted.

A separate two-peer smoke exercised the real room flow under the live headers.
UI text crossed WebRTC, and a 40,000-byte file arrived byte-exact. Receiver reload
retained the file and restored message delivery in 1,239 ms. A second tab with
the same identity took over and remained stable for five seconds. This run had
zero CSP violations and uncaught page errors. Four handled transport console
errors occurred during reload/replacement, matching the earlier pre-header
smoke's count and message types; the check does not establish an exact cause
for every event. Test-room memberships were explicitly left and the browser
contexts closed.

Reports are `logs/deployment-check-2026-09-09/cloudflare-followup-readiness.json`,
`production-csp-hydration-result.json` and `post-headers-live-result.json` in
that same directory (local, ignored). The server repository retains the reviewed
apply and subsequent full-plan summaries. These are bounded observations of one
Chromium environment, not long-term reliability, load, mobile or forced-TURN
validation. They do not verify production database TLS configuration or establish
cryptographic security. Blind rendezvous, private invitation retrieval and
PoW/passkey admission remain experimental and outside the deployed room flow.

## Initial production smoke and CSP investigation — 2026-09-09

After the operator deployed SDK 0.14.10 and server 0.1.4, bounded public checks
confirmed the server's health/version/protocol, signature challenge, correlated
room snapshots, heartbeat, same-identity socket replacement and acknowledged
membership cleanup. TURN credentials were issued with the expected URLs and
expiry; relay connectivity and database TLS configuration were not established
by these public checks.

The deployed homepage matched the local release build. The six main non-home
routes returned their prerendered HTML, and the self-hosted WASM matched
`7fc91b615f6ca7f7f61497b784c8e75102751cdc84251bcadcd688aaa17c4d76`, with
`application/wasm`, gzip encoding and immutable caching. Two isolated Chromium
profiles exchanged text and a byte-exact 40,000-byte file through the actual UI
over WebRTC. Receiver reload retained the file and restored message delivery in
1,248 ms in this run. A same-identity second tab took over and remained stable
for a five-second observation. No uncaught page errors occurred. Four transport
console errors were observed around replacement/reload; guarded handling and
successful recovery were confirmed, without attributing every event to an exact
cause. This short smoke does not establish long-term or mobile reliability.

The frontend was missing the five response headers documented in
[Deployment](deployment.md); the signaling origin had its expected headers.
Applying the proposed CSP only in test-browser responses exposed inline React
boundary-repair scripts in the deployed room HTML: the browser blocked them and
reported hydration errors before recovering through client rendering. The
live CDN configuration was not changed by that compatibility test.

The follow-up frontend build uses React's static prerender API and keeps large
completed Suspense boundaries in place. It rejects script-bearing route markup
during the build. All 15 rebuilt pages passed `e2e/csp-hydration.mjs` under the
strict policy, with no inline executable scripts, uncaught errors, CSP violations
or external requests. This includes the new release/research article, client
navigation, and opening invitation consent without connecting. This corrected
build was subsequently released as `deploy-2026-09-09.2`; the completed rollout
and production checks are recorded above.

Raw reports are under `logs/deployment-check-2026-09-09/` and
`logs/csp-hydration/result.json` (local, ignored). These observations apply to
the versions, browser and paths named above; research protocols remain outside
the deployed room flow.

## Recorded acceptance for SDK 0.14.10 — 2026-09-09

The built site passed both live Chromium runners with SDK 0.14.10, actual
signaling server 0.1.4 (protocol 4), and isolated PostgreSQL. The exact vendored
archive SHA-256 is
`179188fa070445cc142bec08a0c5a192e33bad43c45684a755e6b67d70913d41`.
All 61 installed SDK files match this archive, and the self-hosted WASM matches
its packaged provenance. These are loopback measurements with synthetic data.

- UI messages traversed real WebRTC data channels. Remembered consent rejoined
  after reload in 907 ms; unattended signaling restart recovered in 3,060 ms.
- A second tab with the same identity authenticated in 711 ms. A wrong PIN
  stayed visibly failed for 120,812 ms over 120 samples, without creating more
  peer transports; correcting it through explicit retry delivered a message.
- A partially received 1 MiB file survived sender reload. Automatic and manual
  retries emitted fresh chunk frames. Cancellation remained usable across room
  navigation while retry was active, removing both the sender outbox and the
  receiver partial. No browser page errors were recorded.

The reports are `logs/desync/2026-09-09T09-21-14.784Z/result.json` and
`logs/desync/pending-ui-2026-09-09T09-23-56.589Z.json` (local, ignored).
Frontend validation also passed 134 unit tests / 458 assertions, lint,
TypeScript, client/SSR builds and 14-route prerender. The final dependency audit
reported zero known advisories. Offline upload tests verify gzip WASM bytes,
MIME/encoding, unchanged decoded integrity, and preserved deployment ordering.

## Recorded acceptance for SDK 0.14.9 — 2026-09-09

The recorded built site was checked with SDK 0.14.9, actual signaling server
0.1.3 (protocol 4), and the isolated PostgreSQL database on port 6543. The
vendored artifact has SHA-256
`61a719a28652704d1e6d599c9eed0cf394e1805d1a344e0e71320eb2423a917e`.
All 219 installed SDK library files matched the archive byte-for-byte, and
`provenance:check` confirmed its lockfile integrity and matching public WASM.

The strict pending-transfer browser run passed. Its report is
`logs/desync/pending-ui-2026-09-09T06-03-40.989Z.json` (local, ignored), which
records the artifact hash and the server's exact version. These are loopback
Chromium results with deliberate chunk-frame loss.

| Scenario                                 | Observed result                                                                                                                   |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Reload during a real 1 MiB file send     | Receiver had 222,884 of 1,048,576 bytes; the pending panel retained the original transfer and root                                |
| Automatic retry after reload             | The same identities reauthenticated and a new sending attempt emitted chunk frames before settling as pending                     |
| Manual retry and room navigation         | The retry emitted new frames, stayed in the SDK's `sending` phase, and showed “Retrying…” after leaving and returning to the room |
| Cancel while the manual retry was active | Cancel remained enabled; the sender outbox and receiver partial were removed                                                      |
| Browser errors and WASM                  | No page errors; both peers fetched the versioned self-hosted 0.14.9 WASM successfully                                             |

The broader `desync-local-stack.mjs` run also passed on this same artifact and
server version. Its report is
`logs/desync/2026-09-09T06-30-31.903Z/result.json` (local, ignored), with the
owned server log beside it. It recorded no browser page errors.

| Scenario                                    | Observed result                                                                                    |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Connect and send through the UI             | Message delivered through the real RTC data channel                                                |
| Reload with remembered consent              | The same identity rejoined and exchanged a message in 890 ms                                       |
| Kill and restart the signaling process      | Both pages verified and rejoined in 3,547 ms without focus, clicks or reloads; UI delivery resumed |
| Second tab replacing the identity responder | Authenticated in 683 ms; another 10 seconds showed no competing socket opens                       |
| One-character-wrong PIN                     | Failure remained visible for 120,945 ms across 120 samples, with one peer transport per side       |
| Correct the PIN through the retry dialog    | Authenticated and delivered a UI message                                                           |

The Node 24 build (typecheck, client, SSR and prerender), lint, provenance and
116 unit tests with 410 assertions passed against this artifact. The component
browser check also passed all five cases, including active retry state across
the chat page's keyed room remount. Build, lint and unit logs are in
`logs/followups-site-{build,lint,tests}.log` (local, ignored).

## Recorded desync results — 2026-09-08

The desync-local-stack and room-hydration checks passed against the built site
with the vendored SDK 0.14.8
artifact with SHA-256
`631bdc04b1b3591b644d48a0d63d35d20bf60af7f1d6c817e869015e7bbbc076`,
actual signaling server 0.1.2
and an isolated PostgreSQL database on port 6543. The browser runner's report
is `logs/desync/2026-09-08T15-47-27.597Z/result.json` (local, ignored), with its
server log beside it. This is a loopback Chromium measurement.

| Scenario                                    | Result                                                                                             |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Connect and send through the UI             | Message delivered over a real RTC data channel                                                     |
| Reload with remembered consent              | Same identity rejoined and exchanged a message in 882 ms                                           |
| Kill and restart the signaling process      | Both pages verified and rejoined in 3,536 ms without focus, clicks or reloads; UI delivery resumed |
| Second tab replacing the identity responder | Authenticated in 886 ms; another 10 s showed no competing socket opens                             |
| One-character-wrong PIN                     | Failure stayed visible for 120.6 s across 120 samples, with exactly one peer transport per side    |
| Correct the PIN through the retry dialog    | Authenticated and delivered a UI message                                                           |
| Saved signaling and STUN preferences        | `/r` and `/rooms` hydrated and reloaded without errors or an unrequested signaling connection      |

The complete run had no browser page errors. Every context fetched the
self-hosted 0.14.8 WASM. Before the fixes, the old SDK/site pair failed the
responder replacement and created hundreds of competing signaling sockets;
wrong-PIN failure created replacement transports. The focused hydration check
also failed before the preference snapshot fix, on all four navigation/reload
cases. Clean offline `npm ci`, provenance, the site build, 116 unit tests with
410 assertions, typecheck and lint passed.

## What 0.14.6 added, and how it was checked here

`p2party-0.14.6.tgz` is the first vendored build that ships identity backup and
restore: `createRecoverableIdentity`, `restoreIdentityFromMnemonic`,
`getIdentityBackupStatus`, `validateMnemonicWords` and
`InvalidRecoveryPhraseError` are exported from the package root and declared in
`lib/index.d.ts`. `src/protocol/identityBackup.ts` is typed against those
declarations rather than against a local copy of them, so a rename in the
library is now a compile error here; the runtime check it wraps them in stays,
because a build could ship the declarations without the code.

The derivation is the SDK's existing one-way phrase derivation: the phrase,
plus an optional password as the salt, stretched by argon2id into an Ed25519
seed. It borrows the BIP-39 English wordlist and nothing else — different
checksum, different KDF — so **no BIP-39 wallet can restore one of these
identities**, which the vendored package's own README states at
`node_modules/p2party/README.md`.

**What was measured on the built site, and what was not.** One headless-Chromium
run drove `dist/` through a static server on `:5190` and the SDK repository's
Bun relay (`p2party-js/docs/e2e/desync/relay.ts`) on `:5811`, in three browser
contexts, entirely through the rendered UI — the menu, the dialog buttons, the
composer — and asserted, in order: the backup dialog reports this device's
identity as generated at random and therefore not exportable; creating a
recoverable identity yields 24 words and a new key that replaces the random one;
"Done" is disabled until the written-it-down checkbox is ticked; a second
context joins by invite link and the edge authenticates; a message goes
byte-exact each way; that context saves the first as a contact, pinning the key
just created; the first context is **closed entirely**; a fresh context, which
had no identity of its own, types the 24 words and is shown the same key; it
rejoins the room, exchanges a byte-exact message each way, and the peer's sender
menu still shows the saved contact with **no** "identity key changed" warning.
The restored device came back under the same peer id because this relay keys
peers by public key, exactly as the real server's `peer.upsert` does.

A separate network capture of a page minting an identity on the same build
recorded three 200s for `/vendor/p2party-0.14.6/libcrypto.wasm` and zero
requests to `cdn.p2party.com`, so the cryptography those steps ran on was the
self-hosted copy, accepted by the browser under the SDK's pinned SRI.

That is one run, on one machine, over loopback, with the same Chromium build on
both sides and a relay that mirrors the real signaling server's message flow
rather than being it. It is evidence that the flow works end to end. It is not
a measurement of the derivation's strength, and it does not exercise the
optional recovery password, whose wrong value silently restores a different
identity.

## What 0.14.5 added, and how it was checked here

`p2party-0.14.5.tgz` is the first vendored build that binds a peer edge to the
DTLS certificate it was authenticated against: when the remote certificate
changes, an authenticated transport is **replaced** rather than
re-authenticated in place. It also re-dials the room after a failure teardown
(but not after a deliberate disconnect), fails a send to a peer that never
authenticates inside a bounded wait instead of hanging, and adds a signaling
heartbeat watchdog that marks a half-open socket disconnected.

Checked, when 0.14.5 was the vendored build, by grepping the then-installed
bundle (`node_modules/p2party/lib/index.js`) against the one inside
`p2party-0.14.4.tgz`, since the build is minified and only literals survive:

| Evidence in the bundle                                              | 0.14.4 | 0.14.5  |
| ------------------------------------------------------------------- | ------ | ------- |
| `"reset-in-place"` (the replace-vs-rebind decision)                 | absent | present |
| `"Peer is not authenticated on this transport: ..."` (bounded send) | absent | present |
| `45e3` (`RATCHET_GATE_WAIT_TIMEOUT_MS`)                             | absent | present |
| `25e3` (`SIGNALING_HEARTBEAT_TIMEOUT_MS`)                           | absent | present |
| `["visibilitychange", ...]` wake-event list in the watchdog         | absent | present |

**What was measured on the built site, and what was not.** A two-browser
harness froze one page's whole Chromium process tree for 20 s with its UDP
host-candidate buffers flooded — a phone asleep with the radio off — and both
pages showed the peer again and exchanged a typed message about 2 s after the
wake. That run passes on the previously vendored 0.14.4 build too, because the
app's own reconnect-on-resume (`ChatLayout.tsx`) already covers it: it is
evidence that this build works end to end, **not** evidence for the transport
binding specifically. The isolating evidence for that is the SDK's own recorded
matrix in `p2party-js/docs/e2e/desync/`, not a run from this repository.

**Known follow-up, recorded and not claimed fixed.** In the SDK's matrix, the
one arm where a frozen identity responder carries an in-flight transfer
converges in about 37 s rather than the usual few seconds, because the
surviving transport's SCTP association accepts the new streams of one side but
not the other and recovery waits out the 30 s handshake step timeout. The
outcome is correct; the latency is not yet.
