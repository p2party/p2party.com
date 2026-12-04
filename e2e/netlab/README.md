# Room network lab

Two browsers run in separate Linux network namespaces. Each gets one Ethernet interface and its own NAT router. A fifth namespace runs the built website, signaling, two independently keyed introduction stores, a sponsored gateway, STUN and a disposable PostgreSQL database. The lab has no uplink to the host or the internet. Each browser uses the normal website, store and signaling names, which resolve only to the local stack. The controller reaches the browsers through Unix sockets. Every listening service uses a port above 5000.

## Run a row

The December 3 runs used the built website, server commit `ace40bc` and the store source pinned by that server’s deployment manifest. The test runs as an ordinary Linux user and needs root privileges to create, enter and remove the disposable namespaces. The `loopback` row runs four existing client regressions with a default route into the isolated router. GitHub Actions was disabled for the website repository when these measurements were taken. [Measured rows](../../docs/validation-history.md)

Run `npm run e2e:netlab` with no row arguments for the full local matrix, then run `npm run e2e:netlab -- loopback` for the four client regressions. The matrix appends each measured or pending trial to `NETLAB_RESULTS` and exits with an error when a trial fails. The December 3 baseline had 12 passing trials, eight failures and six pending relay trials.

To repeat on Linux, build the website with its locked dependencies and run the server’s `deploy/rendezvous/build.sh` against its pinned store source. Install the site’s Playwright Chromium, nginx, coturn, dnsmasq-base, PostgreSQL, iproute2 and nftables. The runner needs passwordless sudo to enter the test namespaces. Set `NETLAB_SERVER` to the server checkout and `NETLAB_BUILD` to the directory containing the built store, gateway and WASM. The script prints the JSON-lines result file or appends to the absolute path in `NETLAB_RESULTS`.

```sh
node e2e/netlab/matrix.mjs --list
npm run e2e:netlab -- cone symmetric-restricted slow clock-behind clock-ahead dual-stack
npm run e2e:netlab -- loopback
```

## What is measured

A cone router preserves the UDP mapping and accepts packets from another endpoint once the local port has been used. A restricted router preserves the mapping and accepts responses from the remote address and port the peer contacted. A symmetric router assigns a fresh external port for a new destination and filters incoming traffic by endpoint. Two independent UDP reflectors exercise both mapping and filtering before any browser starts. The qdiscs limit uploads and downloads. Each origin adds half the requested round-trip delay. One row gives the first peer a routed IPv6 benchmarking address while the second peer has only IPv4. [NAT mapping and filtering](https://www.rfc-editor.org/rfc/rfc4787) · [Linux NAT flags](https://netfilter.org/projects/nftables/manpage.html)

Each peer measures its median round trip over three UDP requests and its TCP download and upload rates over a million bytes each. A local DNS server answers for the test hosts and has no upstream. A separate browser on each peer must gather a reflexive candidate using the shipping STUN hostname before the room trial starts in a fresh browser. These checks caught an early fixture error where HTTPS worked and Chromium’s WebRTC hostname lookup failed.

Both dual-stack trials require the first peer to reach the hub over IPv6 and the second to have only an IPv4 route. The ordinary first-visit trial checks delivery with browser address privacy enabled. The second additionally requires the host’s report to recognize the global IPv6 candidate, exercising the address-lookup decision. Microphone permission on that peer exposed the numeric address in Chromium 159. The site does not request or capture audio.

Each row exercises a room kept by the server and a room kept by members. A successful delivery means both recipients saw the other person’s text and downloaded a 1,000,000-byte file with the sender’s SHA-512. Reports record the selected candidate types and first acknowledgment. The gateway database supplies the number of sponsored bookings spent. A named room should spend zero and a member-kept room one. The clock rows change the guest browser’s wall clock by five seconds in either direction and measure it against the controller in the invitation or room page. [Playwright clock](https://playwright.dev/docs/clock)

Before the TURN role is available, the symmetric/restricted and symmetric/symmetric rows expect the blocked-network explanation on both pages within 20 seconds. At 2 Mbit/s the member-kept guest may instead receive the slow-link explanation with a working named-room action. Tests that miss an expectation stay red. The three rows requiring a real TURN allocation counter, capacity refusal or live path upgrade are reported as pending in this baseline. Their acceptance tests belong with the running relay role.

Results describe these simulated links on one runner. The Wi-Fi and mobile-data retest records the behavior of two physical devices. [Field retest](../../docs/validation/2026-12-03-room-retest.md)

On December 3, Chromium 159, Firefox 159 and WebKit 27.2 each passed the dual-stack row in both room types. Each peer received the other’s text and verified the file digest. On macOS, `bun --no-env-file tests/groupReloadFiles.browser.mjs` also verified the outgoing file and chat attachment after refresh in private and persistent Chromium and WebKit profiles. [Six attachment trials](../../docs/validation/2026-12-03-room-lab-attachments.jsonl)

## What an operator can see

The operator-view measurement follows each browser from a cold page load. A member is counted as unseen only when the collectors covered that member for the whole run and observed no contact with the website, directory, introduction gateway, store, address lookup or relay. A visitor who only loads the page appears under `web`. A browser that already has the page open starts from a different condition.

Run `node e2e/netlab/operator-view.mjs run.json` on the sanitized lab observations. The input names each test member and records their capture coverage. Each observation contains the member, operator, destination hostname, role, time in milliseconds from capture start, kind and byte count. A TCP record represents one connection and a UDP record one datagram. An activity marker counts a browser with ongoing TCP traffic in a five-second interval without duplicating connection or byte counts. An application request identifies the role actually contacted when the gateway and store share an HTTPS listener. TCP byte totals include IP traffic in both directions. An HTTP event records the declared request body length, or zero when absent. Adding HTTP and transport counts would count traffic twice.

The collector re-keys observed credential digests and database identifiers with HMAC-SHA-512 under a fresh secret for each run. Its input includes the operator name so the published labels cannot be matched between operators. The analyzer can link two members who actually present the same credential, or whose observed labels the same operator can trace to one booking. It also reports a timing **hypothesis** when both members request the same hostname in the same fixed five-second interval and fewer than three other members are visible to that operator in that interval. A small isolated lab often meets this condition when two people simply load the website. Retrying a request adds no new evidence for that pair.

To repeat the measurement, build the website and set `NETLAB_SERVER_BUNDLE` to the absolute path of a release-built, self-contained `p2party-server.mjs` with its store and PostgreSQL adapter. The local gateway runs with the ledger off. Puzzle difficulty is reduced to four bits. The three IPv4 namespaces use separate restricted NATs at 50 Mbit/s and a target 20 ms round trip. DNS, HTTPS and STUN terminate in the isolated lab. A local request from each namespace confirms both collectors can see it before the observation period begins. Enabling receipts also records the operation, HTTP status and run-scoped credential class so a rejected booking attempt can be distinguished from an admission. The runner prints the private temporary directory containing the sanitized observations and browser checks.

```sh
NETLAB_RECEIPTS=1 npm run e2e:netlab -- operator-view chromium 0
node e2e/netlab/operator-view.mjs docs/validation/2026-12-03-operator-view-input.json.gz
```

For the address inventory, substitute `chromium 1`, `firefox 1` or `webkit 1`. Two local browsers exchange descriptions with a routed benchmark IPv6 prefix available. The receiver counts candidate types and address classes in the descriptions it actually accepts. The guest attempts to grant microphone permission and open a synthetic track. Firefox uses its native permission prompt on a private Xvfb desktop with X11 and XTest available. The report records whether the grant and track each succeeded. The observer keeps only counts and address classes. [Browser measurements](../../docs/validation/2026-12-03-operator-view-candidates.json)
