# Room network lab

Two browsers run in separate Linux network namespaces. Each gets one Ethernet interface and its own NAT router. A fifth namespace runs the built website, signaling, two independently keyed introduction stores, a sponsored gateway, STUN and a disposable PostgreSQL database. The lab has no uplink to the host or the internet. Each browser uses the normal website, store and signaling names, which resolve only to the local stack. The controller reaches the browsers through Unix sockets. Every listening service uses a port above 5000.

## Run a row

The December 3 runs used the built website, server commit `ace40bc` and the store source pinned by that server’s deployment manifest. The test runs as an ordinary Linux user and needs root privileges to create, enter and remove the disposable namespaces. The `loopback` row runs four existing client regressions with a default route into the isolated router. GitHub Actions was disabled for the website repository when these measurements were taken. [Measured rows](../../docs/validation-history.md)

The [Room network lab workflow](../../.github/workflows/netlab.yml) builds the site and the pinned local services for pull requests, pushes to master and manual runs. Its two jobs run the full network matrix and the four loopback regressions independently. The network job writes each measured or pending trial to the run summary and saves its JSON lines even when a trial fails. The December 3 baseline had 12 passing trials, eight failures and six pending relay trials.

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

Each row exercises a room kept by the server and a room kept by members. A successful delivery means both recipients saw the other person’s text and downloaded a 1,000,000-byte file with the sender’s SHA-256. Reports record the selected candidate types and first acknowledgment. The gateway database supplies the number of sponsored bookings spent. A named room should spend zero and a member-kept room one. The clock rows change the guest browser’s wall clock by five seconds in either direction and measure it against the controller in the invitation or room page. [Playwright clock](https://playwright.dev/docs/clock)

Before the TURN role is available, the symmetric/restricted and symmetric/symmetric rows expect the blocked-network explanation on both pages within 20 seconds. At 2 Mbit/s the member-kept guest may instead receive the slow-link explanation with a working named-room action. Tests that miss an expectation stay red. The three rows requiring a real TURN allocation counter, capacity refusal or live path upgrade are reported as pending in this baseline. Their acceptance tests belong with the running relay role.

Results describe these simulated links on one runner. The Wi-Fi and mobile-data retest records the behavior of two physical devices. [Field retest](../../docs/validation/2026-12-03-room-retest.md)

On December 3, Chromium 159, Firefox 159 and WebKit 27.2 each passed the dual-stack row in both room types. Each peer received the other’s text and verified the file digest. On macOS, `bun --no-env-file tests/groupReloadFiles.browser.mjs` also verified the outgoing file and chat attachment after refresh in private and persistent Chromium and WebKit profiles. [Six attachment trials](../../docs/validation/2026-12-03-room-lab-attachments.jsonl)
