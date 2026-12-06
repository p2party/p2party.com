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
`public/.well-known/apple-app-site-association` and is restricted to `/r`.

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
Permissions-Policy: camera=(), geolocation=(), payment=(), usb=(), microphone=(self)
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

## Verify a deployment

The uploader sets `Cache-Control: no-cache, no-store, must-revalidate` on
`robots.txt` and `sitemap.xml`. Check their ordinary public URLs after a release.
A previous cache entry can keep its old lifetime until expiry or an edge purge.
The crawler rules cover the exact `/r` and `/rooms` paths, their query strings
and descendants. Other paths beginning with `/r` remain crawlable.

```bash
curl -fsS -D - https://p2party.com/robots.txt
curl -fsS -D - https://p2party.com/sitemap.xml
```

For the one-room release (SDK 0.24.0, signaling server 0.13.0 with protocol
8), in this order:

1. Tag and push the SDK release `v0.24.0`, publish its GitHub release with
   the tarball, and vendor that tarball with `node scripts/vendorSdk.mjs`:
   the site's pages link to files at that tag.
2. Have signaling sign its descriptor with the key of the operator that runs
   the introduction stores, deploy server 0.13.0, and check its health.
3. Regenerate the bundled directory with
   `node scripts/serverDirectory.mjs --write` and commit it.
   `npm run upload` refuses to deploy until `--check` passes.
4. Set `signaling.deployed` to `true` in `src/content/releases.json`, which
   drops "(ready, not deployed)" from the developers guide's version table.
   Deploy the site, then compare the served WASM with the copy approved in
   the release checkout:

```bash
curl -fsS https://signaling.p2party.com/health | jq -e '.status == "ok" and .version == "0.13.0" and .protocolVersion == 8'
npm run provenance:check
curl -fsS --compressed https://p2party.com/vendor/p2party-0.24.0/libcrypto.wasm | cmp - public/vendor/p2party-0.24.0/libcrypto.wasm
```

The WASM response should use `application/wasm`, gzip encoding, and immutable caching.
The HTML entrypoint should remain uncached so a newly deployed page can select
the current content-addressed assets.

**Rolling back after the cutover.** The SDK of this release (0.24.0-room.7
and later) moves the browser's identity database to schema version 27 the
first time a page of the site opens it, and deletes every store but the
identity's. Sites built on earlier SDKs open it at version 26 or lower, which
the browser refuses. So once a browser has opened the site built on room.7,
an older site cannot open its identity database: the identity is unreadable
there, not lost, until the site moves forward again. Weigh a rollback of the
site after the cutover against that: everyone who opened the new site in the
meantime would have no identity on the old one until the next deploy.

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
