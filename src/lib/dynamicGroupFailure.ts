import { deferred } from "./volunteerChannels";
import {
  signRollingProbe,
  verifyRollingProbe,
  signRollingLoss,
  verifyRollingLoss,
  signRollingAlive,
  verifyRollingAlive,
  ROLLING_PROBE_GRACE_MS,
  ROLLING_PROBE_TTL_MS,
  type RollingProbe,
  type RollingLoss,
  type RollingView,
  type RollingSigner,
} from "./rollingGroupMembership";
import type { DynamicFrame } from "./dynamicGroupLink";

type Evidence = {
  challenge: RollingProbe;
  challengeUnanswered: string;
  lossEvidence: RollingLoss[];
};
/** `answered`: the member signed a reply through a neighbour, so it is still
 * here. `evidence`: two witnesses that lost their own edge corroborate the
 * absence. Pausing a seat does not wait for it or use it. */
export type ProbeOutcome = { answered: boolean; evidence?: Evidence };
type Round = {
  view: RollingView;
  probe: RollingProbe;
  via: string[];
  losses: Map<string, RollingLoss>;
  alive: ReturnType<typeof deferred<void>>;
};
type Runtime = {
  signer: RollingSigner;
  current: () => RollingView | undefined;
  online: (id: string) => boolean;
  lossTime: (id: string) => number | undefined;
  observedLoss: (id: string) => boolean;
  witnesses: () => string[];
  send: (id: string, f: DynamicFrame) => Promise<void>;
};
/** A suspect is not a departure certificate. Each voter originates its own
 * fresh, room-bound probe. Only witnesses that previously authenticated the
 * target and personally lost that edge can corroborate an absence. */
export class GroupLossChecks {
  private round?: Round;
  private recent?: Round;
  private pending?: {
    target: string;
    view: RollingView;
    result: Promise<ProbeOutcome>;
  };
  // At most one recent request per certified participant at this epoch.
  private seen = new Map<
    string,
    { nonce: string; at: number; paths: Map<string, number> }
  >();
  constructor(private runtime: Runtime) {}
  reset() {
    this.round?.alive.resolve();
    this.round = undefined;
    this.recent = undefined;
    this.pending = undefined;
    this.seen.clear();
  }
  /** Ask the member, through every authenticated neighbour, to answer. */
  probe(view: RollingView, target: string): Promise<ProbeOutcome> {
    if (this.pending)
      return this.pending.view === view && this.pending.target === target
        ? this.pending.result
        : Promise.resolve({ answered: false });
    const result = this.check(view, target);
    this.pending = { view, target, result };
    void result
      .finally(() => {
        if (this.pending?.result === result) this.pending = undefined;
      })
      .catch(() => {});
    return result;
  }
  private async check(
    view: RollingView,
    target: string,
  ): Promise<ProbeOutcome> {
    const r = this.runtime,
      via = [...new Set(r.witnesses())].filter(
        (id) => id !== target && id !== r.signer.identity && r.online(id),
      );
    const silent = { answered: false };
    if (
      r.current() !== view ||
      target === view.host ||
      r.online(target) ||
      !via.length
    )
      return silent;
    const probe = await signRollingProbe(view, r.signer, target);
    if (r.current() !== view) return silent;
    const round: Round = {
      view,
      probe,
      via,
      losses: new Map(),
      alive: deferred<void>(),
    };
    this.round = round;
    this.recent = round;
    const send = () => {
      for (const peer of via)
        void r.send(peer, { kind: "probe-check", probe }).catch(() => {});
    };
    send();
    const retry = setTimeout(send, Math.floor(ROLLING_PROBE_GRACE_MS / 2));
    let timer: ReturnType<typeof setTimeout>;
    try {
      await Promise.race([
        round.alive.promise,
        new Promise<void>((ok) => {
          timer = setTimeout(ok, ROLLING_PROBE_GRACE_MS + 750);
        }),
      ]);
      if (r.current() !== view) return silent;
      // A verified answer ends the round early and clears it.
      if (this.round !== round || r.online(target)) return { answered: true };
      const observed = [...round.losses.values()].filter((w) =>
        r.online(w.from),
      );
      return view.members.length >= 4 && via.length >= 2 && observed.length >= 2
        ? {
            answered: false,
            evidence: {
              challenge: probe,
              challengeUnanswered: target,
              lossEvidence: observed.slice(0, 2),
            },
          }
        : silent;
    } finally {
      clearTimeout(retry);
      clearTimeout(timer!);
      if (this.round === round) this.round = undefined;
    }
  }
  async receive(source: string, f: DynamicFrame) {
    const r = this.runtime,
      v = r.current();
    if (!v || !r.online(source)) return;
    if (f.kind === "probe-loss" || f.kind === "probe-alive") {
      const round =
        this.round ?? (f.kind === "probe-alive" ? this.recent : undefined);
      if (!round || round.view !== v || f.nonce !== round.probe.nonce) {
        // A live target replies to the witness that relayed the request. Only
        // that target's authenticated edge may return an answer to a voter.
        if (
          f.kind === "probe-alive" &&
          typeof f.voter === "string" &&
          f.target === source &&
          this.seen.get(f.voter)?.nonce === f.nonce &&
          r.online(f.voter)
        )
          await r.send(f.voter, f).catch(() => {});
        return;
      }
      if (!round.via.includes(source)) return;
      if (f.kind === "probe-loss") {
        const loss = await verifyRollingLoss(v, round.probe, f.answer);
        if (this.round === round && loss.from === source)
          round.losses.set(source, loss);
      } else {
        await verifyRollingAlive(v, round.probe, f.answer);
        if (this.recent === round) this.recent = undefined;
        if (this.round === round) {
          this.round = undefined;
          round.alive.resolve();
        }
      }
      return;
    }
    if (f.kind !== "probe-check" && f.kind !== "probe-forward") return;
    const raw = f.probe as RollingProbe | undefined;
    if (
      !raw ||
      raw.head !== v.head ||
      typeof raw.from !== "string" ||
      typeof raw.target !== "string" ||
      raw.from === raw.target
    )
      return;
    if (
      (f.kind === "probe-check" && source !== raw.from) ||
      (f.kind === "probe-forward" && raw.target !== r.signer.identity)
    )
      return;
    const previous = this.seen.get(raw.from);
    const now = Date.now();
    if (previous) {
      if (
        previous.nonce !== raw.nonce &&
        now - previous.at < ROLLING_PROBE_GRACE_MS
      )
        return;
      if (previous.nonce === raw.nonce) {
        const prior = previous.paths.get(source);
        if (
          (prior !== undefined && now - prior < 500) ||
          (prior === undefined && previous.paths.size >= 3)
        )
          return;
      }
    }
    const probe = await verifyRollingProbe(v, raw);
    if (r.current() !== v) return;
    const record =
      previous &&
      previous.nonce === probe.nonce &&
      now - previous.at <= ROLLING_PROBE_TTL_MS
        ? previous
        : { nonce: probe.nonce, at: now, paths: new Map<string, number>() };
    record.paths.set(source, now);
    this.seen.set(probe.from, record);
    if (probe.target === r.signer.identity) {
      const answer = await signRollingAlive(v, r.signer, probe);
      if (r.current() === v)
        await r
          .send(source, {
            kind: "probe-alive",
            nonce: probe.nonce,
            voter: probe.from,
            target: probe.target,
            answer,
          })
          .catch(() => {});
    } else if (r.online(probe.target)) {
      await r
        .send(probe.target, { kind: "probe-forward", probe })
        .catch(() => {});
    } else if (r.observedLoss(probe.target)) {
      const answer = await signRollingLoss(
        v,
        r.signer,
        probe,
        r.lossTime(probe.target)!,
      );
      if (r.current() === v && r.observedLoss(probe.target))
        await r
          .send(source, { kind: "probe-loss", nonce: probe.nonce, answer })
          .catch(() => {});
    }
  }
}
