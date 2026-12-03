---
title: "Paying a shop when both wallets are offline"
slug: "paying-with-both-wallets-offline"
description: "What a shop can verify at the counter, which double spends a prepared payment rules out, and how long four local validators took to certify a payment."
author: "p2party"
date: "2026-11-30"
series: "Field notes"
seriesOrder: 14
status: "published"
commitAnchors: []
tags: ["offline payments", "commitments", "consensus"]
---

Imagine a market stall where neither phone has reception. A customer shows the stallholder a signed payment for one P2PARTY. The signature answers a real question. The owner authorized those bytes. The stallholder needs an answer to another question before handing over the goods. Could the customer still pay someone else with that unit?

## A payment prepared for one shop

For the experiment, the shop generated a fresh post-quantum key for its invoice. Before losing its connection, the customer generated a random 32-byte secret and funded an output that committed to that secret and the shop’s public key. Validators certified the executed history containing the payment. The customer saved the proof and kept the secret. The commitment on the ledger concealed the opening. The customer’s original input was already spent.

At the counter the customer handed over the proof and the secret. The shop checked the network and committee it had pinned independently, the certificate, the receipt’s inclusion and the precise amount. It recomputed the owner commitment with its own invoice key and the secret. One durable write saved the opening and marked the invoice paid. Only the shop could now sign the next spend. This uses the separation between the nonce and public-key branches in the project’s ownership commitment. FastPay provides prior art for a recipient checking a certificate before later settlement. [D. Karoukis, _Publicly verifiable delegative democracy with secret voting power_, §3, Fig. 1 (2023)](https://arxiv.org/abs/2302.14421v2) · [M. Baudet, G. Danezis & A. Sonnino, _FastPay: High-Performance Byzantine Fault Tolerant Settlement_, AFT 2020, pp. 163–177](https://arxiv.org/abs/2003.11506)

We stopped every validator before the handoff. The shop rejected a different opening, another shop’s invoice, a mismatched amount and an incomplete quorum. Its first valid presentation received credit. Presenting it again after reopening the till recovered the existing credit. When the network came back, the shop spent the output. The customer’s competing payment from the original unit never received a certificate. The four validators ran on one physical machine with separate keys and journals. The experiment used the earlier native wire. [Implementation, assumptions and integration test](https://github.com/p2party/p2party-server/blob/05b46b1f93ba9b793adc16e88123e067d1547b7b/tools/ordering/offline-payments.md)

## Could you walk into any shop?

The choice of shop happens while preparing this payment. The moment of release can happen later with both devices offline. Losing the opening before release can lock the funds indefinitely. Only the till that issued the invoice should accept it. A cloned till or a restored backup could give out goods twice for the same receipt. A replacement till needs to reconcile the outstanding invoices before it accepts offline sales. A public ledger can still expose amounts and spend links. [Compare an ordinary signed payment and a prepared handoff](/protocol/#walkthrough-handoff)

Paying an unfamiliar shop chosen after disconnection is the harder goal. A customer can restore the same ordinary browser wallet on two devices. Two disconnected merchants each see the same evidence they would see from an honest customer making one purchase. A later quorum can choose a spend, but that decision cannot reach either merchant at the counter. A commitment can authenticate the history presented to each merchant. It cannot tell them that another version was shown somewhere else.

The Bank of England’s experiments explored immediate, onward offline spending with secure elements that maintain device state. This changes the trust placed in hardware, including its resistance to rollback. Chaum, Fiat and Naor took a different approach in offline e-cash. Reconciliation can expose a double spender, leaving the question of who bears a loss. For P2PARTY, testing a protected offline purse and specifying how its recovery interacts with a portable wallet are research questions. [Bank of England, _Digital pound experiment report: Offline payments_ (2025)](https://www.bankofengland.co.uk/report/2025/digital-pound-experiment-report-offline-payments) · [D. Chaum, A. Fiat & M. Naor, _Untraceable Electronic Cash_, CRYPTO ’88, pp. 319–327](https://doi.org/10.1007/0-387-34799-2_25)

An additional P2PARTY research path is a venue that loses its internet uplink but retains a local mesh. If a pre-authorized quorum sharing the same spending rules can still communicate there, it could witness a fresh payment to a newly chosen shop. Disconnected groups must never each have enough authority over the same funds. This would provide local connectivity to validators and has yet to be implemented or measured.

## How long the wallet waited

In a separate experiment we submitted 125 pre-signed ML-DSA-65 payments in five runs each of one, eight and sixteen payments. The timer stopped when the reader verified both the execution certificate and receipt inclusion. One payment took a median of 327 ms. At eight per burst the median was 545 ms and the observed rate was 13.0 payments/s. At sixteen it was 800 ms at the median, 1.04 s at the 95th percentile and 15.4 payments/s over the measured intervals. All four processes ran on an M2 Max with a 70 ms voting interval and 5,505-byte transfers. [Per-payment data and reproduction](https://github.com/p2party/p2party-server/blob/05b46b1f93ba9b793adc16e88123e067d1547b7b/tools/ordering/payment-bursts.md)

Graphs let validators distribute later proposals while votes for earlier proposals are still in flight. Narwhal separates data availability from ordering. Bullshark uses links between quorum-backed proposals to choose a common order. Mysticeti reduced the good-case commit path to three message delays and reported roughly half a second at over 100,000 transactions/s in its wide-area consensus evaluation. The public Hazel chain has one writer. Its v2 post-quantum transfers, storage writes and wallet proofs need their own sustained multi-host measurements. [G. Danezis et al., _Narwhal and Tusk_, EuroSys 2022, pp. 34–50](https://doi.org/10.1145/3492321.3519594) · [A. Spiegelman et al., _Bullshark_, CCS 2022, pp. 2705–2718](https://doi.org/10.1145/3548606.3559361) · [K. Babel et al., _Mysticeti_, NDSS 2025](https://www.ndss-symposium.org/ndss-paper/mysticeti-reaching-the-latency-limits-with-uncertified-dags/)
