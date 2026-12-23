## Install

Install the published version of the room package.

```sh
npm install --save-exact @p2party/rooms@{{sdk.version}}
```

The GitHub release includes the same archive and its SHA-512 checksum. The room also ships as an ES module on the CDN. Its README includes the import map for its dependencies. [Release {{sdk.version}}]({{sdk.release}}) · [Browser import map](https://github.com/p2party/p2party-js/blob/rooms-v{{sdk.version}}/packages/rooms/README.md#without-a-bundler)

{{part:registry-check}}

**Offline delivery in the web client.** This site applies a [local patch](https://github.com/p2party/p2party.com/blob/master/vendor/rooms-0.1.9-offline.patch) during `npm ci`. The registry and CDN release above do not include the new APIs. To reproduce the website, use its lockfile with install scripts enabled.

The patched client supplies `textBoard` and a room vault. Members exchange pickup keys while connected. `offlinePeers` lists peers with keys and `pendingTexts[].stored` tracks storage separately from live delivery receipts. The optional `volunteerTexts` and `textAlerts` settings control extra copies and alert callbacks.

The hosted adapter forwards `ack(proof, signal)` after verified pickup and on the sender’s live receipt. Each reachable validator deletes its encrypted copy immediately when it accepts the proof. An unavailable validator may receive a retry or keep the copy until its 24-hour expiry. The proof carries no names, participant identities or room identifier, but the validator can link the requesting IP to the deleted copy. A small marker without the message body prevents replay until the original expiry. Volunteers use `cleared(after, signal)` to remove matching copies at the next public sync or let them expire. See the [Rooms source guide](https://github.com/p2party/p2party-js/blob/master/packages/rooms/README.md), [operator setup](/self-hosting/) and [privacy limits](/protocol/#offline-texts-and-alerts).

On p2party.com the host shares a URL with **Copy link** and the recipient opens it and selects **Join**. The private fragment after `#` supplies the room credentials to the browser. The same setup works in an application that sends the URL through its own messenger.

When two users share rooms, each room keeps its own handle, roster and outbox. With recovery enabled, an authenticated connection in another shared room can carry encrypted setup records for a new direct route. Text and files arrive in the room where they were sent. Use the room’s `onState` callback to show who is reachable, which connections are being repaired, and which original recipients still owe a delivery receipt. [Recovery and message queuing](https://github.com/p2party/p2party-js/blob/rooms-v{{sdk.version}}/packages/rooms/README.md#recover-a-room-when-a-phone-changes-networks)

## Send a message between two browsers

This example uses the room and cryptography packages and the testnet ledger client's signer. Install them in an empty folder.

```sh
npm install --save-exact @p2party/rooms@{{sdk.version}} @p2party/crypto@0.1.4 @p2party/ledger-client@0.7.2-testnet.2 vite
```

Save the example as `index.html` and run `npx vite`. Open the page in two browsers. Choose **Create room** in the first, then enter its words and PIN in the second and choose **Join**. Each browser shows the other’s “hello”.

The two browsers keep the room’s member list. Our signaling server relays only the first exchange of the browser that joins, sealed between the two browsers; then they connect directly, and no server carries a message. The example uses no address lookup, so the two browsers must reach each other directly, for example on one machine or one network. To use your own operator, add `?server=` with its HTTPS origin and `&key=` with the operator key of its signed entry.

`configureRoom` needs a native ML-DSA-65 signer even when identities use Ed25519, because a room signs its prekey batches with one. The example takes the ledger client’s, as this site does. Our signaling server and the operator key it signs with come from the signed server directory this site ships with. `e2e/developers-example.mjs` builds the file with Vite and runs it in two Chromium browsers, against local servers in `e2e/one-room-stack.sh`. [Room API](https://github.com/p2party/p2party-js/blob/rooms-v{{sdk.version}}/docs/room-api.md)

Rooms are in `@p2party/rooms`. Use `@p2party/session/identity` for account identity and recovery. The full purge is in `@p2party/rooms`. The SDK runs its message-key work and the admission work of a free introduction in Web Workers made from `blob:` URLs, so a page with a Content-Security-Policy must allow `worker-src blob:`, as this site’s does.

{{part:example}}

## Documentation

- [Room API](https://github.com/p2party/p2party-js/blob/rooms-v{{sdk.version}}/docs/room-api.md): `@p2party/rooms`, the room this site uses: configuration, joining by link, words and a PIN, and what a page shows. Its design and wire format are in [one-room.md](https://github.com/p2party/p2party-js/blob/rooms-v{{sdk.version}}/docs/one-room.md).
- [Getting started](https://github.com/p2party/p2party-js/blob/master/docs/getting-started.md): the SDK’s entry points, backing up and restoring an identity, and purging what the SDK stores.
- Each package includes a typed API reference. The crypto guide runs ML-KEM, HQC and the hybrid key exchange without rooms. The session guide shows how to use your own transport. [Cryptography guide and examples](https://github.com/p2party/p2party-js/blob/crypto-v0.1.4/packages/crypto/README.md) · [Session API reference](https://github.com/p2party/p2party-js/blob/session-v0.1.0/packages/session/API.md) · [Rooms API reference](https://github.com/p2party/p2party-js/blob/rooms-v{{sdk.version}}/packages/rooms/API.md)
- [Security boundary](https://github.com/p2party/p2party-js/blob/master/docs/protocol-v4-security.md): what the protocol protects, what observers still learn, and what is not yet a guarantee.

## Check a ledger v2 payment locally

The Linux x86-64 worker preview and the server's `ledger:v2:verify` command let you reproduce a signed payment offline. Download the worker, verify its archive and executable checksums, then supply the trusted rules digest and a public move fixture. The example returns the same move and output IDs as the reference implementation. Public wallets continue to use the testnet. [Linux preview and checksums](https://github.com/p2party/libdemos/releases/tag/ledger-worker-v2-preview.1) · [Command and example input](https://github.com/p2party/p2party-server/tree/45ea17132a38f01a73840388c4265e08f0d62caf/src/ledger/v2)

## Versions

The SDK, the messages between browsers and the signaling service each have their own version number. Two browsers talk only if they use the same message protocol, and a browser joins a room only through a server that speaks its signaling protocol. Neither side negotiates or falls back to an older version. This site runs @p2party/rooms {{sdk.version}} with signaling server {{signaling.server}}.

{{part:versions}}

SDK 0.24 rooms use signaling protocol 8, which signaling server {{signaling.server}} speaks on every connection. The words-and-PIN rooms of protocol 7 are retired, and so are rooms and links made before room format 6. Create a fresh room after updating.

**Node and our servers.** Our signaling server, introduction stores and the testnet endpoint at `signaling.p2party.com/rpc` require TLS 1.3. They prefer X25519MLKEM768 and also accept classical X25519. A client without the hybrid can connect using X25519 but gets no post-quantum key exchange at the TLS layer. Room-content encryption is separate. [Connections to our servers](/protocol/#connections-to-our-servers)

## Room features and their status

{{part:status-rooms}}

## Sizes

These are individual files, not a total download: the room entry imports other modules, and cryptography also needs the separate WASM file. The size check compresses each file separately. [Measurement script](https://github.com/p2party/p2party.com/blob/master/scripts/sdkSizes.mjs)

{{part:sizes}}

## Licence

The SDK is released under the [Apache License 2.0](https://github.com/p2party/p2party-js/blob/master/LICENSE.md).

## Sign a testnet payment

The ledger client supports native balances and signed transfers over ethers or viem. A wallet can derive both receive commitments from the key and nonce in its encrypted backup. Call `demos_getProtocol` for both activation heights, the canonical genesis fingerprint and native rules digest. Submit the signed record with `demos_sendRawTransfer`, then check its receipt by ID. [Ledger client on npm](https://www.npmjs.com/package/@p2party/ledger-client/v/0.7.2-testnet.2) · [Client source and build script](https://github.com/p2party/p2party-server/tree/ledger-client-v0.7.2-testnet.2/clients/evm) · [Wire format and measurements](https://github.com/p2party/p2party-server/blob/master/src/ledger/v2/TESTNET1.md)

The client also exports `verifyLogInclusion` from `@p2party/ledger-client/receipt`. This 6,969-byte WebAssembly verifier checks a native move ID against a log root your application has already authenticated. Wallets following the four-validator protocol can verify up to sixteen individual proofs under one certificate. Wallets on the public testnet still verify the single operator’s complete signed history. [Compiled verifier and developer example](https://github.com/p2party/p2party-server/blob/8a4acc3c4afedadc06673c8cb1f83d65e8715182/clients/evm/README.md)

The wallet exports version-2 requests and can still pay an unused version-1 request. Call `signPaymentV2` for the original unspent input. This works for a newly restored wallet and for the operator granting a genesis unit. Retrying the same signed bytes returns the original receipt. [Package checksum](https://github.com/p2party/p2party-server/releases/download/ledger-client-v0.7.2-testnet.2/p2party-ledger-client-0.7.2-testnet.2.tgz.sha512) · [Node, ethers and viem examples](https://github.com/p2party/p2party-server/blob/564a9b8382627c3e198df937ea4b071e3a2add96/clients/evm/README.md#upgrade-or-spend-a-unit)

For a separately funded network, pin the chain ID, genesis fingerprint and advertised payout profile. Use `payoutCapacity` for the sending signature suite. Use `signPayout` for one atomic payment or `signPayoutSeries` for a longer list. Keep each signed wire and private change opening in the wallet before broadcasting. After a lost reply, look up the receipt by ID. [Client examples](https://github.com/p2party/p2party-server/blob/v0.7.0/clients/evm/README.md) · [Sizing, measurements and recovery](/protocol/#how-many-payments-can-the-network-settle)

In a disposable PostgreSQL validator, viem paid an older SLH-DSA receive request directly at height 4. The receiver spent it through ethers at height 5. Both clients found the expected balances. Retrying through viem returned the same receipt. [Run the cross-client test](https://github.com/p2party/p2party-server/blob/8deb37dd23b70546da394a02b5fd192912da7c18/clients/evm/tests/upgrade.test.ts)

## Build a client for another transport

A Matrix client extension can carry authenticated invitations and open a separate WebRTC channel. A radio gateway can call the post-quantum primitives directly and choose its own packet format. A padded session frame is 65,490 bytes before transport overhead. The adapter guide works through the Matrix event limit, LoRaWAN payload budgets, and what a relay can observe. [Matrix and LoRa adapter design](https://github.com/p2party/p2party-js/blob/rooms-v{{sdk.version}}/docs/transport-adapters.md) · [Room, file and cryptography benchmarks](https://github.com/p2party/p2party-js/blob/rooms-v{{sdk.version}}/docs/benchmarks.md)
