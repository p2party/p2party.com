# Browser testing

The invitation and saved-room tests in `npm test` use Playwright. Install the
browsers once with `npx playwright install chromium webkit`. For the separate
`e2e/` runners, build the site with `npm run build` and
serve it with `npm run preview -- --host 127.0.0.1 --port 5840 --strictPort`.

## Offline text pickup

Run `SCENARIOS=offline-pickup BROWSERS=chromium VIEWPORTS=390x700 P2PARTY_SERVER_ARCHIVE=/path/to/server-copy bash e2e/one-room-stack.sh` against a disposable server checkout. The runner creates a local database and uses both validator hosts. The guest enables **Remember rooms on this device** and closes the tab without choosing **Leave room**. After both hosts accept the text and the sender disconnects, the guest selects **Resume room** and checks that the text appears exactly once. The test waits for both validators to accept the deletion proof, then checks that both local text feeds are empty. Run `npm run build` afterwards to restore the normal site configuration.

`bun test tests/rememberRoom.test.mjs` exercises the one-use return key in Chromium and WebKit without a server or a WebRTC connection. It checks ordinary tab closure, concurrent attempts to resume, expiry, damage to the encrypted record and turning off the preference.

## Invitations and notifications

`bun test tests/memberInvitationConsent.test.mjs` decodes a compact room QR at phone width in Chromium and checks that it opens the same invitation without contacting the introduction services before **Join**. It also checks Web Push opt-in and unsubscribe through the Settings screen with a simulated subscription and relay. The separate `qr-doorway.mjs` runner uses a simulated camera for animated codes. Physical camera focus and push delivery to a closed app require device testing.

## Concurrent rooms

`/r/` is the only room route. `SCENARIOS=room-identity,room-link,words,words-reload,coordinator-reload,retired-saved-rooms` checks the consolidated entry, identity dialogs, short `#invite=` URLs, reload claims and the saved-room notice. `/rooms/` is deliberately not an alias.

To exercise two active rooms in one browser profile, run `SCENARIOS=two-rooms BROWSERS=chromium P2PARTY_SERVER_ARCHIVE=/path/to/p2party-server bash e2e/one-room-stack.sh`. Two tabs share the same origin storage and join two independent peers. Both rooms send text and files concurrently. The test checks the four downloaded files against their SHA-512 digests, including two with the same filename. It checks all four transcripts, reloads one tab and closes it while the other room continues exchanging messages.

## Cold page loads

On November 29 we compared the previously deployed website at `d36236f` with the build at `f1542ff`. Both used the same local HTTP/2 server, TLS and Zstandard compression. Chromium used a fresh browser profile per visit, a 412 × 823 viewport, fourfold CPU throttling, 165 ms network latency, 8.1 Mbit/s downstream and 1.35 Mbit/s upstream. We alternated both builds for each route, discarded the first pair, and took the median of the next four. First contentful paint came from the browser's paint timing entries. The React reading marks the first commit, measured from navigation start.

| ---------------------------- | -----------------------------------------: | -------------------------------------: |

Rooms painted its first content 146 ms later and reached the first React commit 374 ms earlier. On the field note, the paint readings were 6 ms apart. The measurements cover cold visits on one machine. A physical handset, a warm cache or a different network can give different results.

We repeated the four measured visits on an unthrottled 1440 × 900 desktop profile, using a frozen copy of each build. Rooms painted in 70 → 64 ms and reached its first React commit in 100 → 96 ms. The field note painted in 84 → 72 ms and reached its first commit in 93 → 69 ms.

Invitation links from Copy, Share and the QR code always name
`https://p2party.com`, whatever origin serves the page. To have them name a
local preview or development server instead, set the one build-time variable
`VITE_INVITE_ORIGIN`, for example
`VITE_INVITE_ORIGIN=http://127.0.0.1:5840 npm run build` or
`VITE_INVITE_ORIGIN=http://localhost:3000 npm run dev`. Only its origin is
used.

The standalone dialog-layout and chat-scroll runners also use Firefox and
WebKit, and install-offer uses WebKit. Install them with
`npx playwright install firefox webkit`.

Use disposable state on dedicated local ports above 5000. Do not run against
production or a developer's regular database.

| Runner                    | Coverage                                                                                                                                                                                                                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `route-loading.mjs`       | The route table, router and links with pages whose code arrives on cue: the page stays mounted while the next route's code loads; pointing at, focusing or touching a link fetches each chunk of its route once                                                                |
| `csp-hydration.mjs`       | All prerendered pages hydrate with strict CSP, without inline scripts or production requests                                                                                                                                                                                   |
| `retired-group-links.mjs` | Links to retired rooms, words-and-PIN ones included, show the older-format notice on the website and in the saved client, with no request beyond the static page                                                                                                               |
| `install-offer.mjs`       | The install offer and the site's worker: Android's own dialog and the 30-day snooze, the iOS steps, the kept pages and files, a room page opening with the host down or the device offline, the wallet left alone, and every surface of the offer and the pages white or black |
| `qr-doorway.mjs`          | The saved offline client's room-code and guest-reply QR frames, camera round trip, two-way messages, zero HTTP requests, and light/dark layouts at phone and desktop sizes                                                                                                     |
| `dialog-layout.mjs`       | Seven widths plus landscape: scrollable dialogs, keyboard overlays/panning, reachable actions, the settings, room setup and identity dialogs, nested menus and focus                                                                                                           |
| `chat-scroll.mjs`         | Seven widths plus landscape, on the room page: visible messages, reader anchors, async bubble growth, room changes, reload, drafts and keyboard geometry                                                                                                                       |

The production build registers `/sw.js`. Once it controls a page, the worker
answers that page's reloads itself, past any `context.route` that adds a header
or rewrites a document. A runner that does either creates its context with
`serviceWorkers: "block"`, as `csp-hydration.mjs` and `one-room.mjs` do, or it
would pass without the change in place. `install-offer.mjs` is the one runner
that lets the worker run. It serves `dist/` itself on a loopback port above
5000, needs no preview server, and runs as `node e2e/install-offer.mjs`.

The two standalone UI runners build the actual React components with controlled
SDK boundaries and serve their own loopback fixtures. They need no database or
signaling server. Run `node e2e/dialog-layout.mjs` and `node e2e/chat-scroll.mjs`
directly; the layout fixtures compile the current site CSS. Reports and screenshots
are written under ignored `logs/dialog-layout/` and `logs/chat-scroll/`.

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
VoiceOver scrolling can leave the live edge. These limits remain explicit in
release validation.
