---
title: "The forwarder was reading: end-to-end encryption for peer-hosted groups"
slug: "the-forwarder-was-reading"
description: "Peer-hosted groups were encrypted hop by hop, so a member forwarding a message decrypted it on the way. SDK 0.22.0 seals each message separately for every recipient. What changed, what the forwarder still sees, and where our site copy over-claimed."
author: "p2party"
date: "2026-12-05"
series: "Field notes"
seriesOrder: 19
status: "published"
storyPeriod: "2026-12-04"
commitAnchors:
  - "9a1d403"
  - "2def96f"
  - "296e3dd"
tags:
  - "group messaging"
  - "end-to-end encryption"
  - "post-quantum"
  - "prekeys"
  - "corrections"
---

Ana, Ben and Chloe share a peer-hosted group. Ben is the coordinator: his browser admits newcomers and forwards messages to members who have no direct link. Chloe chose **Connect only to my inviter**, so she reaches the others only through Ben. When Ana writes to the group, her message passes through Ben’s browser on its way to Chloe. Can Ben read it while it passes through?

Until 4 December the honest answer was yes. Our privacy policy said otherwise.

## Hop by hop

A peer-hosted group has no server in the middle. Each pair of connected browsers runs its own encrypted session, which we call a hop. Ana’s message travelled to Ben inside the Ana–Ben session. Ben’s browser decrypted it, checked it, and encrypted it again inside the Ben–Chloe session. Anyone watching the network saw only ciphertext. Ben’s browser held the plaintext.

Ben could not alter the message undetected. Ana signs every text, and Chloe checks Ana’s signature before showing it. So the coordinator could read forwarded text, but it could not forge it. The hop sessions used `hybrid-mlkem768` with no post-quantum refresh after setup.

Our membership notes said this plainly: “The coordinator can read forwarded group text because it belongs to that audience.” Section 3 of the privacy policy said that the coordinator, as a member, could read group messages. Section 9 of the same policy promised “End-to-end encryption of all user communications”. The terms said communication content is “end-to-end encrypted”. The status page described messages travelling “directly or through a relay that cannot read them.” For a group message that a member forwarded, the last three statements were false. Our own reviews missed the contradiction until 4 December. [How the membership notes and privacy notice changed](https://github.com/p2party/p2party.com/commit/296e3dd)

## A sealed envelope per recipient

SDK 0.22.0 adds end-to-end envelopes above the hop sessions. The hops remain: they authenticate each link, hide records from the network and now use `hybrid-mlkem1024`.

Each member keeps a pool of single-use prekeys for each other member. A prekey here is three public keys: X25519, ML-KEM-1024 and HQC-5. The owner advertises them in signed batches. A member reached over a direct link holds seven of your prekeys. A member reached through the coordinator holds two. Group links carry no TURN credentials, so a direct link is never relayed.

When Ana writes, her browser:

1. draws a fresh random 32-byte content key and seals the signed text once with AES-256-GCM;
2. takes one unused prekey from Ben’s pool and one from Chloe’s, and wraps the content key separately for each of them;
3. sends the sealed body with one 16,089-byte capsule per recipient.

The wrap key comes from HKDF-SHA-512 over all three shared secrets. It is bound to the group, both members, the prekey’s generation and identifier, the message ID, and all three public keys and ciphertexts. Ben forwards to Chloe the body and Chloe’s capsule, and nothing else. Chloe opens her capsule, which erases that prekey’s secret, then checks Ana’s signature as before. [Envelope API and formats](https://github.com/p2party/p2party-js/blob/v0.22.0/docs/session-api.md#end-to-end-group-envelopes) · [Group message forwarding](https://github.com/p2party/p2party.com/blob/master/docs/rolling-group-membership.md#forwarding-group-messages-and-receipts)

Every intended recipient gets its own fresh post-quantum secret for every message, even when another member forwards it. The policy is part of the group’s certified founding record. Every member rejects a group whose record lacks it or names a different suite.

## Ben still reads this one

On p2party.com, a text is addressed to every member of the group when it is sent, and Ben is a member. Ana’s browser wraps a capsule for him too, so he reads her message. He reads it as a recipient, not as a forwarder. Envelopes do not change what a member can read. They change what forwarding gives away.

The difference appears whenever the forwarder is outside a message’s audience. Suppose Chloe’s laptop sleeps and her connection drops just before Ana writes. Chloe keeps her seat. Ana’s browser queues the signed text for her and counts it delivered only after Chloe’s own signed receipt arrives. Meanwhile Dara joins, Ben leaves, and the group elects Dara as coordinator. When Chloe reconnects, Ana’s queued copy can travel through Dara. Dara receives the body and a capsule for Chloe. She can open neither, because Ana wrapped the key only for the members of the group at the time she wrote. With hop-by-hop encryption, Dara would have read a message written before she arrived.

The SDK test builds this case with three members. C is reachable only through B, and B is not a recipient. The test checks that B’s frames contain no plaintext and that B cannot open what it relays. [Envelope tests](https://github.com/p2party/p2party-js/blob/v0.22.0/tests/groupEnvelopes.test.ts)

## The fixes that came with it

A review of the first integration found ways a relay or an unlucky reload could disrupt the pools. These ship in the same release:

- **Per-instance envelope keys.** Signing every prekey batch with a member’s certified identity was slow for the post-quantum hash-based choice. With SLH-DSA-SHA2-192s, a refill took 4.5 to 4.7 seconds on an Apple M2 Max. Each page instance now draws an ML-DSA-65 key, and the member’s identity certifies it once, for at most 24 hours. With SLH-DSA that one certificate takes about 2.3 seconds when the page starts. A refill then takes 5 to 7 milliseconds. [NIST, _Module-Lattice-Based Digital Signature Standard_, FIPS 204 (2024)](https://nvlpubs.nist.gov/nistpubs/FIPS/NIST.FIPS.204.pdf)
- **Signed control records.** Prekey batches, stock requests and re-seal requests are signed. They cover their kind, author, addressee, both page instances, a rising sequence number, the stock count and the batch hash. A member checks the signature before changing any state. A relay that rewrites, redirects, swaps certificates on or replays a record changes nothing. It can only withhold the record.
- **Salted digests.** Receipts carry a digest of the signed text. A relay that is not a recipient could otherwise hash guesses of a short message, such as “yes”, and compare. Each text now includes a random 128-bit salt.
- **Re-seal after a reload.** A reload discards the page’s prekey secrets. A recipient that receives a capsule for a key it no longer holds sends the author a short signed request. The author seals the message again from its outbox, and the message is delivered once.

Every group created before this release was retired. A version 4 link shows a notice that the group used an older format, before any group code runs or any network request is made. There is no compatibility reader.

## What the forwarder still sees

Envelopes hide content. They do not hide traffic. The coordinator still sees who sends to whom, how much and when, and it can delay or drop records. A relay that has seen a member’s advertised public keys can also spend that member’s prekeys on bogus capsules. That amounts to dropping the messages, and the re-seal path recovers them.

Other limits apply as well:

- The envelope does not authenticate its sender. Callers sign the plaintext. The site signs texts and file writes and checks a hash of each whole file.
- Group plaintext stays in the browser’s IndexedDB on each member’s device. Envelopes protect content in transit, not on a compromised device.
- The blind introduction that brings a newcomer into a group still starts with an ML-KEM-768 session.
- Membership certificates are signed with each member’s chosen identity. A member who chose Ed25519 signs with classical security only; ML-DSA-65 and SLH-DSA identities sign with post-quantum algorithms.

We know of no counterexample to the claim that a non-recipient forwarder cannot read a message. We have not proved it either. The argument rests on the KEM and AEAD assumptions and on the binding listed above. An attack that opened a capsule without the recipient’s prekey secret would refute it, and so would a code path that sent plaintext to a forwarder. The tests check the second case for the paths we know about.

## Related designs

Messaging Layer Security gives a group one evolving key schedule through a ratchet tree. Our envelopes are closer to the one-time prekeys of Signal’s PQXDH, applied once per recipient per message. That costs one capsule per recipient for every message. In exchange, the group needs no shared key schedule, and a member who leaves receives no capsule for any later message. [R. Barnes et al., _The Messaging Layer Security (MLS) Protocol_, RFC 9420 (2023)](https://www.rfc-editor.org/rfc/rfc9420.html) · [E. Kret and R. Schmidt, _The PQXDH Key Agreement Protocol_, Signal (2023)](https://signal.org/docs/specifications/pqxdh/)

## Verification

On local services, the site’s group tests ran in Chromium and Firefox with three and four members. They included a member reached only through the coordinator, files, voice, reloads and a coordinator handoff. WebKit ran the reload checks. Under 0.22.0, one group text took about 0.6 seconds. A burst of ten to one recipient took 4.9 seconds, because each message waited for its receipt. The [next field note](/blog/faster-hqc-in-constant-time/) explains how 0.23.0 cut those times. We have not run this on physical devices across independent networks.

One question is open: how much does traffic alone reveal to a coordinator in a small group? With three people, who sends to whom and when may say a lot. Fixed-size cells hide length but not timing. An experiment could ask observers to guess conversation structure from relay logs alone, then compare their guesses with chance.
