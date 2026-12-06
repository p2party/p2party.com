---
title: "Counting relay grants by address"
slug: "counting-relay-grants-by-address"
description: "Anyone could take our relay’s whole capacity: an account is a signing key, and thirteen fresh keys from one address took all 50 grants. Server 0.12.2 also counts every grant against the address that asks for it, in memory only. What that costs people who share one carrier address."
author: "p2party"
date: "2026-12-06"
series: "Field notes"
seriesOrder: 29
status: "published"
storyPeriod: "2026-12-06"
commitAnchors:
  - "a3b395c"
  - "a7471d1"
tags:
  - "relay"
  - "rate limits"
  - "privacy"
  - "operations"
---

How many relay grants could one person take from our server? Until this release, all of them.

When two browsers cannot connect directly, their encrypted traffic can run through a TURN relay. Our relay hands out grants: a credential that lets one connection run through it for 15 minutes. It can hold 50 grants at a time.

## The problem

Anyone could ask for a grant over the public HTTPS path, `/service/relay-grant`, with an account. A p2party account is a signing key, and a fresh key costs nothing to make. The only limit was four grants an hour per account. In a local test, thirteen keys from one address took all 50 grants, each relaying for 15 minutes, and everyone else was told `relay_busy`.

We found it on 6 December, in a security review of the ways into the coming one room through our server.

## Why accounts could not limit it

A limit per account counts keys, and keys are free. Making them cost something would mean tying each to something scarce, such as a phone number, and a p2party account is tied to nothing. What a script cannot make for free is a network address, so the relay now counts addresses too.

First it had to see them. On our hosts the relay runs on its own machine, and grant requests reach it through the signaling host’s proxy, which removed the client’s address. Every request seemed to come from the signaling host.

## What is counted now

p2party-server 0.12.2 counts every grant the relay issues against the client’s address, whatever account, seat or connection asks for it:

- 4 an hour for an IPv4 address or an IPv6 /64;
- 8 an hour for its IPv4 /24 or IPv6 /48.

A device can change its IPv6 address within its /64 at will, so the /64 counts as one address. A grant counts for its hour even when it is returned early. A source past either budget is refused with `relay_busy` and told how long to wait, before it is asked to do any work. The limit of four an hour per account stays. [Release 0.12.2](https://github.com/p2party/p2party-server/releases/tag/v0.12.2) · [The change](https://github.com/p2party/p2party-server/commit/a3b395c)

The signaling host’s proxy now writes the client’s address into the `X-Real-IP` header, overwriting any the client sent. The relay host trusts that header only from the signaling host’s private address. From any other peer the header is ignored, and the request counts under the address it came from.

## What is not stored

No grant row holds an address, or anything derived from one. The counts live only in the memory of the process that issues grants: for each address, and each /24 or /48, the times of its grants in the last hour. A restart forgets them. [`src/relay/sourceGrants.ts`](https://github.com/p2party/p2party-server/blob/v0.12.2/src/relay/sourceGrants.ts)

What changes is who sees the address of a grant request over HTTPS. On our hosts, before 0.12.2, only the signaling host’s proxy did. Now the process that issues grants sees it too and keeps its count for an hour. The TURN server already saw the address of every connection it relayed: a relay cannot work otherwise.

## What it costs

People who share one address share its budget. Many phones on mobile data reach the internet through one carrier IPv4 address, so together they get 4 grants an hour from it, and 8 from its /24. The fifth of them to need a relay within the hour gets none, and its link stays direct or fails.

Most joins need no relay. Browsers connect directly when the network lets them, and a guest asks for a relay only after a direct attempt has failed.

## What we checked

The release went live on 6 December at about 11:00 EET. On production:

- signaling’s `/health` reports 0.12.2;
- the proxy and relay settings are in place;
- one real grant was issued in 242 ms and returned.

The limits themselves were tested in the server’s tests, against a local database. Fresh keys from one address got four grants and then `relay_busy`, and its /24 got eight in all. Another network was not held back. A peer other than the trusted proxy counted as itself, whatever address it named in `X-Real-IP`. No grant row held an address. We did not exhaust the limit on production.

## Also in this release

The same release keeps open signaling WebSockets through a reload of the proxy’s configuration. A reload used to close every one at once, and every browser reconnected. Now the sockets open at a reload close ten minutes later, and one that ends sooner is never cut. The rollout’s own reloads still closed them at once, because the configuration they replaced had no such delay. [The change](https://github.com/p2party/p2party-server/commit/a7471d1)

How many people share one carrier address on mobile data, and how many of them need a relay in the same hour? Measurements across real networks will have to say.
