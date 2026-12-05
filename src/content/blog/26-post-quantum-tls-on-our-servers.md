---
title: "Post-quantum TLS on our servers, and what stays classical"
slug: "post-quantum-tls-on-our-servers"
description: "After the NSA’s call and two joint statements on post-quantum cryptography, our signaling server and introduction stores accept only TLS 1.3 with the X25519MLKEM768 hybrid. Every browser engine we tried refused Ed25519 certificates, so ours are ECDSA P-384. Who is locked out, what stays classical and what we have not verified."
author: "p2party"
date: "2026-12-05"
series: "Field notes"
seriesOrder: 26
status: "published"
storyPeriod: "2026-12-05"
commitAnchors:
  - "d6df935"
  - "6462779"
  - "625e0a5"
  - "1f0fd00"
tags:
  - "TLS"
  - "post-quantum"
  - "operations"
  - "measurement"
---

If someone records your browser’s traffic to our servers today, what keeps it private if the mathematics under classical cryptography gives way?

TLS, the encryption under every `https://` and `wss://` address, does two jobs. Its key exchange agrees a secret that protects everything sent afterwards. Its certificate proves that the server is ours. Breaking the key exchange opens recorded traffic after the fact. Breaking the certificate lets someone pose as the server, but only while you connect.

## Why now

On 2 December the NSA urged an immediate transition to post-quantum cryptography to protect national security systems. [NSA press release](https://www.nsa.gov/Press-Room/Press-Releases-Statements/Press-Release-View/Article/4662430/nsa-advises-immediate-transition-to-post-quantum-cryptography-to-protect-nation/) · [As reported by Breaking Defense](https://breakingdefense.com/2026/12/nsa-urges-immediate-shift-to-post-quantum-encryption-for-national-security-systems/) The same day Amazon, Anthropic, Apple, Cloudflare, Google, Meta, Microsoft, OpenAI and Oracle strongly supported the U.S. government’s guidance to move to the algorithms in NIST’s post-quantum standards, and to migrate as soon as possible. [Joint statement on transition to post-quantum cryptography](https://openai.com/index/joint-statement-post-quantum-cryptography/)

On 5 December Anthropic and OpenAI said their researchers had found weaknesses in the underlying mathematics of some of the cryptography that protects the internet. The statement names no algorithm and no affected system. It says NIST’s post-quantum standards are not affected. [Anthropic](https://www.anthropic.com/news/joint-statement-cryptography) · [OpenAI](https://openai.com/index/joint-statement-recent-advances-cryptography/) · [CISA joint statement](https://www.cisa.gov/news-events/news/joint-statement-recent-advances-cryptographic-and-cybersecurity-capabilities)

The project’s owner decided that day to respond: the strictest settings our servers allow, and “switch to ed25519 until we have some real pq”.

At 21:35 EET we checked production with an OpenSSL 3.5 client. signaling.p2party.com and the two introduction stores, validator-1 and validator-2, already chose the hybrid X25519MLKEM768 when a client offered it. But signaling also accepted a client offering only X25519, and TLS 1.2. Every certificate was ECDSA P-256. The relay, turn.p2party.com on port 443, used X25519 and refused a client offering only the hybrid.

## Ed25519 certificates, measured

We ran two local Caddy 2.11.9 servers with certificates from Caddy’s internal authority, identical except for the key type. Each browser ignored certificate errors, so the untrusted local authority could not cause a failure.

| Client                       | Ed25519 certificate                                          | P-384 certificate |
| ---------------------------- | ------------------------------------------------------------ | ----------------- |
| Chromium 159.0.8154.6        | refused: `ERR_SSL_VERSION_OR_CIPHER_MISMATCH`                | loaded            |
| Firefox 159.0                | refused: `SSL_ERROR_UNKNOWN`                                 | loaded            |
| WebKit 27.2 on macOS         | refused: “A TLS error caused the secure connection to fail.” | loaded            |
| curl 8.7.1 (SecureTransport) | refused, exit code 35                                        | loaded            |

A site with an Ed25519 certificate is unreachable from all three browser engines, whoever issues it. Let’s Encrypt, which issues ours, offers ECDSA P-256 and P-384 and RSA only, and recommends 384 bits. [Let’s Encrypt, 3 December 2026](https://letsencrypt.org/2026/12/03/crypto-algorithms) So the certificates moved to P-384. The scripts are unpublished; the server’s deployment guide records the results. [Certificates: P-384, not Ed25519](https://github.com/p2party/p2party-server/blob/v0.12.1/deploy/README.md#certificates-p-384-not-ed25519)

## What is now required

p2party-server 0.12.1 was rolled out on 5 December between 23:50 and 00:20 EET. signaling.p2party.com, validator-1.p2party.com and validator-2.p2party.com now accept TLS 1.3 only, and one key exchange: X25519MLKEM768. A client offering only X25519 is refused, and so is a TLS 1.2 client. Their certificates are ECDSA P-384 from Let’s Encrypt. The hybrid combines X25519 with ML-KEM-768, so recorded traffic to our servers now also depends on a NIST standard that the 5 December statement says is unaffected. [NIST, FIPS 203 (2024)](https://doi.org/10.6028/NIST.FIPS.203) We checked each host with the server’s `tools/check-public-tls.sh`. Chromium 159, Firefox 159 and WebKit 27.2 loaded signaling’s `/health`, which reports version 0.12.1 and protocol 7, and opened a WebSocket on `/ws`. [Release 0.12.1](https://github.com/p2party/p2party-server/releases/tag/v0.12.1) · [The release commit](https://github.com/p2party/p2party-server/commit/d6df935) · [The check](https://github.com/p2party/p2party-server/blob/v0.12.1/tools/check-public-tls.sh)

## What it costs

A client that cannot offer the hybrid cannot connect. Current browsers, Bun, Node built on OpenSSL 3.5 (24.8 and later) and Go 1.24 or later offer it. Node 22 and older, tools on OpenSSL 3.0 such as Ubuntu 24.04’s curl and Python, and macOS’s own curl are refused. A browser too old to offer the hybrid is refused too, and we have not measured which versions those are.

Our own Ansible checks, on Ubuntu 24.04’s Python, could not reach a strict site either, and now run under Bun. [Public TLS](https://github.com/p2party/p2party-server/blob/v0.12.1/deploy/README.md#public-tls)

## What stays classical

**Certificates.** P-384 is not post-quantum. Let’s Encrypt plans ML-DSA certificates through Merkle Tree Certificates, aiming at general availability in early February 2027, depending on root programs and browsers. [Let’s Encrypt, 3 June 2026](https://letsencrypt.org/2026/06/03/pq-certs) Until then our servers prove who they are with a classical signature. This is the part the change cannot fix yet.

**The relay.** turn.p2party.com now accepts TLS 1.3 only, but still with X25519 and a P-256 certificate. Its host runs Ubuntu 24.04, whose OpenSSL 3.0 has no hybrid. A runbook to move it to Ubuntu 26.04, with OpenSSL 3.5, is written and has not run. Messages inside a relayed connection are already encrypted between the browsers, with ML-KEM in their handshake. [How browsers agree on keys](/protocol/#how-browsers-agree-on-keys)

**This website.** p2party.com, served by Cloudflare, has not changed. Requiring TLS 1.3 there is written in Terraform and not applied: a plan from the maintainer’s machine would also have replaced every server, so its inputs must be reconciled first. [Server changelog](https://github.com/p2party/p2party-server/blob/master/CHANGELOG.md)

## What we have not verified

- **Real Safari against our hosts.** Safari on the owner’s iPhone, on 5G, negotiated X25519MLKEM768 with Cloudflare, not with our servers. WebKit driven by Playwright on a Mac is not Safari. The phone test against the strict hosts has not run.
- **The hybrid at the relay.** Whether browsers offer the hybrid when they reach a TURN server over TLS is not established.

Do they? Once the relay host runs Ubuntu 26.04, one browser forced onto TURN over TLS, with its first handshake message captured at the relay, will answer it.
