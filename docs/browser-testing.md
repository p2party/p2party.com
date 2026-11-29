# Browser testing

The `e2e/` runners use Playwright and Chromium. Install the browser once with
`npx playwright install chromium`, build the site with `npm run build`, and
serve it with `npm run preview -- --host 127.0.0.1 --port 5840 --strictPort`.
Browser tests are separate from CI's unit tests and static build.

## Cold page loads

On November 29 we compared the previously deployed website at `d36236f` with the build at `f1542ff`. Both used the same local HTTP/2 server, TLS and Zstandard compression. Chromium used a fresh browser profile per visit, a 412 × 823 viewport, fourfold CPU throttling, 165 ms network latency, 8.1 Mbit/s downstream and 1.35 Mbit/s upstream. We alternated both builds for each route, discarded the first pair, and took the median of the next four. First contentful paint came from the browser's paint timing entries. The React reading marks the first commit, measured from navigation start.

| Route                        | First contentful paint, earlier → released | First React commit, earlier → released |
| ---------------------------- | -----------------------------------------: | -------------------------------------: |
| Rooms                        |                               506 → 652 ms |                         1,316 → 942 ms |
| Field note, “The 64 KiB lie” |                               542 → 548 ms |                           979 → 610 ms |

Rooms painted its first content 146 ms later and reached the first React commit 374 ms earlier. On the field note, the paint readings were 6 ms apart. The measurements cover cold visits on one machine. A physical handset, a warm cache or a different network can give different results.

We repeated the four measured visits on an unthrottled 1440 × 900 desktop profile, using a frozen copy of each build. Rooms painted in 70 → 64 ms and reached its first React commit in 100 → 96 ms. The field note painted in 84 → 72 ms and reached its first commit in 93 → 69 ms.

To check recovery after a recipient backgrounds its tab, point the runner at
the built site and a disposable local signaling stack. Start the signaling
process from a server source archive (`P2PARTY_SERVER_DIR`) against a throwaway
database. The runner uses the existing loopback server and two fresh profiles.

```sh
APP_URL=http://127.0.0.1:5840 SIGNALING_URL=ws://127.0.0.1:5841/ws \
  node e2e/room-retry-memory.mjs
```

Invitation links from Copy, Share and the QR code always name
`https://p2party.com`, whatever origin serves the page. To have them name a
local preview or development server instead, set the one build-time variable
`VITE_INVITE_ORIGIN`, for example
`VITE_INVITE_ORIGIN=http://127.0.0.1:5840 npm run build` or
`VITE_INVITE_ORIGIN=http://localhost:3000 npm run dev`. Only its origin is
used.

The standalone room QR, dialog-layout and chat-scroll runners also use Firefox
and WebKit. Install them with `npx playwright install firefox webkit`, then run
`node e2e/room-qr.mjs`. The QR runner bundles the real component, serves its own local fixture with the production
CSP, and makes no signaling connections.

Use disposable signaling state on dedicated local ports. Explicitly set a local
`SIGNALING_URL`; the older runners otherwise inherit the app's server default.
Do not run against production or a developer's regular database. For
the loopback transfer and mesh tests, set `STUN_URL` to a local STUN listener.
The release run used `stun:127.0.0.1:15940` with coturn in STUN-only mode.
This gives each browser a usable ICE candidate on machines that suppress
local host candidates.

| Runner                       | Coverage                                                                                                                                                                                                                                                                                                     |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `run.mjs`                    | Two-peer text/files, OPFS reload, retransmission, cancellation, reconnection, and data-channel transport                                                                                                                                                                                                     |
| `release-upgrade.mjs`        | 64 MiB transfer across a sender reload, authenticated sender history, signaling v5 departure and room file cleanup                                                                                                                                                                                           |
| `mesh-and-pin.mjs`           | Three-peer delivery, recovery after explicit PIN re-entry, and the retry countdown for persisted backoff                                                                                                                                                                                                     |
| `desync-local-stack.mjs`     | Built UI, signaling restart, responder replacement, remembered consent, and wrong-PIN recovery                                                                                                                                                                                                               |
| `room-wiring.mjs`            | The room view and the rooms list from their real components: the unreachable-server notice, its countdown, Try now and recovery, the tab's title alone and with one other person, what the sender menu and the Verify dialog say about a saved key and an unsaved one, and each kind of last-message preview |
| `route-loading.mjs`          | The route table, router and links with pages whose code arrives on cue: the page stays mounted while the next route's code loads; pointing at, focusing or touching a link fetches each chunk of its route once; idle fetching of likely routes only on an unmetered connection without Save-Data            |
| `pending-transfers.mjs`      | React pending-transfer panel with controlled SDK promises, including cancellation during retry and room remount                                                                                                                                                                                              |
| `pending-transfers-live.mjs` | Real partial transfer, sender reload, automatic/manual retries, room navigation, and durable cancellation                                                                                                                                                                                                    |
| `room-hydration.mjs`         | Saved signaling/STUN preferences, navigation, and hydration without an unrequested connection                                                                                                                                                                                                                |
| `csp-hydration.mjs`          | All prerendered pages hydrate with strict CSP, without inline scripts or production requests                                                                                                                                                                                                                 |
| `room-retry-memory.mjs`      | Two local Chromium profiles pause and resume the recipient twice, deliver 64 pending messages and three ordinary messages, and count the sender’s live WebAssembly memories at each step.                                                                                                                    |
| `newcomer-room.mjs`          | A newcomer's room in two profiles: one dialog, the link from the panel, text and files, reload, Back/Forward, bookmarks, the local address, and where the invitation stays                                                                                                                                   |
| `developers-example.mjs`     | The `/developers/` two-browser example, exactly as the page shows it, exchanges a message through a local signaling server                                                                                                                                                                                   |
| `room-qr.mjs`                | Three-engine QR rendering, blocked canvas extraction, permission recovery without reload, PNG downloads and async cancellation                                                                                                                                                                               |
| `dialog-layout.mjs`          | Seven widths plus landscape: scrollable dialogs, keyboard overlays/panning, reachable actions, nine room/identity/contact dialogs, nested menus and focus                                                                                                                                                    |
| `chat-scroll.mjs`            | Seven widths plus landscape: visible messages, reader anchors, async bubble growth, room/channel changes, drafts, keyboard geometry and pending transfers                                                                                                                                                    |
| `packet-trace.mjs`           | Scheduled-cover packet sizes and rates on loopback                                                                                                                                                                                                                                                           |
| `correlation-check.mjs`      | Packet-size classes near transfer completion on loopback                                                                                                                                                                                                                                                     |

For a running local signaling server:

```bash
SIGNALING_URL=ws://127.0.0.1:5841/ws node e2e/developers-example.mjs
```

```bash
APP_URL=http://127.0.0.1:5840 \
SIGNALING_URL=ws://127.0.0.1:5841/ws \
node e2e/newcomer-room.mjs
```

```bash
APP_URL=http://127.0.0.1:5840 \
SIGNALING_URL=ws://127.0.0.1:5841/ws \
node e2e/run.mjs
```

The three standalone UI runners build the actual React components with controlled
SDK boundaries and serve their own loopback fixtures. They need no database or
signaling server. Run `node e2e/dialog-layout.mjs` and `node e2e/chat-scroll.mjs`
directly; the layout fixtures compile the current site CSS. Reports and screenshots
are written under ignored `logs/dialog-layout/`, `logs/chat-scroll/` and
`logs/room-qr/`.

The responsive matrix includes widths 320, 360, 390, 430, 768, 1024 and 1440px,
plus short landscape views. Keyboard checks shrink and pan `visualViewport`
without changing the layout viewport, then dismiss it and verify recovery.
Assertions check visible message geometry and whether controls can be reached
and clicked after scrolling, rather than relying on DOM presence alone.

Desktop WebKit and injected viewport events do not reproduce the native iOS
keyboard or Safari permission UI. On an iPhone, also exercise keyboard open/close,
predictive-text changes, rotation, pinch zoom, long drafts, history scrolling,
incoming messages, and scrolling to each dialog's final action. Check that the
home-indicator inset returns after keyboard dismissal and that text selection or
VoiceOver scrolling can leave the live edge. Firefox canvas extraction is blocked
at the API boundary in the QR fixture; the browser's permission chrome is not
automated. These limits remain explicit in release validation.

The two live stack runners can start and stop their own sibling
`p2party-server` process against an already migrated, disposable PostgreSQL
database. `P2PARTY_SERVER_DIR` points them at a copy of the server instead, for
example a `git archive` of its branch unpacked in a scratch directory with its
dependencies installed, so that nothing runs in a server checkout whose working
tree holds private configuration:

```bash
APP_URL=http://127.0.0.1:5840 \
DATABASE_URL='postgresql://p2party_e2e@127.0.0.1:6543/p2party_followups?sslmode=disable' \
node e2e/desync-local-stack.mjs

APP_URL=http://127.0.0.1:5840 \
DATABASE_URL='postgresql://p2party_e2e@127.0.0.1:6543/p2party_followups?sslmode=disable' \
node e2e/pending-transfers-live.mjs
```

These fixtures reject database port 5432 and an existing server listener, stop
only the child they own, and start Bun with `--no-env-file` so the server
checkout's credentials cannot enter the fixture. They default a validated
loopback database to `sslmode=disable` only when no explicit SSL mode was given.
Reports and server logs stay under ignored `logs/desync/`.

The packet runners need `tcpdump`, `tshark`, and capture permission for `lo0`.
Read each runner's configuration and limits before using its results. Loopback
measurements cover one preset and payload size; they do not prove traffic
indistinguishability or bound recovery time on real networks.

After changes to rendering or response headers, run `node e2e/csp-hydration.mjs`
against the local preview. It applies the documented CSP to test-browser
responses, blocks external requests, checks every prerendered route for
hydration errors and policy violations, and opens the invitation consent dialog
without connecting. The renderer also rejects script-assisted route markup
during the build. These checks do not configure headers on the deployed CDN.

The preview server serves each prerendered route and redirects `/r` to `/r/`,
matching the bucket's directory behavior. Do not replace it with a generic SPA
fallback when checking hydration. See `tests/previewParity.test.ts`.

Previous measurements and exact artifact hashes are preserved in
[Recorded validation history](validation-history.md).
