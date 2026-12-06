---
title: "How can you delegate one vote and still take it back?"
slug: "how-to-delegate-one-vote"
description: "Follow one cooperative member’s voting unit through a transfer, a delegation and a reclaim. See what an observer can verify at each step."
author: "p2party"
date: "2026-12-02"
series: "Field notes"
seriesOrder: 17
status: "published"
---

A housing cooperative has one vote per member. Eleni wants Sam to represent her on a repair proposal. She would like to take the vote back before the deadline if she changes her mind. A public list of everyone who chose Sam would make the count easy. It would also tell a neighbour exactly whom Eleni trusts. What evidence could the cooperative publish instead?

## Follow one unit of voting power

In the proposed scheme, a unit has a public commitment. Think of it as a value anyone can copy from the register. To produce it, a member combines their public key, a fresh random value and the previous commitment in a hash tree. Someone who later receives the appropriate inputs can recompute the root and compare it with the published value. Fresh randomness makes guessing a commitment from a known public key impractical under the paper’s hash assumptions. [D. Karoukis, _Publicly verifiable delegative democracy with secret voting power_, 2023, arXiv:2302.14421v2](https://arxiv.org/abs/2302.14421v2).

What Eleni can do next depends on what Sam gives her privately when they set up the move.

| Choice   | What Sam gives Eleni                                            | What that lets Eleni do                                                                                                   |
| -------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Transfer | The finished output commitment                                  | Authorize moving the unit to that output. She receives no opening for reclaiming it.                                      |
| Delegate | The separate hashes for Sam’s fresh random value and public key | Construct the output and retain evidence of the delegation. She can later present that evidence under the reversal rules. |

After Eleni delegates, the cooperative should still count exactly one active unit. If she reclaims it in time, an attempt by Sam to exercise the superseded unit must fail. This is where a ledger needs an agreed order and a check against its current state. Two individually well-formed signatures do not settle which action happened first. The protocol guide illustrates the commitment tree, and the whitepaper explains the rules under investigation for p2party. [Protocol walkthrough](/protocol/#walkthrough-commitments) · [P2PARTY whitepaper](/whitepaper/).

## What can a neighbour learn?

Observers can check the public transitions and count the units involved. A commitment alone does not publish an address-book entry naming Eleni or Sam. A later opening reveals information about that unit. An observer who saw their private exchange or recognized its timing may connect it to people. The original paper describes which values a voter opens when voting. That distinction matters when a cooperative decides what it can promise its members. [Karoukis (2023), protocol and voting procedure](https://arxiv.org/abs/2302.14421v2).

The cooperative still has political choices to make. Who qualifies as a member? When does a reclaim take effect? What happens if everyone delegates to the same person? A valid count can coexist with concentrated representation. Kahng, Mackenzie and Procaccia study how the choice of delegation rule changes collective accuracy under explicit assumptions about voters. Those questions belong alongside the cryptography when designing a vote. [A. Kahng, S. Mackenzie and A. D. Procaccia, _Liquid Democracy: An Algorithmic Perspective_, Journal of Artificial Intelligence Research 70 (2021), 1223–1252](https://ansonkahng.com/docs/papers/liquid-jair.pdf).

One question worth testing is whether publication timing gives a delegation away in a small group. In a pilot with volunteers and simulated votes, we could ask observers to match public reversals to participants, then compare their guesses with chance. If observers consistently did better, the group would have evidence for changing when it publishes transitions. We have no such measurement for this example.

This cooperative is a worked example. The testnet is p2party’s payment network. Its explorer shows what a public payment receipt actually discloses today. [Testnet explorer](/explorer/testnet/).
