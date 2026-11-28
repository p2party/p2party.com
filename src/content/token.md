## What it is

P2PARTY is the unit of P2Party Testnet 1, a public test ledger. One validator, on the same host as the signaling service, puts signed transfers in order and records them. Anyone can read the ledger. Rooms, chat and files do not use it. [Testnet 1 explorer](/explorer/testnet/)

## It has no value

In the whitepaper’s words: “Testnet 1 began with 128 valueless units. That allocation is a test fixture and gives no entitlement to future mainnet units.” Holding P2PARTY on Testnet 1 gives you no claim on any later network. [Supply and operator funding](/whitepaper/#supply-and-operator-funding)

## What you can do today

- Create a Testnet 1 wallet in your browser, save its backup file and separate recovery code, and open it again in another browser. [Wallet help](/wallet/help/)
- Make a receive request and check whether a payment to it has arrived. [Receive a payment](/wallet/help/#receive-a-payment)
- Look up any transfer on the [explorer](/explorer/testnet/), and the balance of a public receive request on [wallet help](/wallet/help/#watch-public-request).
- If you write code, read balances and send signed transfers with ethers or viem, using the testnet wallet package. [Testnet 1 guide](https://github.com/p2party/p2party-js/blob/master/docs/testnet-1.md)

## What you cannot do

- Get a unit from this site. There is no faucet, and the wallet cannot ask for one. The Testnet 1 guide describes one way to ask by hand: open a public GitHub issue with the public part of a freshly generated receive key, and the operator can transfer one of the 128 units to it. The request and the transfer are public. [Request one test unit](https://github.com/p2party/p2party-js/blob/master/docs/testnet-1.md#request-one-test-unit)
- Use it in a room: rooms do not use the ledger at all.
- Rely on more than one operator. Testnet 1 has a single validator, which decides the order of transfers.

## What is undecided

There is no mainnet. Its genesis, chain ID and endpoint have not been published. The whitepaper leaves mainnet supply, distribution, issuance, fee levels and validator selection open. Before any monetary launch, the roadmap lists defining what a holder’s privacy guarantee is, independent review, and publishing the proposed issuance and governance rules. [Mainnet status](/explorer/mainnet/) · [Roadmap](/roadmap/#next-milestones)
