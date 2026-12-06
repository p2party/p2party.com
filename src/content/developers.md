## Install

There are two ways to install SDK {{sdk.version}} today.

**From the release archive**, for an app you build with a bundler:

```sh
npm install {{sdk.tarball}}
```

The release page also lists the archive’s SHA-512 checksum, so you can check a downloaded copy before installing it. [Release {{sdk.version}}]({{sdk.release}})

**From the CDN**, with no build step:

```html
<script
  src="{{sdk.cdn}}"
  integrity="{{sdk.integrity}}"
  crossorigin="anonymous"
></script>
```

The `integrity` value is a hash of this release’s file. The browser refuses to run the script if the bytes it receives are different. The script then fetches its cryptography module from the same versioned address and checks it against a hash built into the script. [How the CDN files are checked](https://github.com/p2party/p2party-js#no-build-step-a-script-tag-and-the-cdn)

The CDN script carries the SDK’s main module, not `p2party/room`. A room needs the release archive and a bundler.

{{part:registry-check}}

## Send a message between two browsers

The file below is the whole example. It uses `p2party/room`, the room this site runs, which ships in the release archive only, so a bundler builds it. With Vite, in an empty folder:

```sh
npm install {{sdk.tarball}} https://p2party.com/downloads/testnet-1/p2party-ledger-client-0.7.0-testnet.1.tgz vite
```

Save the file as `index.html` in that folder and run `npx vite`. Open the page in two browsers. Choose **Create room** in the first: it shows the room’s generated words and PIN. Type them in the second and choose **Join**. Each browser then shows the other’s “hello”.

The two browsers keep the room’s member list. Our signaling server relays only the first exchange of the browser that joins, sealed between the two browsers; then they connect directly, and no server carries a message. The example uses no address lookup, so the two browsers must reach each other directly, for example on one machine or one network. To use your own operator, add `?server=` with its HTTPS origin and `&key=` with the operator key of its signed entry.

`configureRoom` needs a native ML-DSA-65 signer even when identities use Ed25519, because a room signs its prekey batches with one. The example takes the ledger client’s, as this site does. Our signaling server and the operator key it signs with come from the signed server directory this site ships with. `e2e/developers-example.mjs` builds the file with Vite and runs it in two Chromium browsers, against local servers in `e2e/one-room-stack.sh`. [Room API](https://github.com/p2party/p2party-js/blob/v0.24.0/docs/room-api.md)

Rooms are in `p2party/room`. The SDK’s main entry, `p2party`, keeps only the account identity, its recovery phrase, the purges and their errors, and opens no connection. Since 0.24.0 it no longer has the signaling, WebRTC and named-room functions, which spoke signaling protocol 7. The SDK runs its message-key work and, since 0.24.0, the admission work of a free introduction in Web Workers made from `blob:` URLs, so a page with a Content-Security-Policy must allow `worker-src blob:`, as this site’s does.

{{part:example}}

## Documentation

- [Room API](https://github.com/p2party/p2party-js/blob/v0.24.0/docs/room-api.md): `p2party/room`, the room this site uses: configuration, joining by link, words and a PIN, and what a page shows. Its design and wire format are in [one-room.md](https://github.com/p2party/p2party-js/blob/v0.24.0/docs/one-room.md).
- [Getting started](https://github.com/p2party/p2party-js/blob/master/docs/getting-started.md): the SDK’s entry points, backing up and restoring an identity, and purging what the SDK stores.
- API reference: the SDK has no separate reference document yet. Each function is documented where it is declared, starting from [src/index.ts](https://github.com/p2party/p2party-js/blob/v0.24.0/src/index.ts) for the identity and purges and [src/room.ts](https://github.com/p2party/p2party-js/blob/v0.24.0/src/room.ts) for rooms. The cryptography-only API, without WebRTC or browser storage, is described in the [store-free session API](https://github.com/p2party/p2party-js/blob/master/docs/session-api.md).
- [Security boundary](https://github.com/p2party/p2party-js/blob/master/docs/protocol-v4-security.md): what the protocol protects, what observers still learn, and what is not yet a guarantee.

## Check a ledger v2 payment locally

The Linux x86-64 worker preview and the server's `ledger:v2:verify` command let you reproduce a signed payment offline. Download the worker, verify its archive and executable checksums, then supply the trusted rules digest and a public move fixture. The example returns the same move and output IDs as the reference implementation. Public wallets continue to use the testnet. [Linux preview and checksums](https://github.com/p2party/libdemos/releases/tag/ledger-worker-v2-preview.1) · [Command and example input](https://github.com/p2party/p2party-server/tree/45ea17132a38f01a73840388c4265e08f0d62caf/src/ledger/v2)

## Versions

The SDK, the messages between browsers and the signaling service each have their own version number. Two browsers talk only if they use the same message protocol, and a browser joins a room only through a server that speaks its signaling protocol. Neither side negotiates or falls back to an older version. This site runs SDK {{sdk.version}} with signaling server {{signaling.server}}.

{{part:versions}}

SDK 0.24 rooms use signaling protocol 8, which signaling server 0.13.0 speaks on every connection. The words-and-PIN rooms of protocol 7 are retired, and so are rooms and links made before room format 6. Create a fresh room after updating.

**Node and our servers.** Since server 0.12.1, our signaling server, our introduction stores and the testnet endpoint at `signaling.p2party.com/rpc` accept only TLS 1.3 with the post-quantum hybrid key exchange X25519MLKEM768. From Node, use 24.8 or later built on OpenSSL 3.5, or run your code under Bun. `node -p process.versions.openssl` prints the OpenSSL version a build uses. Node 22 and older, and tools on OpenSSL 3.0 such as Ubuntu 24.04’s curl and Python, cannot connect. Current browsers can. [Connections to our servers](/protocol/#connections-to-our-servers)

## Room features and their status

{{part:status-rooms}}

## Sizes

Measured from the {{sdk.version}} release archive this site is built with. A page that uses the CDN script downloads the bundle and the cryptography module. The size check compresses each file and rounds the result to the nearest 10 KiB. [Measurement script](https://github.com/p2party/p2party.com/blob/master/scripts/sdkSizes.mjs)

{{part:sizes}}

## Licence

The SDK is released under the [Apache License 2.0](https://github.com/p2party/p2party-js/blob/master/LICENSE.md).

## Sign a testnet payment

The ledger client supports native balances and signed transfers over ethers or viem. A wallet can derive both receive commitments from the key and nonce in its encrypted backup. Call `demos_getProtocol` for both activation heights, the canonical genesis fingerprint and native rules digest. Submit the signed record with `demos_sendRawTransfer`, then check its receipt by ID. [Installable client](/downloads/testnet-1/p2party-ledger-client-0.7.0-testnet.1.tgz) · [Client source and build script](/downloads/testnet-1/p2party-ledger-client-0.7.0-testnet.1-source.tar.gz) · [Wire format and measurements](https://github.com/p2party/p2party-server/blob/master/src/ledger/v2/TESTNET1.md)

The client also exports `verifyLogInclusion` from `@p2party/ledger-client/receipt`. This 6,969-byte WebAssembly verifier checks a native move ID against a log root your application has already authenticated. Wallets following the four-validator protocol can verify up to sixteen individual proofs under one certificate. Wallets on the public testnet still verify the single operator’s complete signed history. [Compiled verifier and developer example](https://github.com/p2party/p2party-server/blob/8a4acc3c4afedadc06673c8cb1f83d65e8715182/clients/evm/README.md)

The wallet exports version-2 requests and can still pay an unused version-1 request. Call `signPaymentV2` for the original unspent input. This works for a newly restored wallet and for the operator granting a genesis unit. Retrying the same signed bytes returns the original receipt. [Package checksum](/downloads/testnet-1/p2party-ledger-client-0.7.0-testnet.1.tgz.sha512) · [Node, ethers and viem examples](https://github.com/p2party/p2party-server/blob/564a9b8382627c3e198df937ea4b071e3a2add96/clients/evm/README.md#upgrade-or-spend-a-unit)

For a separately funded network, pin the chain ID, genesis fingerprint and advertised payout profile. Use `payoutCapacity` for the sending signature suite. Use `signPayout` for one atomic payment or `signPayoutSeries` for a longer list. Keep each signed wire and private change opening in the wallet before broadcasting. After a lost reply, look up the receipt by ID. [Client examples](https://github.com/p2party/p2party-server/blob/v0.7.0/clients/evm/README.md) · [Sizing, measurements and recovery](/protocol/#how-many-payments-can-the-network-settle)

In a disposable PostgreSQL validator, viem paid an older SLH-DSA receive request directly at height 4. The receiver spent it through ethers at height 5. Both clients found the expected balances. Retrying through viem returned the same receipt. [Run the cross-client test](https://github.com/p2party/p2party-server/blob/8deb37dd23b70546da394a02b5fd192912da7c18/clients/evm/tests/upgrade.test.ts)
