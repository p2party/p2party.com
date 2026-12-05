---
title: "Twenty-nine times faster HQC without giving up constant time"
slug: "faster-hqc-in-constant-time"
description: "HQC-5 in the browser spent its time multiplying polynomials one bit at a time. SDK 0.23.0 multiplies whole 64-bit words instead, with no secret-dependent branches or addresses. How the trick works, how we checked it, and the assumption it rests on."
author: "p2party"
date: "2026-12-05"
series: "Field notes"
seriesOrder: 20
status: "published"
storyPeriod: "2026-12-04"
commitAnchors:
  - "791aabe"
  - "b7951ca"
  - "e3cd6c7"
tags:
  - "HQC"
  - "constant time"
  - "WebAssembly"
  - "performance"
  - "post-quantum"
---

With SDK 0.22.0, p2party.com’s group test took about half a second to deliver one short text among three people. Ten quick texts through the coordinator took 4.9 seconds. Every message gives each recipient an HQC-5 capsule to open. In headless Chromium 159 on an Apple M2 Max, opening one took 260.5 ms. Could that code run faster without leaking secrets through its timing?

## Where the time went

HQC computes with polynomials whose coefficients are bits. Arithmetic is modulo 2, so adding two polynomials is a bitwise XOR and nothing ever carries. For HQC-5 a polynomial has 57,637 coefficients, which the code stores in 901 64-bit words. The specification multiplies these polynomials as if they were dense, even when one is sparse. It says this avoids leaking information. [P. Gaborit et al., _Hamming Quasi-Cyclic (HQC)_, specification v5.1 (2026), §3.4](https://pqc-hqc.org/doc/hqc_specifications_v5.1.pdf)

Multiplying without carries is called carry-less multiplication. Many desktop CPUs have an instruction for it, but WebAssembly does not. The browser build therefore compiled HQC’s portable reference code. That code splits the polynomials with Karatsuba’s method until pieces are 16 words long. Then it walks through one operand bit by bit, masking and XORing shifted copies of the other. The walk is constant time, because every bit costs the same whether it is 0 or 1. It is also slow.

SDK 0.23.0 replaces that one function, `vect_mul`, and changes nothing else in HQC. The result: key generation, encapsulation and decapsulation all became about 29 times faster in Chromium, so most of their time must have been spent in that function.

## Integer multiplication with holes

An ordinary integer multiplier is fast. On the CPUs that run browsers, it is generally taken to run in the same time for any operands; we return to that assumption below. Its only problem for this job is carries. Here is a small example.

Write _x_⁴ + 1 as bits: `0001 0001`, the integer 17. Its carry-less square is _x_⁸ + 1, because the two cross terms _x_⁴ + _x_⁴ cancel. The integer square is 17 × 17 = 289, binary `1 0010 0001`. That has bits 8, 5 and 0 set. The two cross terms added to 2 × 2⁴, which carried into bit 5. Bit 4 is 0, the XOR of the two terms. Keep only bits 0, 4 and 8 with the mask `0001 0001 0001`. The result is 257, which is _x_⁸ + 1, the correct answer.

The carry landed in a hole, and the mask threw it away. BearSSL uses this technique for GHASH in its `ctmul64` code. The p2party implementation applies it to HQC. [T. Pornin, _Constant-Time Crypto_, BearSSL](https://www.bearssl.org/constanttime.html)

Each 64-bit operand is split into four copies. The first keeps bits 0, 4, 8 and so on, the second bits 1, 5, 9, and so on. Multiplying a copy of one operand by a copy of the other gives sixteen integer products. Each product puts its useful bits in one class of positions spaced four apart. Why can the carries not reach the next useful bit? A column below bit 60 collects at most 15 ones. Counting every lower column of the same class, the total below any useful bit stays smaller than that bit’s value, so no carry reaches it. Near the top of the word, a column of 16 can carry past bit 63, where it falls out of the 64-bit result. Masking each class and ORing the four classes gives the low 64 bits of the carry-less product. The same steps on bit-reversed operands give the high 64 bits. Products along one output diagonal are XORed together before masking, so each output word costs one mask and one reversal.

Above this base case, Karatsuba’s method now stops at 8 words instead of 16. Among the cut-offs the 901-word recursion can reach, 8 measured fastest in WebAssembly. WebAssembly SIMD showed no gain and is not enabled. [The replacement file and its argument](https://github.com/p2party/p2party-js/blob/v0.23.0/src/cryptography/hqc5_gf2x.c) · [Commit](https://github.com/p2party/p2party-js/commit/b7951ca)

## Why it should still be constant time

The file’s header states the argument. No branch, loop bound or memory address depends on operand data. Loop bounds, Karatsuba split points and array indices depend only on the public length and loop counters. The code uses no tables. Data flows only through AND, XOR, OR, shifts by constant amounts and 64-bit integer multiplication. The argument assumes nothing about which operand is secret. The code also erases its secret-derived stack values before returning. The upstream reference leaves its 115 KiB Karatsuba buffer unerased.

It all rests on one assumption: 64-bit integer multiplication takes the same time whatever the operands. The header says this holds on the x86-64 and AArch64 CPUs that run browsers. On ARMv7-A, WebAssembly’s 64-bit multiply is built from `UMULL` instructions. libsodium’s X25519 and Ed25519 code in the same WebAssembly module already relies on this property.

The assumption is a known weak point. BearSSL keeps a table of CPUs. It marks most x86-64 cores as constant time and some older and embedded cores as not. It lists the A64 state of Cortex-A cores as unknown. On AArch64, the architecture promises data-independent timing for listed instructions only while the DIT flag is set. WebAssembly code cannot set that flag, and whether a browser engine sets it is the engine’s choice. Cores whose multipliers finish early on small operands, such as some microcontrollers, are not a target. [T. Pornin, _Constant-Time Mul_, BearSSL](https://www.bearssl.org/ctmul.html)

The argument is written down, not machine-checked. It covers the C source and the WebAssembly operations it compiles to. A browser engine that compiled a multiply into an operand-dependent sequence, or a CPU whose multiplier timing depended on its inputs, would break it. A statistical timing test of the WebAssembly build on several x86-64 and AArch64 machines would be useful evidence. No such test is part of this release. [O. Reparaz, J. Balasch and I. Verbauwhede, _Dude, is my code constant time?_, DATE 2017, IACR ePrint 2016/1123](https://eprint.iacr.org/2016/1123)

## How we checked that it computes the same thing

A faster multiply that is occasionally wrong would break decapsulation, or worse, change keys silently. The tests compare the new function with the vendored reference `gf2x.c` on random dense, sparse, edge-case and aliased operands. They run both compiled natively under AddressSanitizer and UndefinedBehaviorSanitizer, and both compiled to WebAssembly. The shipped module must also reproduce upstream’s v5.1.0 known-answer values. It must also reproduce the digest of a 16-round KEM chain produced by the 0.22.0 reference build. The upstream source tree stays byte for byte under its pinned digest. The build records the replacement file and its own digest. [Differential tests](https://github.com/p2party/p2party-js/blob/v0.23.0/tests/cryptography/hqc5Gf2x.test.ts)

## The measurements

On an Apple M2 Max:

| Operation     | Bun 1.4.5, before → after | Headless Chromium 159, before → after |
| ------------- | ------------------------: | ------------------------------------: |
| Key pair      |          34.3 ms → 1.7 ms |                      64.1 ms → 2.2 ms |
| Encapsulation |          69.5 ms → 3.3 ms |                     128.3 ms → 4.3 ms |
| Decapsulation |         140.9 ms → 7.2 ms |                     260.5 ms → 8.9 ms |

That is about 20 times faster under Bun and about 29 times faster in Chromium. The title uses the browser figure, because the browser is where people run p2party.

## Two more changes in 0.23.0

An encapsulation does not depend on the message, so it need not wait for one. Named-room prekeys and group envelopes now encapsulate to a peer’s prekey as soon as its advert arrives. A send then only derives its key and seals. Under Bun that takes about 0.2 ms instead of 3.6 to 5.5 ms. The wire bytes and key derivation do not change. Precomputed secrets are bounded to one per advertised pair on a named connection and 64 per group instance, about 1 MiB. They are erased when used, abandoned or replaced, when a peer is dropped and on destroy.

Browsers also run HQC in a pool of up to min(4, cores − 1) workers instead of one. Under Bun, four senders’ capsules opened at 508 per second instead of 144. Each worker receives the WebAssembly bytes the page already loaded, so the offline path still makes no network request. [CHANGELOG 0.23.0](https://github.com/p2party/p2party-js/blob/v0.23.0/CHANGELOG.md)

## What a group felt

We measured with p2party.com’s group harness: Chromium, three members, on local services.

- One text: 0.55 s before, 25 to 60 ms after.
- A burst of ten through the coordinator: 4.9 s before, 0.27 s after.
- A 1.5 MB file: 0.85 s before, 0.3 s after.

The burst figure has two causes. The same site release lets up to eight texts be in flight to each recipient, where before each text waited for the previous receipt. Faster HQC alone does not explain the whole burst improvement, and these runs do not separate the two causes. The site release with 0.23.0 is [`e3cd6c7`](https://github.com/p2party/p2party.com/commit/e3cd6c7).

0.23.0 also changes the wire format for named rooms. Cells after the first carry 55,721 real bytes again, so a 1 MiB file takes 20 cells instead of 23. A 0.22 receiver refuses a 0.23 sender’s files.

## What we have not verified

We have not measured these figures on phones, other CPUs or real networks between independent sites. The bytes on the wire did not change. On a relay capped at 32,000 bytes per second, transmission is now more likely than cryptography to set the pace. The question we would most like answered is about timing. Does the WebAssembly multiply take the same time for every input on the ARM phones people actually carry? A measurement that found it did not would turn a speed-up into a leak.
