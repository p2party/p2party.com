import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { group, member, randomHex } from "./support/rollingGroup";
import {
  applyRollingCertificate,
  certifyRollingChange,
  rollingDeparture,
  rollingHandoff,
  signRollingAlive,
  signRollingLoss,
  signRollingProbe,
  verifyRollingAlive,
  verifyRollingLoss,
  verifyRollingProbe,
  verifyRollingChain,
  ROLLING_PROBE_GRACE_MS,
  ROLLING_PROBE_TTL_MS,
} from "../src/lib/rollingGroupMembership";

afterEach(() => setSystemTime());

describe("corroborating a disconnected ordinary member", () => {
  test("two authenticated witnesses and a timed personal challenge let remote voters help remove a leaf, subject to the existing joint quorum", async () => {
    const {
      view,
      devices: [host, witness, a, b, target, remaining],
    } = await group(6);
    const targetId = target.card.identity,
      p = rollingDeparture(view, targetId);
    const time = Date.now();
    setSystemTime(time);
    const votes = await Promise.all(
      [host, witness].map((d) =>
        d.voter.vote(view, p, { disconnectedMember: targetId }),
      ),
    );
    const proofs = await Promise.all(
      [a, b].map(async (d) => {
        const challenge = await signRollingProbe(view, d.signer, targetId);
        const lossEvidence = await Promise.all(
          [host, witness].map((w) =>
            signRollingLoss(
              view,
              w.signer,
              challenge,
              time - ROLLING_PROBE_GRACE_MS,
            ),
          ),
        );
        return { challenge, lossEvidence, challengeUnanswered: targetId };
      }),
    );
    await expect(a.voter.vote(view, p, proofs[0])).rejects.toThrow("grace");
    setSystemTime(time + ROLLING_PROBE_GRACE_MS);
    await expect(
      a.voter.vote(view, p, {
        ...proofs[0],
        lossEvidence: [proofs[0].lossEvidence[0]],
      }),
    ).rejects.toThrow("Two independent");
    await expect(
      a.voter.vote(view, p, {
        ...proofs[0],
        lossEvidence: [proofs[0].lossEvidence[0], proofs[0].lossEvidence[0]],
      }),
    ).rejects.toThrow("distinct");
    await expect(b.voter.vote(view, p, proofs[0])).rejects.toThrow(
      "own current",
    );
    await expect(
      a.voter.vote(view, p, {
        ...proofs[0],
        challengeUnanswered: remaining.card.identity,
      }),
    ).rejects.toThrow("disconnect");
    const remote = await a.voter.vote(view, p, structuredClone(proofs[0]));
    await expect(
      certifyRollingChange(view, p, [...votes, remote]),
    ).rejects.toThrow("majorities");
    const final = await b.voter.vote(view, p, structuredClone(proofs[1]));
    const certificate = await certifyRollingChange(view, p, [
      ...votes,
      remote,
      final,
    ]);
    const next = await applyRollingCertificate(
      view,
      structuredClone(certificate),
    );
    expect(next.members.map((x) => x.identity)).not.toContain(targetId);
    expect(next.host).toBe(host.card.identity);
    expect(Object.keys(certificate).sort()).toEqual(["proposal", "votes"]);
    expect(Object.isFrozen(certificate)).toBe(true);
    expect(Object.isFrozen(certificate.votes)).toBe(true);
    await expect(
      verifyRollingLoss(next, proofs[0].challenge, proofs[0].lossEvidence[0]),
    ).rejects.toThrow("room or epoch");
  });

  test("a valid target response cancels that voter’s probe, and stale signed loss cannot be reused under a fresh or superseding challenge", async () => {
    const {
        view,
        chain,
        devices: [h, w, v, t],
      } = await group(4),
      now = Date.now();
    setSystemTime(now);
    const id = t.card.identity,
      remove = rollingDeparture(view, id),
      token = randomHex(16);
    const challenge = await signRollingProbe(view, v.signer, id, token),
      lossEvidence = await Promise.all(
        [h, w].map((d) =>
          signRollingLoss(
            view,
            d.signer,
            challenge,
            now - ROLLING_PROBE_GRACE_MS,
          ),
        ),
      );
    const alive = await signRollingAlive(view, t.signer, challenge);
    const sameEpoch = await verifyRollingChain(
      structuredClone(chain),
      view.anchor,
      view.head,
    );
    expect(sameEpoch).not.toBe(view);
    await expect(
      verifyRollingAlive(view, challenge, {
        ...alive,
        signature: lossEvidence[0].signature,
      }),
    ).rejects.toThrow("signature");
    await expect(verifyRollingLoss(view, challenge, alive)).rejects.toThrow();
    expect(
      (
        await verifyRollingAlive(
          sameEpoch,
          structuredClone(challenge),
          structuredClone(alive),
        )
      ).from,
    ).toBe(id);
    setSystemTime(now + ROLLING_PROBE_GRACE_MS);
    await expect(
      v.voter.vote(view, remove, {
        challenge,
        lossEvidence,
        challengeUnanswered: id,
      }),
    ).rejects.toThrow("answered");
    const next = await signRollingProbe(sameEpoch, v.signer, id);
    await expect(
      verifyRollingLoss(view, next, lossEvidence[0]),
    ).rejects.toThrow("match");
    await expect(
      v.voter.vote(view, remove, {
        challenge,
        lossEvidence,
        challengeUnanswered: id,
      }),
    ).rejects.toThrow("own current");
    const reusedNonce = await signRollingProbe(view, v.signer, id, token);
    expect(reusedNonce.signature).not.toBe(challenge.signature);
    await expect(
      verifyRollingLoss(view, reusedNonce, lossEvidence[0]),
    ).rejects.toThrow();
    await expect(
      verifyRollingAlive(view, reusedNonce, alive),
    ).rejects.toThrow();
    setSystemTime(reusedNonce.issuedAt + ROLLING_PROBE_TTL_MS);
    await expect(verifyRollingProbe(view, reusedNonce)).rejects.toThrow(
      "time window",
    );
    await expect(
      v.voter.vote(view, remove, {
        challenge: reusedNonce,
        lossEvidence,
        challengeUnanswered: id,
      }),
    ).rejects.toThrow("time window");
  });

  test("observers cannot answer as the target, sign for outsiders, skip grace, or apply this mechanism to host succession or two-person rooms", async () => {
    const {
        view,
        devices: [h, w, v, t],
      } = await group(4),
      other = await group(4),
      outsider = await member("Outsider"),
      pair = await group(2);
    const time = Date.now(),
      target = t.card.identity;
    setSystemTime(time);
    await expect(
      signRollingProbe(
        pair.view,
        pair.host.signer,
        pair.devices[1].card.identity,
      ),
    ).rejects.toThrow("four");
    await expect(
      signRollingProbe(view, v.signer, h.card.identity),
    ).rejects.toThrow("ordinary");
    await expect(
      signRollingProbe(view, v.signer, v.card.identity),
    ).rejects.toThrow("distinct");
    await expect(
      signRollingProbe(view, v.signer, outsider.card.identity),
    ).rejects.toThrow("uncertified");
    const probe = await signRollingProbe(view, v.signer, target);
    await expect(
      verifyRollingProbe(view, { ...probe, nonce: randomHex(16) }),
    ).rejects.toThrow("signature");
    await expect(verifyRollingProbe(other.view, probe)).rejects.toThrow(
      "room or epoch",
    );
    await expect(signRollingAlive(view, h.signer, probe)).rejects.toThrow(
      "target",
    );
    await expect(
      signRollingLoss(view, w.signer, probe, time - 100),
    ).rejects.toThrow("grace");
    const lostAt = time - ROLLING_PROBE_GRACE_MS;
    await expect(
      signRollingLoss(view, v.signer, probe, lostAt),
    ).rejects.toThrow("independent");
    await expect(
      signRollingLoss(view, t.signer, probe, lostAt),
    ).rejects.toThrow("independent");
    await expect(
      signRollingLoss(view, outsider.signer, probe, lostAt),
    ).rejects.toThrow("uncertified");
    const loss = await signRollingLoss(view, h.signer, probe, lostAt);
    await expect(
      verifyRollingLoss(view, probe, { ...loss, from: w.card.identity }),
    ).rejects.toThrow("signature");
    setSystemTime(time + ROLLING_PROBE_GRACE_MS);
    const inputs = {
      challenge: probe,
      lossEvidence: [loss, loss],
      challengeUnanswered: target,
    };
    await expect(
      v.voter.vote(view, rollingHandoff(view, v.card.identity), inputs),
    ).rejects.toThrow("disconnect");
    await expect(
      v.voter.vote(view, rollingDeparture(view, w.card.identity), inputs),
    ).rejects.toThrow("disconnect");
  });
});

describe("pausing a disconnected member's seat", () => {
  test("voters without a link pause the seat with no liveness probe; the same claim cannot retire it", async () => {
    const {
      view,
      devices: [host, a, b, c, target],
    } = await group(5, true);
    const targetId = target.card.identity;
    const pause = rollingDeparture(view, targetId, true);
    const votes = await Promise.all(
      [host, a, b].map((d) =>
        d.voter.vote(view, pause, { unreachableMember: targetId }),
      ),
    );
    const certificate = await certifyRollingChange(view, pause, votes);
    const paused = await applyRollingCertificate(view, certificate);
    expect(paused.members.map((m) => m.identity)).not.toContain(targetId);
    expect(paused.paused?.map((m) => m.identity)).toEqual([targetId]);
    // Reaching the member is not the claim: it must name this member.
    await expect(
      c.voter.vote(view, pause, { unreachableMember: a.card.identity }),
    ).rejects.toThrow("disconnect");
    // Retiring the seat for good still needs an observed disconnect, a
    // signed departure or corroborated loss evidence.
    const retire = rollingDeparture(view, targetId);
    await expect(
      c.voter.vote(view, retire, { unreachableMember: targetId }),
    ).rejects.toThrow("disconnect");
  });
});
