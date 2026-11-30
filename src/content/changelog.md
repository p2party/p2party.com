{{part:service-status}}

This website runs SDK {{sdk.version}} and connects to signaling server {{signaling.server}} using signaling protocol {{signaling.protocol}}.

Releases of the website, the SDK and the signaling server, newest first, in plain words. Each repository keeps the full list: [website](https://github.com/p2party/p2party.com/blob/master/CHANGELOG.md) · [SDK](https://github.com/p2party/p2party-js/blob/master/CHANGELOG.md) · [signaling server](https://github.com/p2party/p2party-server/blob/master/CHANGELOG.md). Earlier releases are listed there.

## 30 November 2026

**Rooms and relays.** Name a room when creating it and enter its name to return. Friends can enter the standard room’s 24 invite words on the homepage. Choose **Connection → Relay only** before joining to keep your IP address out of peer connection details. Choose **Relay this message** by Send for a single text, file selection or voice note. If TURN cannot reach the recipients, the draft stays in the composer. [Room protocol](/protocol/#sending-and-recovering-a-message)

Enter a saved room by name or paste an invitation on the homepage. Rooms also accept 24 invite words for the standard settings. Room creation leads with a name and keeps privacy options together. Connection settings explain automatic and relay-only routes. The navbar spans the screen and shares the room sidebar’s color. [Enter a room](/rooms/)

The funded wallet paid 4,096 recipients in three transactions. Four local stake validators certified independent payments at 28.2 per second in bursts of 64. A wallet verified a 1,697-recipient payout with one validator offline. [Measurements and limits](https://p2party.com/protocol/#how-many-payments-can-the-network-settle)

A funded development ledger paid 1,024 distinct recipients in one signed transaction. The test checked all 1,024 credits, a complete rollback and recovery by a second local database. [Protocol and timings](/protocol/#paying-a-thousand-recipients)

A local native-format payout reached 4,096 distinct recipient keys, and every recipient’s onward spend verified. The protocol guide compares the cost of crediting 1,024 people at once with collecting 1,024 independent signatures. [Native transfer-tree study](/protocol/#paying-a-thousand-recipients)

The homepage now introduces rooms, the proposed relay economy and community voting. Seven protocol illustrations cover messages, payments, reversible delegation and validator agreement. They advance every 1.8 seconds in view, offer a pause control and start in manual mode for reduced motion. The field note reports what a shop verified with both wallets offline and how long local validators took to certify a payment. [See how delegation works](/protocol/#walkthrough-voting) · [Try both offline payments](/protocol/#walkthrough-handoff) · [Read the field note](/blog/paying-with-both-wallets-offline/)

SDK 0.15.3 introduced native codecs. It decodes transfer identifiers with the runtime’s native hex codec, and packs file metadata directly into the existing wire format. The crypto module has the same verified bytes as 0.15.2. [SDK 0.15.3 release](https://github.com/p2party/p2party-js/releases/tag/v0.15.3) · [Measured costs](/blog/recovering-transfers-and-verifying-ledger-moves/#reading-a-signed-payment-without-wasting-a-copy)

Signaling server **0.5.0** and ledger client **0.3.0-testnet.1** let holders spend an older unit in one payment from height 4. Hazel keeps its public genesis and its first three signed receipts. Wallets can stay offline through activation. The updated grant tool uses the same transfer. [Protocol and activation](/protocol/#testnet-1-upgrade-at-height-4) · [Explorer](/explorer/testnet/)

Wallet tests covered restoring an old backup, paying a request issued before activation, receiving offline and spending again. The JSON-RPC examples cover ethers and viem. [Client download and examples](/developers/#sign-an-upgraded-testnet-1-payment)

Website visitors now reach HTTPS on the first redirect, including through old www links. Room paths and query strings carry through. [Open Rooms](/r/)

The development server can now tell a wallet whether a v2 move is invalid or whether the machine failed to verify it. Two local workers checked all 259 reference cases. A new section of the field note explains retries, the identifiers a wallet can compare and how the two signature families store keys. The public wallet and explorer still show Hazel. [Read about the validator](/blog/recovering-transfers-and-verifying-ledger-moves/#when-a-validator-cannot-check-a-payment) · [Roadmap](/roadmap/)

Developers on Linux x86-64 can download the native worker with its build record, executable checksum and rules digest. The preview passed the release build, sanitizers and 20,000 fuzz inputs in Linux CI. [Native worker preview 1](https://github.com/p2party/libdemos/releases/tag/ledger-worker-v2-preview.1) · [Build and test results](https://github.com/p2party/libdemos/actions/runs/46317949057)

## 29 November 2026

Signaling server 0.3.0 went live on 29 November. After deployment, the public validator returned the same genesis and the three receipts already recorded in the wallet. Room pages now load the code for the next screen as you approach it. Field notes arrive as readable HTML with only their own diagrams. We also measured transfer recovery in the development SDK and checked the native v2 ledger rules against 259 reference vectors. [Read the field note](/blog/recovering-transfers-and-verifying-ledger-moves/)

The contact addresses on the security, about and legal pages are readable with JavaScript switched off. [Security contact](/security/)

### Signaling server 0.3.0

- A returning browser can reconnect to a different worker. PostgreSQL records connection ownership, queued messages and departures.
- The server keeps offline identities and room memberships for 90 days by default. When all places belong to recent users, a new identity is asked to retry.
- A disconnected RPC client gives up its place in the request queue. Wallets and the explorer continue to use the same Hazel genesis. [Server source and tests](https://github.com/p2party/p2party-server/tree/4ce8f27146ddd7e1b4e0bc77c27be4d04a732eb7)
- During the first rollout attempt, the public ledger temporarily returned HTTP 503. The playbook had issued the database certificate for an example address. Restoring the certificate and access rule restored reads at height 3. The playbook now checks the address and subnet before touching PostgreSQL. [Deployment correction](https://github.com/p2party/p2party-server/commit/c9340c4f57a7297029ed3528324db27d39813886)

## 27 November 2026

### Website

- A browser wallet for Hazel: create one, back it up, restore it in another browser and check for payments. [Wallet help](/wallet/help/)
- An explorer for Hazel, where anyone can look up a transfer receipt by height or ID. [Explorer](/explorer/)
- The protocol guide lets you play or step through a handshake, a payment, the commitment tree, a consensus vote and an offline payment. [Protocol](/protocol/)
- The site moved to SDK 0.15.2 and signaling server 0.2.4.
- Two fresh pairs of browsers exchanged a message and a 32 KiB file through the public service, one directly and one through a relay. [Results](/blog/rooms-after-signaling-v5/)

### SDK 0.15.2

- Built its cryptography module with Emscripten 7.0.1. The module’s bytes did not change from 0.15.1.
- Rooms still use peer protocol 4 over signaling protocol 5.
- The release has its own integrity-checked files on the CDN.

### SDK 0.15.1

- Browsers keep each peer’s message keys only in memory; a reload starts a new key exchange.
- Saved rooms load their messages in one step, and repeated reads give the same result.
- After a signaling outage, only the missing peer connections are repaired; healthy ones stay open.
- Purging an identity tries to leave each of its rooms and reports which leaves the server confirmed.

### SDK 0.15.0

- Requires a signaling server that speaks protocol 5, from server 0.2.0. Upgrade the server first.
- Contacts and blocked peers follow a peer’s proven identity key, even when the server gives them a new ID.
- A file that was being sent can resume after the sender reloads the page.
- If the browser could not delete a file, the SDK says so and can try again after a restart.

### Signaling server 0.2.4

- Checks each browser’s login signature with version 0.2.11 of the `@ondemos/core` library, pinned by its checksum.
- Its Linux release passed 353 server tests, including logins through two signaling processes.
- That library builds on libsodium 1.0.22.

### Signaling server 0.2.3

- Added a way for wallets and copies of the ledger to check that they follow the same Hazel genesis.
- The transfer checker reports a failure of its own signature provider as unavailable, and still rejects invalid transfers.
- The live testnet kept its first three receipts.

### Signaling server 0.2.2

- Removes an offline identity and its room memberships after 90 days without a login.
- When the identity table is full, it makes room by removing the oldest offline identities, never those online or reconnecting.
- Adds the database index it uses to find identities by their last login.

### Signaling server 0.2.1

- Started Hazel: 128 valueless units and one validator that orders signed transfers.
- Recorded its first grant and two spends of the same unit, made with ethers and viem.
- Wallets using ethers or viem can read heights and balances.

### Signaling server 0.2.0

- Speaks signaling protocol 5. Browsers sign a login challenge tied to the server’s address, and join rooms by a hash of the invitation.
- Earlier clients are refused with a clear message. Deploy this server before SDK 0.15.0.
- Checks a release’s settings before stopping the running server.

## 9 September 2026

### Website

- Moved to SDK 0.14.10 and signaling server 0.1.4, which addressed peer reconnection and the recovery of interrupted transfers. [Release notes](/blog/after-the-desync-fixes/)
- Pages are prerendered in a form that works under the site’s strict content security policy.
- Room QR codes display and download correctly, checked in Chromium and Firefox.
- Fixed the page size and chat scrolling on phones.

### SDK 0.14.10

- Never connects the browser’s Redux developer tools, so identity secrets cannot end up in an extension’s history.
- Replaced a general validation library with small local checks.
- New uploads of the cryptography module to the CDN are compressed, from 211,350 to 91,616 bytes on the wire.

### Signaling server 0.1.4

- Creates an identity record only after the browser proves it holds the key.
- Limits connections, identities, messages and room joins, and checks its database connection is encrypted.
- Removes requested URLs and request headers from the web server’s logs.
