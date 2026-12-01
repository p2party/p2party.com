import { describe, expect, setSystemTime, test } from "bun:test";
import {
  admission,
  group,
  member,
  randomHex,
  register,
  type Device,
} from "./support/rollingGroup";
import {
  applyRollingCertificate,
  authorizeRollingJoin,
  certifyRollingChange,
  createRollingGenesis,
  createRollingVoter,
  proveRollingJoin,
  rollingHandoff,
  observeRollingView,
  rollingDeparture,
  rollingProposalId,
  rollingMajority,
  rollingDisplayName,
  rollingMember,
  verifyRollingChain,
  verifyRollingProposal,
  verifyRollingVote,
  ROLLING_GRANT_MS,
  ROLLING_MAX_EPOCH,
  ROLLING_MAX_MEMBERS,
  ROLLING_MAX_CHAIN_BYTES,
  type RollingView,
  type RollingProposal,
} from "../src/lib/rollingGroupMembership";

const vote = (d: Device, view: RollingView, p: RollingProposal) =>
  d.voter.vote(view, p, { hostDisconnected: true });

describe("room-scoped membership certificates", () => {
  test("native signatures use the room SDK key, with a pinned genesis and immutable verified roster", async () => {
    const { host, chain, view } = await group(1);
    expect(
      await verifyRollingChain(
        JSON.parse(JSON.stringify(chain)),
        view.anchor,
        view.head,
      ),
    ).toEqual(view);
    await expect(verifyRollingChain(chain, randomHex(32))).rejects.toThrow(
      "founding",
    );
    await expect(
      verifyRollingChain(chain, view.anchor, randomHex(32)),
    ).rejects.toThrow("epoch");
    const other = await member("Other");
    await expect(
      verifyRollingChain({
        ...chain,
        genesis: { ...chain.genesis, founder: other.card },
      }),
    ).rejects.toThrow("signature");
    await expect(
      createRollingGenesis(randomHex(16), host.card, host.signer),
    ).rejects.toThrow("fresh");
    await expect(
      authorizeRollingJoin({ ...view }, other.card, host.signer),
    ).rejects.toThrow("Verify");
    expect(Object.isFrozen(view.members)).toBe(true);
    expect(Object.isFrozen(view.members[0])).toBe(true);
    expect(rollingDisplayName("  e\u0301  ")).toBe("é");
    expect(() => rollingMember({ ...host.card, name: "A\u202eB" })).toThrow();
    expect(() =>
      rollingMember({ ...host.card, unverifiedBadge: true }),
    ).toThrow();
  });

  test("host grant and proof bind exact candidate, pin, nonce, room and predecessor; candidates never vote in the old majority", async () => {
    const { host, chain, view } = await group(1),
      guest = await member("Guest"),
      outsider = await member("Outsider");
    const grant = await authorizeRollingJoin(view, guest.card, host.signer);
    await expect(
      authorizeRollingJoin(view, guest.card, outsider.signer),
    ).rejects.toThrow("coordinator");
    await expect(
      proveRollingJoin(view, grant, outsider.signer),
    ).rejects.toThrow("candidate");
    for (const tampered of [
      {
        ...grant,
        member: { ...guest.card, fingerprint: outsider.card.fingerprint },
      },
      { ...grant, nonce: randomHex(16) },
      { ...grant, expiresAt: grant.expiresAt - 1 },
      { ...grant, roomId: randomHex(16) },
      { ...grant, parent: randomHex(32) },
    ])
      await expect(
        proveRollingJoin(view, tampered, guest.signer),
      ).rejects.toThrow();
    const p = await proveRollingJoin(view, grant, guest.signer);
    if (p.type !== "add") throw Error();
    await expect(
      verifyRollingProposal(view, { ...p, proof: grant.signature }),
    ).rejects.toThrow("signature");
    await expect(guest.voter.vote(view, p)).rejects.toThrow("previous");
    const v = await host.voter.vote(view, p);
    await expect(
      verifyRollingVote(view, p, { ...v, at: v.at + 1 }),
    ).rejects.toThrow("signature");
    const cert = await certifyRollingChange(view, p, [v]),
      joined = await applyRollingCertificate(view, cert);
    expect(joined.members).toHaveLength(2);
    expect(
      await verifyRollingChain(
        { ...chain, certificates: [cert] },
        view.anchor,
        joined.head,
      ),
    ).toEqual(joined);
    await expect(applyRollingCertificate(joined, cert)).rejects.toThrow(
      "current",
    );
    await expect(proveRollingJoin(joined, grant, guest.signer)).rejects.toThrow(
      "current",
    );
    await expect(
      verifyRollingVote(view, p, { ...v, voter: outsider.card.identity }),
    ).rejects.toThrow("previous");
  });

  test("quorums count distinct old identities; alternative valid vote subsets yield a single canonical head", async () => {
    const {
        devices: [h, a, b],
        view,
      } = await group(3),
      candidate = await member("New");
    const p = await admission(view, h, candidate);
    const [vh, va, vb] = await Promise.all(
      [h, a, b].map((d) => d.voter.vote(view, p)),
    );
    await expect(certifyRollingChange(view, p, [vh])).rejects.toThrow(
      "majorities",
    );
    await expect(certifyRollingChange(view, p, [vh, vh])).rejects.toThrow(
      "duplicated",
    );
    await expect(certifyRollingChange(view, p, [va, vb])).rejects.toThrow(
      "coordinator",
    );
    await expect(
      certifyRollingChange(view, p, [
        vh,
        { ...va, signature: "00".repeat(64) },
      ]),
    ).rejects.toThrow("signature");
    const left = await applyRollingCertificate(
      view,
      await certifyRollingChange(view, p, [vh, va]),
    );
    const right = await applyRollingCertificate(
      view,
      await certifyRollingChange(view, p, [vb, vh]),
    );
    expect(left).toEqual(right);
    expect(left.head).toBe(await rollingProposalId(p));
  });

  test("racing proposals lock a signer once; an unsuccessful split leaves both changes uncertified", async () => {
    const {
      devices: [h, a, b, c],
      view,
    } = await group(4);
    const [p, q] = await Promise.all(
      [member("One"), member("Two")].map(async (d) =>
        admission(view, h, await d),
      ),
    );
    const raced = await Promise.allSettled(
      [p, q].map((choice) => createRollingVoter(h.signer).vote(view, choice)),
    );
    const selected = raced[0].status === "fulfilled" ? p : q,
      other = selected === p ? q : p;
    expect(
      raced.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    const saved = await h.voter.vote(view, selected);
    expect(await createRollingVoter(h.signer).vote(view, selected)).toEqual(
      saved,
    );
    const [va, vb, vc] = await Promise.all([
      a.voter.vote(view, selected),
      b.voter.vote(view, other),
      c.voter.vote(view, other),
    ]);
    await expect(
      certifyRollingChange(view, selected, [saved, va]),
    ).rejects.toThrow("majorities");
    await expect(certifyRollingChange(view, other, [vb, vc])).rejects.toThrow(
      "majorities",
    );
    await expect(a.voter.vote(view, other)).rejects.toThrow("already voted");
    await expect(b.voter.vote(view, selected)).rejects.toThrow("already voted");
  });

  test("a disconnected host is removed only by both majorities including the deterministic successor", async () => {
    const { devices, host, view, chain } = await group(5),
      candidate = await member("Next");
    const stale = await admission(view, host, candidate);
    const p = rollingHandoff(view);
    if (p.type !== "handoff") throw Error();
    const next = devices.find((d) => d.card.identity === p.successor)!;
    const rest = devices.filter((d) => d !== host && d !== next);
    expect(p.successor).toBe(
      devices
        .slice(1)
        .map((d) => d.card.identity)
        .sort()[0],
    );
    await expect(next.voter.vote(view, p)).rejects.toThrow("disconnect");
    await expect(vote(host, view, p)).rejects.toThrow("eligible");
    await expect(
      vote(rest[0], view, { ...p, successor: rest[0].card.identity }),
    ).rejects.toThrow("designated");
    const votes = await Promise.all(rest.map((d) => vote(d, view, p)));
    await expect(certifyRollingChange(view, p, votes)).rejects.toThrow(
      "coordinator",
    );
    const designatedVote = await vote(next, view, p);
    await expect(
      certifyRollingChange(view, p, [designatedVote, votes[0]]),
    ).rejects.toThrow("majorities");
    const cert = await certifyRollingChange(view, p, [
      designatedVote,
      votes[0],
      votes[1],
    ]);
    const elected = await applyRollingCertificate(view, cert);
    expect(elected.host).toBe(next.card.identity);
    expect(elected.members).toEqual(
      view.members.filter((m) => m.identity !== host.card.identity),
    );
    await expect(verifyRollingProposal(elected, stale)).rejects.toThrow(
      "current",
    );
    await expect(
      authorizeRollingJoin(elected, candidate.card, host.signer),
    ).rejects.toThrow("coordinator");
    await expect(
      authorizeRollingJoin(elected, host.card, next.signer),
    ).rejects.toThrow("fresh");
    chain.certificates.push(cert);
    const updated = await register(
      chain,
      elected,
      devices.filter((d) => d !== host),
      candidate,
    );
    expect(updated.members).toHaveLength(5);
    expect(await verifyRollingChain(chain, view.anchor, updated.head)).toEqual(
      updated,
    );
    await expect(next.voter.vote(view, stale)).rejects.toThrow("later");
    observeRollingView(host.signer, updated);
    await expect(
      authorizeRollingJoin(view, candidate.card, host.signer),
    ).rejects.toThrow("later certified");
    expect(() => observeRollingView(host.signer, view)).toThrow(
      "later certified",
    );
  });

  test("two surviving guests can certify a three-person handoff; one isolated member cannot replace a coordinator", async () => {
    const {
      devices: [, g1, g2],
      view,
    } = await group(3);
    const p = rollingHandoff(view);
    const [a, b] = await Promise.all([g1, g2].map((d) => vote(d, view, p)));
    await expect(certifyRollingChange(view, p, [a])).rejects.toThrow(
      "majorities",
    );
    const pair = await applyRollingCertificate(
      view,
      await certifyRollingChange(view, p, [a, b]),
    );
    expect(pair.members).toHaveLength(2);
    expect(() => rollingHandoff(pair)).toThrow("majority");
  });

  test("a guest departure needs local observations, old and new majorities and the current coordinator", async () => {
    const {
        devices: [h, a, b, c, d],
        view,
        chain,
      } = await group(5),
      id = a.card.identity;
    const p = rollingDeparture(view, id),
      observed = { disconnectedMember: id };
    expect(() => rollingDeparture(view, h.card.identity)).toThrow(
      "non-coordinator",
    );
    expect(() => rollingDeparture(view, randomHex(32))).toThrow(
      "non-coordinator",
    );
    await expect(a.voter.vote(view, p, observed)).rejects.toThrow("eligible");
    await expect(h.voter.vote(view, p)).rejects.toThrow("disconnect");
    await expect(
      h.voter.vote(view, p, { disconnectedMember: b.card.identity }),
    ).rejects.toThrow("disconnect");
    const [vh, vb, vc, vd] = await Promise.all(
      [h, b, c, d].map((m) => m.voter.vote(view, p, observed)),
    );
    await expect(certifyRollingChange(view, p, [vh, vb])).rejects.toThrow(
      "majorities",
    );
    await expect(certifyRollingChange(view, p, [vb, vc, vd])).rejects.toThrow(
      "coordinator",
    );
    const cert = await certifyRollingChange(view, p, [vh, vb, vc]);
    const live = await applyRollingCertificate(view, cert);
    expect(live.host).toBe(h.card.identity);
    expect(live.members).toEqual(view.members.filter((m) => m.identity !== id));
    await expect(authorizeRollingJoin(live, a.card, h.signer)).rejects.toThrow(
      "fresh",
    );
    const guest = await member("Returning guest");
    await expect(
      authorizeRollingJoin(
        live,
        { ...guest.card, fingerprint: a.card.fingerprint },
        h.signer,
      ),
    ).rejects.toThrow("fresh");
    chain.certificates.push(cert);
    expect(await verifyRollingChain(chain, view.anchor, live.head)).toEqual(
      live,
    );
  });

  test("a transient signing failure keeps its choice across wrappers and can retry the identical vote", async () => {
    const { host, view } = await group(1),
      [a, b] = await Promise.all([member("One"), member("Two")]);
    const [p, q] = await Promise.all(
      [a, b].map((d) => admission(view, host, d)),
    );
    const broken = {
      identity: host.card.identity,
      sign: async () => {
        throw Error("temporary signing failure");
      },
    };
    await expect(createRollingVoter(broken).vote(view, p)).rejects.toThrow(
      "temporary",
    );
    await expect(host.voter.vote(view, q)).rejects.toThrow("already voted");
    const v = await host.voter.vote(view, p);
    expect(await verifyRollingVote(view, p, v)).toEqual(v);
  });

  test("expiry blocks new votes; a completed certificate still verifies during later catch-up", async () => {
    const { host, chain, view } = await group(1),
      guest = await member("Guest");
    const p = await admission(view, host, guest),
      v = await host.voter.vote(view, p);
    const c = await certifyRollingChange(view, p, [v]);
    const now = Date.now();
    try {
      setSystemTime(now + ROLLING_GRANT_MS + 1000);
      await expect(
        proveRollingJoin(view, p.grant, guest.signer),
      ).rejects.toThrow("time window");
      await expect(verifyRollingProposal(view, p)).rejects.toThrow(
        "time window",
      );
      await expect(host.voter.vote(view, p)).rejects.toThrow("time window");
      await expect(
        verifyRollingVote(view, p, { ...v, at: p.grant.expiresAt }),
      ).rejects.toThrow("time window");
      expect(
        (await verifyRollingChain({ ...chain, certificates: [c] }, view.anchor))
          .members,
      ).toHaveLength(2);
    } finally {
      setSystemTime();
    }
  });

  test("group capacity and chain bounds are explicit", async () => {
    const { host, view, chain } = await group(ROLLING_MAX_MEMBERS),
      ninth = await member("Extra");
    await expect(
      authorizeRollingJoin(view, ninth.card, host.signer),
    ).rejects.toThrow("full");
    await expect(
      verifyRollingChain({
        ...chain,
        certificates: Array(ROLLING_MAX_EPOCH + 1).fill(null),
      }),
    ).rejects.toThrow("history");
    const large = {
      ...chain,
      certificates: Array(ROLLING_MAX_EPOCH).fill(chain.certificates.at(-1)),
    };
    expect(JSON.stringify(large).length).toBeGreaterThan(
      ROLLING_MAX_CHAIN_BYTES,
    );
    await expect(verifyRollingChain(large)).rejects.toThrow("portable limit");
  });

  test("replicas seeing full and minimal valid certificates stop at the same history budget", async () => {
    const { host, devices, chain, view } = await group(7);
    let full = view,
      minimal = await verifyRollingChain(
        {
          genesis: chain.genesis,
          certificates: chain.certificates.map((c, index) => ({
            ...c,
            votes: c.votes.slice(0, rollingMajority(index + 1)),
          })),
        },
        view.anchor,
        view.head,
      );
    let extra: Device | undefined;
    for (let i = 0; i < ROLLING_MAX_EPOCH - view.epoch; i++) {
      const removing = Boolean(extra);
      extra ??= await member("Rotating guest");
      const p = removing
        ? rollingDeparture(full, extra.card.identity)
        : await admission(full, host, extra);
      const verdicts = await Promise.allSettled(
        [full, minimal].map((v) => verifyRollingProposal(v, p)),
      );
      expect(verdicts[0].status).toBe(verdicts[1].status);
      if (verdicts[0].status === "rejected") {
        expect(verdicts[0].reason.message).toContain("portable limit");
        return;
      }
      const votes = await Promise.all(
        devices.map((d) =>
          d.voter.vote(full, p, { disconnectedMember: extra!.card.identity }),
        ),
      );
      const small = votes.slice(0, rollingMajority(full.members.length));
      [full, minimal] = await Promise.all([
        applyRollingCertificate(full, { proposal: p, votes }),
        applyRollingCertificate(minimal, { proposal: p, votes: small }),
      ]);
      expect(full.head).toBe(minimal.head);
      if (removing) extra = undefined;
    }
    throw Error("The scenario did not reach the portable byte budget.");
  });
});
