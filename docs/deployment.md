# Deployment

`npm run upload` first runs `node scripts/serverDirectory.mjs --check`, which
stops the deploy when the bundled server directory differs from what the
operators sign, when a signaling server does not speak the SDK's protocol, or
when no signaling server is listed under the key of the operator that runs the
hosted introduction stores: a room link would then have no backup way in. It
then builds the site, validates the association files, and uploads `dist/` to
the configured S3-compatible bucket. It uploads binary bodies without text
conversion, sends content-addressed assets before `index.html`, and exits
non-zero on the first failed request.

Remote pruning is disabled by default. `AWS_S3_PRUNE=true` removes stale
non-asset objects only after a successful upload. Old `assets/` objects are
retained so a client that loaded the previous entrypoint can still fetch a lazy
chunk; expire them later with a bucket lifecycle rule.

The consolidated room entry is `/r/`, with no `/rooms/` alias. When deploying
that removal, delete the obsolete `rooms/index.html` object after a successful
upload and verify that `/rooms/` returns 404. Removing a local build file does
not remove its remote copy while pruning is disabled; do not enable broad
pruning just to remove this one route.

## Hosted offline texts and notifications

1. Deploy the server and then its introduction workers using the
   [server rollout and checks](https://github.com/p2party/p2party-server/blob/master/deploy/README.md#deploy-offline-text-and-optional-web-push).
   The workers need the same Linux binary as the signaling release. Keep the
   existing paid receiver file configured if the installation uses one.
   Allow a brief interruption during the switch.
2. To offer closed-app Web Push, configure the
   [private gateway settings](https://github.com/p2party/p2party-server/blob/master/deploy/rendezvous/README.md#optional-pwa-web-push)
   before switching workers. Set the website origin to `https://p2party.com`
   for this deployment. Keep keys stable across workers and releases. Local
   alerts and text pickup work with the push relay disabled.
3. Check both feeds with the maximum cursor. The response should be an empty
   binary body. Confirm that both workers support deletion proofs and the
   public feed of cleared copies before deploying the client. With push
   enabled, also check the public key using the
   website Origin header. The server rollout includes both checks.
4. In the website checkout run `npm ci` with scripts enabled and run
   `npm run provenance:check`. The lockfile pins the registry package.
   The install script applies `vendor/rooms-0.1.9-offline.patch` locally.
   The upstream digest check covers the original package. Review changes to
   the [Rooms patch](#rooms-patch) separately. This deployment needs no npm
   publish or release tag.
5. Run `npm run upload` with the configured local `.env`. For a web-only
   release without the Android signing certificate, use the explicit
   [association file setting](#association-files). Check `/sw.js`, both new
   blog routes and the sitemap after the upload.

Use a private test room to check two updated browsers with an older invitation
and a compact invitation. Send a live text, close the recipient tab after
opting into **Remember rooms on this device**, send a second text and wait for
**Stored for pickup**. Close the sender too. Resume once on the same device
and check that the second text appears once. After verified pickup, each
validator should accept the deletion request with HTTP 204. Do not log its
proof. The operator can link the requesting IP to the deleted copy. Check
that the copy disappears from both feeds on the isolated local stack.
With push enabled, also test
permission, receipt of a generic alert while closed and notification clicks.
The [local browser scenario](browser-testing.md) exercises pickup without
contacting production.

## Rooms patch

The website uses the registry versions in the lockfile. The patch updates
only `node_modules/@p2party/rooms/lib`. It includes delivery status and
offline text scheduling, file acknowledgments and lazy loading of saved
attachments. Other packages and the self-hosted WASM stay at their pinned
versions.

Both postinstall and the provenance check compare every installed filename and
file digest with the reviewed Rooms build. To reproduce it, use disposable
directories for both builds.

1. Install the site's lockfile with `npm ci --ignore-scripts` in a fresh copy.
   This gives the original Rooms 0.1.9 archive as the comparison baseline.
2. Use [SDK commit e44677b](https://github.com/p2party/p2party-js/commit/e44677b13b9abc332b2bf806b69c22f998d426ad).
   Install the locked dependencies, build the pinned WASM and run
   `npm run dist -w @p2party/crypto -w @p2party/protocol -w @p2party/session -w @p2party/net`
   to provide the required type declarations. Run `npm run dist -w @p2party/rooms` with
   `P2PARTY_OUTPUT_DIR` pointing to an empty staging directory's `lib`
   subdirectory. Copy the original installed `rooms/package.json` into that
   staging directory and retain the original `lib/package.json.mjs` there
   so both report 0.1.9. Run the SDK's `preparePackageDeclarations` from
   `scripts/packageDeclarations.mjs` with `packageRoot` set to the staging
   directory. This keeps only declarations reachable from the package exports.
3. Generate a single Git patch from the original installed `lib` to the
   staged `lib` with paths under `node_modules/@p2party/rooms/lib/`.
   Review that diff separately from the upstream release digest checks.
4. In a fresh website copy, run `npm ci` with scripts enabled. Compare the
   entire installed Rooms `lib` directory byte for byte with the staged one.
   Check the staged directory using `verifyRooms(stagedLibPath)` from
   `scripts/roomsIntegrity.mjs`. For a new patch, derive its pin with
   `roomsDigest(stagedLibPath)` after reviewing the diff. Run
   `node scripts/sdkSizes.mjs --write`, `npm run provenance:check`, the
   tests and the web build. Repeat from a clean install after any patch change.

## Public address lookup

On 3 December 2026 both authoritative DNS servers returned `128.140.33.52` (A)
and `2a01:4f8:1c1b:72e4::1` (AAAA) for `stun.p2party.com`, with a 300-second
TTL. From one Mac with routed IPv6, a STUN Binding request to that IPv6 address
on UDP port 3478 received a success response in 61 ms. The transaction ID matched
and the mapped address was IPv6. This checks the production lookup listener
from that network. The room trials use an isolated lookup server and two browser
profiles. [Room measurements](validation-history.md)

## Association files

The Apple association is tracked at
`public/.well-known/apple-app-site-association` and is restricted to `/r` and `/r/`.

Android verified links remain blocked until the production signing certificate
exists. Copy `docs/assetlinks.json.example` to
`public/.well-known/assetlinks.json`, replace the placeholder with the
production certificate's uppercase, colon-separated SHA-256 fingerprint, and
leave `AWS_S3_REQUIRE_ANDROID_APP_LINKS=true`. The deploy command fails closed
when the file is absent or malformed. Setting the variable to `false` emits a
warning and deliberately deploys without verified Android links.

## Response headers

The uploader sets binary-safe `Content-Type` and cache policy metadata. Configure
these response headers at the CDN or reverse proxy; S3 `PutObject` cannot set
them as standard HTTP response headers:

```text
Content-Security-Policy: default-src 'self'; base-uri 'none'; object-src 'none'; form-action 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; connect-src 'self' https: wss:; worker-src 'self' blob:; manifest-src 'self'; frame-ancestors 'none'
Permissions-Policy: camera=(self), geolocation=(), payment=(), usb=(), microphone=(self)
Referrer-Policy: no-referrer
Strict-Transport-Security: max-age=63072000; includeSubDomains; preload
X-Content-Type-Options: nosniff
```

The host must serve `index.html` for a direct request to `/r`; the room
capability remains in the URL fragment and is therefore not part of that HTTP
request.

The bucket uses `index.html` for directories and the prerendered `404.html` for missing objects. The error page carries `noindex` and omits the canonical URL. Check a fresh missing URL after changing hosting. Cloudflare redirects HTTP and the www hostname to the canonical HTTPS origin before serving HTML. No browser script is needed for that upgrade.

### Cloudflare configuration

The server repository manages this
[Response Header Transform Rule](https://developers.cloudflare.com/rules/transform/response-header-modification/)
in `deploy/terraform/p2party_frontend_headers.tf`. It matches only
`(http.host eq "p2party.com")` and sets the five headers above; signaling keeps
its own Caddy headers. Follow that repository's `deploy/README.md` for ownership
checks, planning and activation rather than creating a second dashboard rule.

Both `manage_frontend_response_headers` and `frontend_response_headers_enabled`
default to `false`. The Cloudflare token needs zone-scoped **Transform Rules →
Edit** permission in addition to DNS access. Terraform reads the current phase
and refuses a differently named ruleset or additional unmanaged rules, preserving
existing configuration until ownership is reconciled. Deploy this frontend's
CSP-compatible build and run its browser checks before activating the rule.

Earlier frontend builds emitted inline React boundary-repair scripts on room
pages. Enforcing this CSP on those builds produces hydration errors. The current
static renderer resolves the page before output, keeps large completed boundaries
in place, and rejects script-assisted markup at build time. It does not require
inline JavaScript permission or a fixed nonce.

Uploading HTML or adding S3 object metadata does not install this edge rule.
`frame-ancestors` must be delivered in the CSP response header; a document meta
tag cannot supply that protection. Verify the public response after applying
the reviewed Terraform plan, including a direct room request:

```bash
curl -sS -D - -o /dev/null https://p2party.com/
curl -sS -L -D - -o /dev/null https://p2party.com/r
```

## Installing the site as an app

`public/manifest.webmanifest` and `public/sw.js` make the site installable.
Chrome offers an install only for a site whose worker answers page loads, and
`sw.js` is that worker. `src/lib/serviceWorker.ts` registers it, in the
production web build only and after the page has loaded, so it never competes
with the first paint. The Capacitor apps never register it, although `sw.js` is
copied into their bundle unused. The file must stay at the site's root, because
a worker's scope cannot be wider than its directory. The uploader serves it
with `Cache-Control: no-cache, no-store, must-revalidate`, and the registration
asks the browser to skip its own HTTP cache for it, so a change reaches a
visitor at their next visit. The CSP above already allows the worker
(`worker-src 'self'`) and the manifest (`manifest-src 'self'`).

The worker answers a page load with the network's own response and keeps a copy
of it, and the files the room needs, so that a room page opens without a
connection. A build derives what it keeps from its own output:
`scripts/buildServiceWorker.mjs`, the last step of `npm run build`, reads the
prerendered pages and Vite's manifest and writes the lists between the
`precache:begin` and `precache:end` comments of `dist/sw.js`. Nothing in
`public/sw.js` names a hashed file, so a build that adds, renames or drops a
chunk needs no change there.

- **Core**, fetched while the worker installs: the pages `/` and `/r/`,
  what those pages load (scripts, styles, manifest, icons, the stylesheet's
  fonts) and the self-hosted `libcrypto.wasm`. If any of it cannot be fetched
  the install fails, nothing is left behind and the previous worker stays.
- **More**, fetched after the worker has taken over, and skipped where the
  browser sets Save-Data: the other chunks a room loads, among them the
  room's own code, which the entry only imports once a room is opened, and the
  install icons. Pages and the text of the site's guides are not here; the
  entry names them all as dynamic imports, and `LEFT_TO_THE_NETWORK` in
  `scripts/serviceWorkerManifest.mjs` keeps them out. A first visit stores
  about 1.3 MB of core (0.4 MB compressed) and about 3.4 MB more (1.5 MB
  compressed).
- **Version**: a digest of the path and bytes of every file kept, so a changed
  build, even one that keeps a file's name, is a new worker with a new
  `p2party-app-<version>` cache. The new worker deletes every other
  `p2party-app-*` cache when it activates. Because `sw.js` is served uncached
  and registered with `updateViaCache: "none"`, a visitor receives it at their
  next visit.
- **Pages** are network-first: a visitor online gets the host's page, and the
  kept copy answers only when the network fails, answers 5xx, or takes more than
  four seconds. A copy is filed under the path alone and kept only for a path
  that is a page of the site, from a 200, same-origin, unredirected HTML answer.
  A hashed file is cache-first, which is safe because its name changes with its
  bytes.
- Never kept or answered: `/wallet/`, other origins, non-GET requests, range
  requests and any path the build did not list. A fragment never reaches a
  worker.

`uploadAllToS3.mjs` refuses to publish a `dist/sw.js` that was not stamped, or
that lists a file `dist/` does not have, because the first keeps nothing and the
second never finishes installing. After `vite build` on its own, run
`node scripts/buildServiceWorker.mjs`. A development server and an unstamped
worker behave as the worker did before: it passes pages through, keeps nothing
and deletes the caches an earlier worker made.

When a page load fails because the device is offline and no copy was kept, the
worker answers with a short page that the visitor's own browser builds: status
503, `noindex`, and a Content-Security-Policy of its own that allows one inline
style and one hashed script, since the Cloudflare rule cannot add headers to a
response made inside the browser. An error that the server itself sends, such as
a 404, passes through unchanged. The page appears only when the request fails to
reach the server at all and the page was not kept.

`src/components/InstallBanner.tsx` offers the install. It is drawn in the
browser only, never in the prerendered HTML. On a phone or tablet whose browser
sends `beforeinstallprompt` (Chrome on Android), the browser's own prompt is
held back and the banner's Install button opens it. Safari on an iPhone or iPad
has no prompt to open, so the banner's How to install button shows three steps
instead: Share, Add to Home Screen and Add. Desktop browsers, other iOS
browsers and an app that is already installed get no banner. Turning the banner
away, or declining Chrome's dialog, stores the time of that choice under
`p2party.install-offer.v1` in local storage and keeps the banner away for 30
days. Nothing is sent to a server.

The manifest lists the cat on a transparent ground (purpose `any`) and on the
app icon's orange tile (purpose `maskable`), at 192 and 512 pixels.
`/apple-touch-icon.png` is the orange tile at 180 pixels. The favicon is the
same orange tile with the cat inside it: `scripts/siteLogo.mts` draws it,
`scripts/buildWallet.mjs` writes it as the content-addressed
`wallet/assets/favicon-<hash>.svg`, and the `site-favicon` plugin in
`vite.config.ts` points `index.html` at that file. Google Search shows BMP, GIF,
ICO, PNG, JPEG, PPM and TIFF favicons, not SVG, and wants one stable address, so
the site's pages also link `/favicon.ico` and `/apple-touch-icon.png`, which
keep their names. The wallet, a separate app with its own head, links only the
SVG. When the artwork changes, build the site and rebuild `public/favicon.ico`
from the new SVG:

```bash
for size in 16 32 48; do
  inkscape dist/wallet/assets/favicon-*.svg --export-type=png \
    --export-width=$size --export-height=$size --export-filename=/tmp/favicon-$size.png
done
magick /tmp/favicon-16.png /tmp/favicon-32.png /tmp/favicon-48.png public/favicon.ico
```

## Verify a deployment

The uploader sets `Cache-Control: no-cache, no-store, must-revalidate` on
`robots.txt`, `sitemap.xml` and `sw.js`. Check their ordinary public URLs after
a release. A previous cache entry can keep its old lifetime until expiry or an
edge purge; before the first release that shipped `sw.js`, the edge may have
kept the 404 page that the missing file returned. The crawler rules cover the
exact `/r` path, its query strings and descendants. Other paths
beginning with `/r` remain crawlable.

```bash
curl -fsS -D - https://p2party.com/robots.txt
curl -fsS -D - https://p2party.com/sitemap.xml
curl -fsS -D - -o /dev/null https://p2party.com/sw.js
```

`sw.js` must answer 200 with a JavaScript content type. An HTML 404 means the
file is not served from the root.

For the scoped packages release, install the locked versions and verify the
SDK archives and the site's copy of the WebAssembly before deploying.
The signed directory must point to a signaling server that speaks protocol 8.
After the upload, compare the live WebAssembly with the one in the checkout.

```bash
npm ci
npm run provenance:check
npm run upload
curl -fsS https://signaling.p2party.com/health | jq -e '.status == "ok" and .protocolVersion == 8'
version=$(node -p 'require("./package.json").dependencies["@p2party/crypto"]')
curl -fsS --compressed "https://p2party.com/vendor/p2party-${version}/libcrypto.wasm" | cmp - "public/vendor/p2party-${version}/libcrypto.wasm"
```

The WASM response should use `application/wasm`, gzip encoding, and immutable caching.
The HTML entrypoint should remain uncached so a newly deployed page can select
the current content-addressed assets.

**Rolling back after the cutover.** The SDK of this release, 0.24.0, moves
the browser's identity database to schema version 27 the first time a page of
the site opens it, and deletes every store but the identity's. Sites built on
earlier SDKs open it at version 26 or lower, which the browser refuses. So once
a browser has opened the site built on 0.24.0, an older site cannot open its
identity database: the identity is unreadable there, not lost, until the site
moves forward again. Weigh a rollback of the site after the cutover against
that: everyone who opened the new site in the meantime would have no identity
on the old one until the next deploy.

Open a fresh browser profile and use a new invitation to check delivery between
two test peers, one small file, reload recovery, and a second tab sharing one
identity. Explicitly leave the test room with each active identity, then close
the test peers. Keep restart, fault-injection, large transfer, and load tests on
the disposable local stack described in
[Browser testing](browser-testing.md).

On 2026-09-09, frontend tag `deploy-2026-09-09.2` was deployed before the
Cloudflare rule was activated. The reviewed Terraform apply created one ruleset,
changed no other resources and destroyed none; a subsequent full plan reported
zero changes. All five headers above are now present on the public frontend.

An actual production Chromium check verified all 15 pages and 66 distinct
page/asset responses with the expected headers, without injecting or rewriting
responses. No executable inline scripts, CSP violations or uncaught page errors
occurred, and homepage-to-blog-to-article navigation passed. A separate room smoke
confirmed WebRTC text and byte-exact file delivery, reload persistence and
same-identity tab replacement under the live policy. See
[Validation history](validation-history.md) for measurements and limitations.
