## Install

There are two ways to install SDK {{sdk.version}} today.

**From the release archive**, for an app you build with a bundler:

```sh
npm install {{sdk.tarball}}
```

The release page also lists the archive’s SHA-256 checksum, so you can check a downloaded copy before installing it. [Release {{sdk.version}}]({{sdk.release}})

**From the CDN**, with no build step:

```html
<script
  src="{{sdk.cdn}}"
  integrity="{{sdk.integrity}}"
  crossorigin="anonymous"
></script>
```

The `integrity` value is a hash of this release’s file. The browser refuses to run the script if the bytes it receives are different. The script then fetches its cryptography module from the same versioned address and checks it against a hash built into the script. [How the CDN files are checked](https://github.com/p2party/p2party-js#no-build-step-a-script-tag-and-the-cdn)

{{part:registry-check}}

## Send a message between two browsers

The file below is the whole example. Open it in one browser: its address gains a room invitation after the `#`. Open that full address in a second browser. Each browser then shows the other’s “hello”.

Our automated check opens this exact file in two separate headless Chromium browsers, against a signaling server running on the same machine, and passes when each browser receives the other’s message. The signaling server introduces browsers to each other; it does not carry their messages. Without `?server=`, the example uses ours. [The check](https://github.com/p2party/p2party.com/blob/master/e2e/developers-example.mjs)

{{part:example}}

## Documentation

- [Getting started](https://github.com/p2party/p2party-js/blob/master/docs/getting-started.md): the SDK’s browser tutorial, from joining a room to sending, cancelling and reading messages.
- API reference: the SDK has no separate reference document yet. Each function is documented where it is declared, starting from [src/index.ts](https://github.com/p2party/p2party-js/blob/master/src/index.ts). The cryptography-only API, without WebRTC or browser storage, is described in the [store-free session API](https://github.com/p2party/p2party-js/blob/master/docs/session-api.md).
- [Security boundary](https://github.com/p2party/p2party-js/blob/master/docs/protocol-v4-security.md): what the protocol protects, what observers still learn, and what is not yet a guarantee.

## Check a ledger v2 payment locally

The Linux x86-64 worker preview and the server's `ledger:v2:verify` command let you reproduce a signed payment offline. Download the worker, verify its archive and executable checksums, then supply the trusted rules digest and a public move fixture. The example returns the same move and output IDs as the reference implementation. Public wallets continue to use Testnet 1. [Linux preview and checksums](https://github.com/p2party/libdemos/releases/tag/ledger-worker-v2-preview.1) · [Command and example input](https://github.com/p2party/p2party-server/tree/45ea17132a38f01a73840388c4265e08f0d62caf/src/ledger/v2)

## Versions

The SDK, the messages between browsers and the signaling service each have their own version number. Two browsers talk only if they use the same message protocol, and a browser joins a room only through a server that speaks its signaling protocol. Neither side negotiates or falls back to an older version. This site runs SDK {{sdk.version}} with signaling server {{signaling.server}}.

{{part:versions}}

## Room features and their status

{{part:status-rooms}}

## Sizes

Measured from the {{sdk.version}} release archive this site is built with. A page that uses the CDN script downloads the bundle and the cryptography module. The size check compresses each file and rounds the result to the nearest 10 KiB. [Measurement script](https://github.com/p2party/p2party.com/blob/master/scripts/sdkSizes.mjs)

{{part:sizes}}

## Licence

The SDK is released under the [Apache License 2.0](https://github.com/p2party/p2party-js/blob/master/LICENSE.md).

## Sign an upgraded Testnet 1 payment

The ledger client supports native balances and signed transfers over ethers or viem. A wallet can derive both receive commitments from the key and nonce in its encrypted backup. Call `demos_getProtocol` for the activation height and canonical genesis fingerprint. Submit the signed record with `demos_sendRawTransfer`, then check its receipt by ID. [Installable client](/downloads/testnet-1/p2party-ledger-client-0.2.0-testnet.2.tgz) · [Client source and build script](/downloads/testnet-1/p2party-ledger-client-0.2.0-testnet.2-source.tar.gz) · [Wire format and measurements](https://github.com/p2party/p2party-server/blob/master/src/ledger/v2/TESTNET1.md)

The wallet exports a version-2 public payment request for the payer. An operator granting a genesis unit signs two records. The first upgrades the unit to the operator’s own commitment. The second pays the recipient. Retrying after a lost reply retrieves the committed receipt. The client download includes working Node, ethers and viem examples for the upgraded network. [Package checksum](/downloads/testnet-1/p2party-ledger-client-0.2.0-testnet.2.tgz.sha256) · [Create a request and sign a payment](https://github.com/p2party/p2party-server/blob/8393fcb9876a6feaef3ad2466f3898266024f028/clients/evm/README.md#receive-a-test-unit)

In a local run with PostgreSQL and the native verifier, ethers submitted an ownership upgrade at height 4. Viem paid an SLH-DSA recipient at height 5. That recipient spent the unit through ethers at height 6. Both clients read the expected balances, and an exact retry through viem returned the same receipt ID. The public testnet keeps its own history. [Run the same cross-client test](https://github.com/p2party/p2party-server/blob/6083d9f/clients/evm/tests/upgrade.test.ts)
