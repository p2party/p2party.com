import { loadSessionWasmBinary } from "../protocol/wasm";
import { roomCryptoEnabled } from "./inviteProblems";
import { certificatePin, PRIVATE_SESSION_POLICY } from "./volunteerTransport";
import {
  deadline,
  deferred,
  fingerprint,
  hex,
  type VolunteerDescription,
} from "./volunteerChannels";
import { VOLUNTEER_MAX_TEXT_BYTES } from "./volunteerLimits";
import {
  checkDirect,
  offerDirect,
  type DirectConsent,
} from "./dynamicGroupPaths";
import {
  RollingTextWindow,
  signRollingText,
  verifyRollingText,
  signRollingReceipt,
  inspectRollingReceipt,
  verifyRollingReceipt,
  type RollingText,
  type RollingReceipt,
} from "./rollingGroupDelivery";
import { DynamicGroupLink, type DynamicFrame } from "./dynamicGroupLink";
import {
  applyRollingCertificate,
  authorizeRollingJoin,
  certifyRollingChange,
  createRollingGenesis,
  createRollingSigner,
  createRollingVoter,
  proveRollingJoin,
  signRollingLeave,
  verifyRollingLeave,
  type RollingLeave,
  observeRollingView,
  rollingHandoff,
  rollingDeparture,
  rollingMajority,
  rollingMember,
  rollingProposalId,
  validRollingRoomId,
  verifyRollingChain,
  verifyRollingProposal,
  verifyRollingVote,
  ROLLING_MAX_MEMBERS,
  ROLLING_MAX_EPOCH,
  type RollingChain,
  type RollingCertificate,
  type RollingGrant,
  type RollingMember,
  type RollingProposal,
  type RollingView,
  type RollingVote,
} from "./rollingGroupMembership";

export type DynamicGroupContact = RollingMember;
export type DynamicGroupInvite = {
  version: 2;
  groupId: string;
  id: string;
  expiresAt: number;
  anchor: string;
  head: string;
  coordinator: RollingMember;
  description: VolunteerDescription;
};
export type DynamicGroupAnswer = {
  version: 2;
  groupId: string;
  id: string;
  member: RollingMember;
  description: VolunteerDescription;
};
export type DynamicGroupState = {
  phase:
    "waiting" | "joining" | "ready" | "electing" | "unavailable" | "closed";
  members: RollingMember[];
  coordinator: string | null;
  epoch: number;
  connected: string[];
  reachable: string[];
  relayed: string[];
  canSend: boolean;
  canInvite: boolean;
};
export type DynamicGroupOptions = {
  groupId: string;
  founder?: boolean;
  allowDirect: boolean;
  name?: string;
  useStun?: boolean;
  onState?: (state: DynamicGroupState) => void;
  onMessage?: (m: { from: string; text: string }) => void;
  onError?: (text: string) => void;
};
export type DynamicGroup = {
  contact: RollingMember;
  createInvite(): Promise<DynamicGroupInvite>;
  answerInvite(
    invite: DynamicGroupInvite,
    trustedCoordinator: RollingMember,
  ): Promise<DynamicGroupAnswer>;
  acceptAnswer(
    reply: DynamicGroupAnswer,
    trustedGuest: RollingMember,
  ): Promise<void>;
  cancelInvite(): void;
  retryLinks(): void;
  send(text: string): Promise<void>;
  leave(): Promise<void>;
  close(): void;
};
export const newDynamicGroupId = () =>
  hex(crypto.getRandomValues(new Uint8Array(16)));
const key = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const same = (a: RollingMember, b: RollingMember) =>
  a.identity === b.identity &&
  a.fingerprint === b.fingerprint &&
  (a.name ?? "") === (b.name ?? "");
const encoder = new TextEncoder();
type Sponsor = {
  id: string;
  expiresAt: number;
  edge: DynamicGroupLink;
  head: string;
  done: ReturnType<typeof deferred<boolean>>;
  voted: boolean;
  accepting: boolean;
};
type Poll = {
  proposal: RollingProposal;
  id: string;
  votes: Map<string, RollingVote>;
};
type Attempt = {
  id: string;
  via: string;
  head: string;
  timer: ReturnType<typeof setTimeout>;
};

export async function createDynamicGroup(
  options: DynamicGroupOptions,
): Promise<DynamicGroup> {
  const { groupId } = options;
  if (!validRollingRoomId(groupId) || typeof options.allowDirect !== "boolean")
    throw new Error(
      "Choose whether to allow extra connections to admitted members.",
    );
  if (!roomCryptoEnabled(PRIVATE_SESSION_POLICY))
    throw new Error("This room's cryptographic suite was retired.");
  const algorithm: EcKeyGenParams = { name: "ECDSA", namedCurve: "P-256" };
  const [sdk, wasmBinary, certificate] = await Promise.all([
    import("p2party/session"),
    loadSessionWasmBinary(),
    RTCPeerConnection.generateCertificate(algorithm),
  ]);
  const [pin, identity] = await Promise.all([
    certificatePin(certificate),
    sdk.generateSessionIdentity({ wasmBinary }),
  ]);
  const contact = rollingMember({
    identity: hex(identity.ed25519PublicKey),
    fingerprint: pin,
    ...(options.name ? { name: options.name } : {}),
  });
  const self = contact.identity,
    signer = await createRollingSigner(identity),
    voter = createRollingVoter(signer);
  let chain: RollingChain | undefined = options.founder
    ? await createRollingGenesis(groupId, contact, signer)
    : undefined;
  let view: RollingView | undefined = chain
    ? await verifyRollingChain(chain)
    : undefined;
  if (view) observeRollingView(signer, view);
  let sponsor: Sponsor | undefined,
    guestInvite: DynamicGroupInvite | undefined,
    poll: Poll | undefined;
  let admissionTimer: ReturnType<typeof setTimeout> | undefined,
    electionTimer: ReturnType<typeof setTimeout> | undefined;
  const verifiedLinks = new WeakSet<DynamicGroupLink>(),
    lost = new Map<string, number>();
  const removalGrace = 2500;
  let removalTimer: ReturnType<typeof setTimeout> | undefined,
    removalTries = 0;
  const signedLeaves = new Map<string, RollingLeave>();
  const withdrawn = new WeakSet<DynamicGroupLink>(),
    historySent = new Map<string, string>(),
    historyAsked = new Map<string, string>();
  const leaveWaiters = new Map<string, ReturnType<typeof deferred<void>>>();
  let leaving: Promise<void> | undefined,
    leaveToken = "";
  let closed = false,
    joinFailed = false,
    sending = false,
    sequence = 0n,
    electionTries = 0,
    unavailableElection = false;
  const edges = new Map<string, DynamicGroupLink>(),
    attempts = new Map<string, Attempt>(),
    retryCounts = new Map<string, number>();
  const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const received = new Map<string, RollingTextWindow>(),
    consents = new Map<string, DirectConsent>();
  const viaCoordinator = new Set<string>();
  let directoryTimer: ReturnType<typeof setTimeout> | undefined;
  let tipTimer: ReturnType<typeof setTimeout> | undefined;
  const pending = new Map<
    string,
    { text: RollingText; done: ReturnType<typeof deferred<boolean>> }
  >();
  let serialized: Promise<void> = Promise.resolve(),
    previousStatus = "";
  const error = (message: string) => options.onError?.(message);
  function live() {
    if (closed) throw new Error("The group is closed.");
  }
  function member(id: string) {
    return view?.members.find((m) => m.identity === id);
  }
  function localMember() {
    return !!member(self);
  }
  function online(id: string) {
    return id === self || edges.get(id)?.ready === true;
  }
  function snapshot(): DynamicGroupState {
    const members = [...(view?.members ?? [])],
      connected = members
        .map((m) => m.identity)
        .filter((id) => id !== self && online(id));
    const hubReady = !!view && view.host !== self && online(view.host);
    const reachable = members
      .map((m) => m.identity)
      .filter(
        (id) =>
          id !== self && (online(id) || (hubReady && viaCoordinator.has(id))),
      );
    const relayed = reachable.filter((id) => !online(id));
    let phase: DynamicGroupState["phase"];
    if (closed) phase = "closed";
    else if (!localMember())
      phase = joinFailed ? "unavailable" : guestInvite ? "joining" : "waiting";
    else if (view && !online(view.host))
      phase =
        unavailableElection ||
        connected.length + 1 < rollingMajority(members.length)
          ? "unavailable"
          : "electing";
    else
      phase = reachable.length + 1 === members.length ? "ready" : "unavailable";
    return {
      phase,
      members,
      connected,
      reachable,
      relayed,
      canSend: !leaveToken && phase === "ready" && reachable.length > 0,
      coordinator: view?.host ?? null,
      epoch: view?.epoch ?? 0,
      canInvite:
        !leaveToken &&
        phase === "ready" &&
        view?.host === self &&
        !sponsor &&
        !poll &&
        members.length < ROLLING_MAX_MEMBERS &&
        view.epoch < ROLLING_MAX_EPOCH,
    };
  }
  function changed() {
    const state = snapshot(),
      encoded = JSON.stringify(state);
    if (encoded !== previousStatus) {
      previousStatus = encoded;
      options.onState?.(state);
    }
  }
  function clearAttempt(id: string) {
    const a = attempts.get(id);
    if (a) clearTimeout(a.timer);
    attempts.delete(id);
  }
  function finishInvite(ok: boolean) {
    if (!sponsor) return;
    clearTimeout(admissionTimer);
    sponsor.done.resolve(ok);
    sponsor = undefined;
    changed();
  }
  function prune(edge: DynamicGroupLink, why: string) {
    const id =
      edge.peer?.identity ??
      [...edges].find(([, existing]) => existing === edge)?.[0];
    if (id && edges.get(id) === edge) {
      if (
        verifiedLinks.has(edge) &&
        member(id) &&
        id !== view?.host &&
        !lost.has(id)
      )
        lost.set(id, Date.now() - (withdrawn.has(edge) ? removalGrace : 0));
      edges.delete(id);
      clearAttempt(id);
      historySent.delete(id);
      historyAsked.delete(id);
      leaveWaiters.get(id)?.resolve();
      if (!view || view.host === self || id === view.host || !online(view.host))
        pending.get(id)?.done.resolve(false);
    }
    if (sponsor?.edge === edge && !sponsor.voted) finishInvite(false);
    if (closed) return;
    if (
      guestInvite &&
      id === guestInvite.coordinator.identity &&
      !localMember()
    ) {
      joinFailed = true;
      clearTimeout(admissionTimer);
      error(why);
    }
    changed();
    scheduleDirectory();
    scheduleElection();
    scheduleRemoval();
    if (
      id &&
      view &&
      member(id) &&
      id !== view.host &&
      localMember() &&
      !withdrawn.has(edge)
    )
      scheduleRepair(id);
  }
  function make(offerer: boolean, anchor: string) {
    return new DynamicGroupLink(
      {
        sdk,
        identity,
        own: contact,
        wasmBinary,
        certificate,
        groupId,
        anchor,
        useStun: options.useStun === true,
      },
      offerer,
      {
        ready: async (edge) => {
          const remote = edge.peer!;
          verifiedLinks.add(edge);
          lost.delete(remote.identity);
          clearAttempt(remote.identity);
          retryCounts.delete(remote.identity);
          if (sponsor?.edge === edge && view && chain) {
            const grant = await authorizeRollingJoin(view, remote, signer);
            await edge.send({ kind: "welcome", chain, grant });
          } else if (view && localMember() && member(remote.identity)) {
            await edge.send({
              kind: "tip",
              epoch: view.epoch,
              head: view.head,
            });
          }
          if (view && remote.identity === view.host && localMember())
            void announceOptions();
          changed();
          scheduleDirectory();
          scheduleElection();
          scheduleRemoval();
        },
        frame: (edge, data) => {
          // Independent links may gather candidates concurrently. Membership
          // changes remain serialized and signal() rechecks the certified head.
          if (data.kind === "signal") {
            void receive(edge, data).catch(() =>
              edge.close("Invalid certified introduction."),
            );
            return Promise.resolve();
          }
          if (data.kind === "group-text" || data.kind === "group-receipt")
            return receive(edge, data);
          const task = serialized.then(() => receive(edge, data));
          serialized = task.catch(() => {});
          return task;
        },
        down: prune,
      },
    );
  }
  async function route(id: string, frame: DynamicFrame) {
    const edge = edges.get(id);
    if (!edge?.ready) throw new Error("The requested member is offline.");
    return edge.send(frame);
  }
  function permitted(a: string, b: string) {
    return consents.has(a) && consents.has(b);
  }
  function scheduleDirectory() {
    if (closed || !view || view.host !== self || directoryTimer !== undefined)
      return;
    directoryTimer = setTimeout(() => {
      directoryTimer = undefined;
      if (closed || !view || view.host !== self) return;
      const directory = {
        kind: "paths",
        head: view.head,
        online: view.members
          .filter((m) => online(m.identity))
          .map((m) => m.identity),
        consents: [...consents.values()],
      };
      void Promise.allSettled(
        [...edges]
          .filter(([id, e]) => member(id) && e.ready)
          .map(([, e]) => e.send(directory)),
      );
      reconcile();
    }, 25);
  }
  async function announceOptions() {
    if (closed || !view || !localMember()) return;
    const v = view;
    try {
      const grant = options.allowDirect
        ? (consents.get(self) ?? (await offerDirect(v, signer)))
        : undefined;
      if (closed || view !== v) return;
      if (grant) consents.set(self, grant);
      if (v.host === self) scheduleDirectory();
      else if (online(v.host))
        await route(v.host, {
          kind: "path-request",
          head: v.head,
          ...(grant ? { grant } : {}),
        });
    } catch {
      if (!closed) changed();
    }
  }
  async function paths(from: string, f: DynamicFrame) {
    const v = view;
    if (!v || !localMember() || f.head !== v.head) return;
    if (f.kind === "path-request" && v.host === self) {
      if (f.grant) {
        const grant = await checkDirect(v, f.grant);
        if (grant.from !== from || v !== view) return;
        consents.set(from, grant);
      }
      scheduleDirectory();
      return;
    }
    if (
      f.kind !== "paths" ||
      from !== v.host ||
      !Array.isArray(f.online) ||
      f.online.length > ROLLING_MAX_MEMBERS ||
      !Array.isArray(f.consents) ||
      f.consents.length > ROLLING_MAX_MEMBERS
    )
      return;
    const ready = f.online.filter(
      (id: unknown) => typeof id === "string" && !!member(id),
    );
    const checked = await Promise.all(
      f.consents.map((c) => {
        const existing = consents.get(c?.from);
        return existing && existing.signature === c?.signature
          ? existing
          : checkDirect(v, c);
      }),
    );
    if (closed || v !== view) return;
    viaCoordinator.clear();
    for (const id of ready) viaCoordinator.add(id);
    for (const grant of checked) consents.set(grant.from, grant);
    changed();
    reconcile();
  }
  function scheduleRepair(id: string) {
    if (
      closed ||
      !options.allowDirect ||
      !permitted(self, id) ||
      edges.has(id) ||
      retryTimers.has(id) ||
      self >= id ||
      (retryCounts.get(id) ?? 0) >= 3
    )
      return;
    const n = retryCounts.get(id) ?? 0;
    retryTimers.set(
      id,
      setTimeout(
        () => {
          retryTimers.delete(id);
          void repair(id);
        },
        300 * 2 ** n,
      ),
    );
  }
  function bridge(id: string) {
    if (
      view?.host &&
      view.host !== self &&
      view.host !== id &&
      edges.get(view.host)?.ready
    )
      return view.host;
    return view?.members.find(
      (m) =>
        m.identity !== id &&
        m.identity !== self &&
        edges.get(m.identity)?.ready,
    )?.identity;
  }
  function bindAttempt(
    id: string,
    via: string,
    token: string,
    edge: DynamicGroupLink,
  ) {
    edges.set(id, edge);
    attempts.set(id, {
      id: token,
      via,
      head: view!.head,
      timer: setTimeout(() => {
        if (edges.get(id) === edge)
          edge.close("Direct member connection timed out.");
      }, 26_000),
    });
  }
  async function repair(id: string) {
    if (
      closed ||
      !view ||
      !options.allowDirect ||
      !permitted(self, id) ||
      !localMember() ||
      !member(id) ||
      self >= id ||
      edges.has(id)
    )
      return;
    const via = bridge(id);
    if (!via) return;
    retryCounts.set(id, (retryCounts.get(id) ?? 0) + 1);
    const edge = make(true, view.anchor),
      token = newDynamicGroupId(),
      head = view.head;
    bindAttempt(id, via, token, edge);
    try {
      const description = await edge.description("offer");
      live();
      if (view.head !== head || !member(id)) throw new Error("Changed roster");
      await route(via, {
        kind: "signal",
        from: self,
        to: id,
        via,
        token,
        head,
        description,
      });
    } catch {
      edge.close("Could not establish a direct member connection.");
    }
  }
  function reconcile() {
    if (!view || !localMember() || closed) return;
    for (const m of view.members)
      if (m.identity !== self && !edges.has(m.identity))
        scheduleRepair(m.identity);
  }
  async function signal(source: string, f: DynamicFrame) {
    if (
      !view ||
      f.head !== view.head ||
      !localMember() ||
      !key(f.from) ||
      !key(f.to) ||
      !key(f.via) ||
      !validRollingRoomId(f.token) ||
      !member(f.from) ||
      !member(f.to) ||
      !member(f.via) ||
      new Set([f.from, f.to, f.via]).size !== 3 ||
      !permitted(f.from, f.to)
    )
      return;
    const description = f.description as VolunteerDescription;
    if (
      !description ||
      (description.type !== "offer" && description.type !== "answer") ||
      fingerprint(description, description.type) !== member(f.from)!.fingerprint
    )
      throw new Error("Invalid certified member description.");
    if (f.via === self) {
      if (source !== f.from || !edges.get(f.to)?.ready) return;
      await route(f.to, f).catch(() => {});
      return;
    }
    if (!options.allowDirect || f.to !== self || source !== f.via) return;
    const id = f.from,
      contactPin = member(id)!;
    if (description.type === "offer") {
      if (id >= self || edges.has(id)) return;
      const edge = make(false, view.anchor);
      bindAttempt(id, source, f.token, edge);
      try {
        await edge.accept(contactPin, description, "offer");
        const answer = await edge.description("answer");
        if (view.head !== f.head || !member(id))
          throw new Error("Changed roster");
        await route(source, { ...f, from: self, to: id, description: answer });
        edge.start();
      } catch {
        edge.close("Could not answer a certified member.");
      }
    } else {
      const a = attempts.get(id),
        edge = edges.get(id);
      if (
        !a ||
        !edge ||
        a.id !== f.token ||
        a.via !== source ||
        a.head !== f.head ||
        edge.peer
      )
        return;
      try {
        await edge.accept(contactPin, description, "answer");
        edge.start();
      } catch {
        edge.close("Could not apply a certified member answer.");
      }
    }
  }
  function install(
    verified: RollingView,
    history: RollingChain,
    admission?: string,
  ) {
    const previous = view!;
    observeRollingView(signer, verified);
    chain = history;
    view = verified;
    consents.clear();
    viaCoordinator.clear();
    signedLeaves.clear();
    for (const waiting of pending.values()) waiting.done.resolve(false);
    poll = undefined;
    removalTries = 0;
    clearTimeout(removalTimer);
    removalTimer = undefined;
    electionTries = 0;
    unavailableElection = false;
    clearTimeout(electionTimer);
    electionTimer = undefined;
    if (
      sponsor &&
      sponsor.head !== verified.head &&
      !(admission && admission === sponsor.edge.peer?.identity)
    ) {
      const stale = sponsor,
        authorized = !!stale.edge.peer && !!member(stale.edge.peer.identity);
      finishInvite(authorized);
      if (!authorized)
        stale.edge.close(
          "The roster changed before this invitation was accepted.",
        );
    }
    for (const before of previous.members)
      if (!member(before.identity)) {
        lost.delete(before.identity);
        edges
          .get(before.identity)
          ?.close("The roster retired this membership.");
      }
    if (localMember() && guestInvite) {
      guestInvite = undefined;
      clearTimeout(admissionTimer);
    }
    if (previous.members.some((m) => m.identity === self) && !localMember()) {
      joinFailed = true;
      error("This tab's membership was retired.");
      for (const e of edges.values()) e.close();
    }
    retryCounts.clear();
    changed();
    void announceOptions();
    reconcile();
    scheduleRemoval();
    // Every member advertises a newly installed certificate. A recipient that
    // missed the coordinator's commit can recover through any surviving edge.
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => {
      if (closed || view !== verified) return;
      for (const [id, edge] of edges)
        if (edge.ready && member(id)) {
          void edge
            .send({ kind: "tip", epoch: verified.epoch, head: verified.head })
            .catch(() => {});
        }
    }, 200);
  }
  async function apply(cert: RollingCertificate) {
    if (!view || !chain || cert.proposal.parent !== view.head) return false;
    const previous = view,
      verified = await applyRollingCertificate(view, cert);
    if (closed || view !== previous) return false;
    install(
      verified,
      { genesis: chain.genesis, certificates: [...chain.certificates, cert] },
      cert.proposal.type === "add"
        ? cert.proposal.grant.member.identity
        : undefined,
    );
    return true;
  }
  async function requestHistory(edge: DynamicGroupLink) {
    const id = edge.peer!.identity;
    if (!view || historyAsked.get(id) === view.head) return;
    const head = view.head;
    historyAsked.set(id, head);
    await edge.send({ kind: "history-request", head }).catch(() => {
      if (historyAsked.get(id) === head) historyAsked.delete(id);
    });
  }
  async function finishPoll() {
    const p = poll,
      old = view;
    if (!p || !old || p.votes.size < rollingMajority(old.members.length))
      return;
    let cert: RollingCertificate;
    try {
      cert = await certifyRollingChange(old, p.proposal, [...p.votes.values()]);
    } catch {
      return;
    }
    if (p !== poll || closed) return;
    const candidate =
      p.proposal.type === "add" ? p.proposal.grant.member.identity : undefined;
    if (!(await apply(cert))) return;
    // Send to the candidate before existing peers may introduce their links.
    if (candidate && edges.get(candidate)?.ready)
      await route(candidate, { kind: "commit", cert }).catch(() => {});
    await Promise.allSettled(
      [...edges]
        .filter(([id, e]) => e.ready && id !== candidate && !!member(id))
        .map(([, e]) => e.send({ kind: "commit", cert })),
    );
    if (candidate && candidate === sponsor?.edge.peer?.identity)
      finishInvite(true);
    changed();
  }
  async function begin(proposal: RollingProposal) {
    if (!view || closed) return;
    const p = await verifyRollingProposal(view, proposal),
      id = await rollingProposalId(p);
    if (poll && poll.id !== id) return;
    poll ??= { id, proposal: p, votes: new Map() };
    const proof = localLoss(p);
    if (!proof) return;
    const own = await voter.vote(view, p, proof);
    poll.votes.set(self, own);
    if (p.type === "add" && sponsor) sponsor.voted = true;
    await Promise.allSettled(
      [...edges]
        .filter(([id, e]) => e.ready && !!member(id) && !poll?.votes.has(id))
        .map(([, e]) => e.send({ kind: "propose", proposal: p })),
    );
    await finishPoll();
    changed();
  }
  function localLoss(p: RollingProposal) {
    if (!view) return;
    const explicit =
      p.type === "handoff"
        ? signedLeaves.get(view.host)
        : p.type === "remove"
          ? signedLeaves.get(p.departed)
          : undefined;
    if (explicit) return { signedLeave: explicit };
    if (p.type === "handoff")
      return !online(view.host) ? { hostDisconnected: true } : undefined;
    if (p.type === "remove")
      return observedLoss(p.departed)
        ? { disconnectedMember: p.departed }
        : undefined;
    return {};
  }
  function observedLoss(id: string) {
    const at = lost.get(id);
    return at !== undefined && !online(id) && Date.now() - at >= removalGrace;
  }
  function scheduleRemoval() {
    if (
      leaveToken ||
      closed ||
      !view ||
      view.host !== self ||
      removalTimer !== undefined ||
      removalTries >= 8 ||
      view.epoch >= ROLLING_MAX_EPOCH
    )
      return;
    const candidates = [...lost.keys()]
      .filter((id) => member(id) && id !== view!.host && !online(id))
      .sort();
    if (!candidates.length) return;
    const id =
      poll?.proposal.type === "remove" ? poll.proposal.departed : candidates[0];
    if (!candidates.includes(id) || (poll && poll.proposal.type !== "remove"))
      return;
    const wait = Math.max(
      removalGrace - (Date.now() - lost.get(id)!),
      removalTries ? 900 : 50,
    );
    removalTimer = setTimeout(() => {
      removalTimer = undefined;
      if (
        !view ||
        view.host !== self ||
        !observedLoss(id) ||
        !member(id) ||
        view.members.filter((m) => online(m.identity)).length <
          rollingMajority(view.members.length)
      ) {
        changed();
        return;
      }
      const head = view.head;
      const work = serialized.then(async () => {
        if (view?.head === head && observedLoss(id))
          await begin(rollingDeparture(view, id));
      });
      serialized = work.catch(() => {});
      void work
        .finally(() => {
          if (view?.head === head && observedLoss(id)) {
            removalTries++;
            scheduleRemoval();
          }
        })
        .catch(() => {});
    }, wait);
  }
  function maybeElect() {
    if (leaveToken || closed || !view || !localMember() || online(view.host))
      return;
    if (
      view.members.length < 2 ||
      view.members.filter((m) => online(m.identity)).length <
        rollingMajority(view.members.length)
    ) {
      changed();
      return;
    }
    const proposal = rollingHandoff(view);
    if (proposal.type !== "handoff" || proposal.successor !== self) {
      changed();
      return;
    }
    const task = serialized.then(async () => {
      if (!view || online(view.host) || proposal.parent !== view.head) return;
      await begin(proposal);
    });
    serialized = task.catch(() => {
      unavailableElection = true;
      changed();
    });
    void task
      .finally(() => {
        if (closed || !view || online(view.host)) return;
        if (++electionTries < 8) scheduleElection(900);
        else {
          unavailableElection = true;
          changed();
        }
      })
      .catch(() => {});
  }
  function scheduleElection(delay = 200) {
    if (
      closed ||
      !view ||
      !localMember() ||
      online(view.host) ||
      electionTimer !== undefined
    )
      return;
    electionTimer = setTimeout(() => {
      electionTimer = undefined;
      maybeElect();
    }, delay);
  }
  async function receive(edge: DynamicGroupLink, f: DynamicFrame) {
    if (closed || !edge.peer || edges.get(edge.peer.identity) !== edge) return;
    const from = edge.peer.identity;
    if (
      f.kind === "welcome" &&
      guestInvite &&
      !localMember() &&
      from === guestInvite.coordinator.identity &&
      !view
    ) {
      const verified = await verifyRollingChain(
        f.chain,
        guestInvite.anchor,
        guestInvite.head,
      );
      if (
        verified.roomId !== groupId ||
        verified.host !== from ||
        !same(
          verified.members.find((m) => m.identity === from)!,
          edge.peer,
        )
      )
        throw new Error("Wrong coordinator for invitation.");
      observeRollingView(signer, verified);
      const proof = await proveRollingJoin(
        verified,
        f.grant as RollingGrant,
        signer,
      );
      if (proof.type !== "add" || !same(proof.grant.member, contact))
        throw new Error("The grant is for another contact.");
      view = verified;
      chain = f.chain as RollingChain;
      await edge.send({ kind: "proof", proposal: proof });
      changed();
      return;
    }
    if (
      f.kind === "proof" &&
      view &&
      sponsor?.edge === edge &&
      self === view.host
    ) {
      const p = await verifyRollingProposal(view, f.proposal);
      if (p.type !== "add" || !same(p.grant.member, edge.peer))
        throw new Error("Invalid candidate proof.");
      await begin(p);
      return;
    }
    if (!view || !member(from)) return;
    if (f.kind === "leave-seen") {
      if (leaveToken && f.token === leaveToken)
        leaveWaiters.get(from)?.resolve();
      return;
    }
    if (
      f.kind === "leave" &&
      validRollingRoomId(f.token) &&
      f.head === view.head
    ) {
      const v = view,
        notice = await verifyRollingLeave(v, f.notice);
      if (
        v !== view ||
        notice.from === self ||
        (from !== notice.from && from !== v.host)
      )
        return;
      const fresh = !signedLeaves.has(notice.from);
      signedLeaves.set(notice.from, notice);
      if (fresh && self === v.host && from === notice.from) {
        await Promise.allSettled(
          [...edges]
            .filter(([id, e]) => id !== from && member(id) && e.ready)
            .map(([, e]) => e.send(f)),
        );
      }
      if (from === notice.from)
        await edge.send({ kind: "leave-seen", token: f.token });
      const departing = edges.get(notice.from);
      if (departing) {
        withdrawn.add(departing);
        setTimeout(() => departing.close("This member left the room."), 60);
      } else {
        viaCoordinator.delete(notice.from);
        lost.set(notice.from, Date.now() - removalGrace);
        changed();
        scheduleElection();
        scheduleRemoval();
      }
      return;
    }
    if (leaveToken) return;
    if (f.kind === "tip") {
      if (
        Number.isSafeInteger(f.epoch) &&
        (f.epoch as number) > view.epoch &&
        key(f.head)
      )
        await requestHistory(edge);
      return;
    }
    if (f.kind === "history-request") {
      if (
        chain &&
        key(f.head) &&
        f.head !== view.head &&
        historySent.get(from) !== view.head
      ) {
        const head = view.head;
        historySent.set(from, head);
        await edge.send({ kind: "history", chain }).catch(() => {
          if (historySent.get(from) === head) historySent.delete(from);
        });
      }
      return;
    }
    if (f.kind === "history") {
      const previous = view,
        latest = await verifyRollingChain(f.chain, view.anchor);
      if (closed || view !== previous || latest.epoch <= view.epoch) return;
      const history = f.chain as RollingChain;
      if (history.certificates[view.epoch]?.proposal.parent !== view.head)
        throw new Error("Conflicting certified history.");
      // Install all missed changes together so a transient historical roster
      // cannot trigger ICE toward a member already retired in the latest view.
      install(latest, history);
      return;
    }
    if (f.kind === "commit") {
      const c = f.cert as RollingCertificate;
      if (c.proposal.parent === view.head) await apply(c);
      else if (c.proposal.epoch > view.epoch) await requestHistory(edge);
      return;
    }
    if (!localMember()) return;
    if (f.kind === "propose") {
      if ((f.proposal as RollingProposal)?.parent !== view.head) return;
      const p = await verifyRollingProposal(view, f.proposal);
      if (p.type === "handoff" ? from !== p.successor : from !== view.host)
        return;
      const evidence = localLoss(p);
      if (!evidence) return;
      let vote: RollingVote;
      try {
        vote = await voter.vote(view, p, evidence);
      } catch {
        return;
      }
      await edge.send({ kind: "vote", vote }).catch(() => {});
      return;
    }
    if (f.kind === "vote" && poll && poll.proposal.parent === view.head) {
      if ((f.vote as RollingVote)?.proposal !== poll.id) return;
      const v = await verifyRollingVote(view, poll.proposal, f.vote);
      if (v.voter !== from) return;
      poll.votes.set(from, v);
      await finishPoll();
      return;
    }
    if (f.kind === "signal") {
      await signal(from, f);
      return;
    }
    if (f.kind === "paths" || f.kind === "path-request") {
      await paths(from, f);
      return;
    }
    if (f.kind === "group-text") {
      await onText(from, f);
      return;
    }
    if (f.kind === "group-receipt") {
      await onReceipt(from, f);
      return;
    }
  }
  function pathTo(id: string) {
    if (online(id)) return id;
    return view && online(view.host) && viaCoordinator.has(id)
      ? view.host
      : undefined;
  }
  async function onText(source: string, f: DynamicFrame) {
    const v = view;
    if (!v || f.head !== v.head || !localMember()) return;
    const signed = await verifyRollingText(v, f.payload, self);
    if (closed || v !== view || (source !== signed.from && source !== v.host))
      return;
    const w = received.get(signed.from) ?? new RollingTextWindow();
    received.set(signed.from, w);
    const disposition = w.accept(signed);
    if (disposition === "stale") return;
    if (disposition === "new")
      options.onMessage?.({ from: signed.from, text: signed.text });
    if (
      self === v.host &&
      source === signed.from &&
      Array.isArray(f.targets) &&
      f.targets.length <= ROLLING_MAX_MEMBERS
    ) {
      const targets = [...new Set(f.targets)].filter(
        (id) =>
          typeof id === "string" &&
          id !== source &&
          id !== self &&
          !!member(id) &&
          online(id),
      );
      await Promise.allSettled(
        targets.map((to) =>
          route(to, { kind: "group-text", head: v.head, payload: signed }),
        ),
      );
    }
    if (closed || view !== v) return;
    let receipt: RollingReceipt;
    try {
      receipt = await signRollingReceipt(v, signer, signed);
    } catch (e) {
      if (closed || view !== v) return;
      throw e;
    }
    const to = pathTo(signed.from);
    if (!closed && view === v && to)
      await route(to, {
        kind: "group-receipt",
        head: v.head,
        payload: receipt,
      }).catch(() => {});
  }
  async function onReceipt(source: string, f: DynamicFrame) {
    const v = view;
    if (!v || f.head !== v.head || !localMember()) return;
    const raw = f.payload as RollingReceipt;
    if (!raw || !key(raw.from) || !key(raw.to)) return;
    if (raw.to === self) {
      const wait = pending.get(raw.from);
      if (
        !wait ||
        raw.id !== wait.text.id ||
        (source !== raw.from && source !== v.host)
      )
        return;
      await verifyRollingReceipt(v, raw, wait.text, raw.from);
      if (view === v) {
        pending.delete(raw.from);
        wait.done.resolve(true);
      }
      return;
    }
    if (v.host !== self || source !== raw.from || !online(raw.to)) return;
    const receipt = await inspectRollingReceipt(v, raw);
    if (view === v)
      await route(receipt.to, {
        kind: "group-receipt",
        head: v.head,
        payload: receipt,
      }).catch(() => {});
  }
  async function dispatchText(
    v: RollingView,
    text: RollingText,
    targets: string[],
    throughHost = false,
  ) {
    const relayed = targets.filter(
      (id) => id !== v.host && v.host !== self && (throughHost || !online(id)),
    );
    const direct = targets.filter((id) => !relayed.includes(id));
    if (relayed.length && !direct.includes(v.host)) direct.push(v.host);
    await Promise.allSettled(
      direct.map((id) =>
        route(id, {
          kind: "group-text",
          head: v.head,
          payload: text,
          ...(id === v.host && relayed.length ? { targets: relayed } : {}),
        }),
      ),
    );
  }
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(admissionTimer);
    clearTimeout(electionTimer);
    clearTimeout(removalTimer);
    clearTimeout(directoryTimer);
    clearTimeout(tipTimer);
    for (const a of attempts.values()) clearTimeout(a.timer);
    for (const t of retryTimers.values()) clearTimeout(t);
    for (const waiter of leaveWaiters.values()) waiter.resolve();
    leaveWaiters.clear();
    for (const wait of pending.values()) wait.done.resolve(false);
    sponsor?.done.resolve(false);
    sponsor?.edge.close();
    for (const edge of edges.values()) edge.close();
    edges.clear();
    identity.ed25519SecretKey.fill(0);
    identity.x25519SecretKey.fill(0);
    changed();
  }
  changed();
  void announceOptions();
  return {
    contact,
    async createInvite() {
      live();
      if (!view || !snapshot().canInvite)
        throw new Error(
          "Only the available certified coordinator can invite another member.",
        );
      const id = newDynamicGroupId(),
        expiresAt = deadline(),
        edge = make(true, view.anchor),
        head = view.head;
      const active: Sponsor = {
        id,
        expiresAt,
        edge,
        head,
        done: deferred<boolean>(),
        voted: false,
        accepting: false,
      };
      sponsor = active;
      admissionTimer = setTimeout(() => {
        if (active === sponsor && !active.voted) {
          finishInvite(false);
          edge.close("The invitation expired.");
        }
      }, expiresAt - Date.now());
      changed();
      try {
        const description = await edge.description("offer");
        if (sponsor !== active || view.head !== head)
          throw new Error("The invitation changed.");
        return {
          version: 2,
          groupId,
          id,
          expiresAt,
          anchor: view.anchor,
          head,
          coordinator: contact,
          description,
        };
      } catch (e) {
        if (sponsor === active) finishInvite(false);
        edge.close();
        throw e;
      }
    },
    async answerInvite(invite, trusted) {
      live();
      if (view || guestInvite)
        throw new Error("This browser already started a group.");
      const issuer = rollingMember(trusted);
      if (
        invite.version !== 2 ||
        invite.groupId !== groupId ||
        !validRollingRoomId(invite.id) ||
        !key(invite.anchor) ||
        !key(invite.head) ||
        !same(rollingMember(invite.coordinator), issuer) ||
        issuer.identity === self ||
        fingerprint(invite.description, "offer") !== issuer.fingerprint
      )
        throw new Error(
          "The private invitation does not match the coordinator's contact.",
        );
      const expiresAt = deadline(invite.expiresAt),
        edge = make(false, invite.anchor);
      guestInvite = { ...invite };
      edges.set(issuer.identity, edge);
      changed();
      admissionTimer = setTimeout(() => {
        if (!localMember()) {
          edge.close("The invitation expired.");
          error("This invitation expired.");
        }
      }, expiresAt - Date.now());
      try {
        await edge.accept(issuer, invite.description, "offer");
        const description = await edge.description("answer");
        edge.start();
        return {
          version: 2,
          groupId,
          id: invite.id,
          member: contact,
          description,
        };
      } catch (e) {
        clearTimeout(admissionTimer);
        guestInvite = undefined;
        edge.close();
        changed();
        throw e;
      }
    },
    async acceptAnswer(reply, trusted) {
      live();
      const active = sponsor,
        m = rollingMember(trusted);
      if (
        !active ||
        active.accepting ||
        !view ||
        reply.version !== 2 ||
        reply.groupId !== groupId ||
        reply.id !== active.id ||
        Date.now() >= active.expiresAt ||
        active.head !== view.head ||
        !same(rollingMember(reply.member), m) ||
        member(m.identity) ||
        view.members.some((p) => p.fingerprint === m.fingerprint) ||
        fingerprint(reply.description, "answer") !== m.fingerprint
      )
        throw new Error(
          "This reply does not match the outstanding invitation and trusted contact.",
        );
      active.accepting = true;
      edges.set(m.identity, active.edge);
      try {
        await active.edge.accept(m, reply.description, "answer");
        active.edge.start();
        const timer = setTimeout(() => {
          if (active === sponsor) {
            active.done.resolve(false);
            if (!active.voted) {
              finishInvite(false);
              active.edge.close("Admission timed out.");
            }
          }
        }, 45_000);
        try {
          if (!(await active.done.promise))
            throw new Error("The new membership was not confirmed.");
        } finally {
          clearTimeout(timer);
        }
      } catch (e) {
        if (sponsor === active && !active.voted) {
          finishInvite(false);
          active.edge.close();
        }
        throw e;
      }
    },
    cancelInvite() {
      if (!sponsor) return;
      if (sponsor.voted)
        throw new Error("An admission vote is already signed.");
      const edge = sponsor.edge;
      finishInvite(false);
      edge.close();
    },
    retryLinks() {
      live();
      retryCounts.clear();
      electionTries = 0;
      removalTries = 0;
      unavailableElection = false;
      reconcile();
      scheduleElection();
      scheduleRemoval();
      changed();
    },
    async send(text) {
      live();
      const state = snapshot();
      if (leaveToken || sending || !state.canSend || !view)
        throw new Error(
          "Wait for the other certified members to become reachable.",
        );
      if (
        !text ||
        text.length > VOLUNTEER_MAX_TEXT_BYTES ||
        encoder.encode(text).length > VOLUNTEER_MAX_TEXT_BYTES
      )
        throw new Error("Choose a shorter nonempty text.");
      sending = true;
      const v = view;
      try {
        const signed = await signRollingText(
          v,
          signer,
          String(++sequence),
          text,
        );
        live();
        if (view !== v) throw new Error("The roster changed before delivery.");
        const receivers = state.reachable.map((id) => {
          const done = deferred<boolean>();
          pending.set(id, { text: signed, done });
          return done.promise;
        });
        const retry = setTimeout(() => {
          if (view !== v || closed) return;
          const ids = state.reachable.filter(
            (id) => pending.get(id)?.text === signed,
          );
          if (ids.length) void dispatchText(v, signed, ids, true);
        }, 2500);
        const timer = setTimeout(() => {
          for (const wait of pending.values()) wait.done.resolve(false);
        }, 10_000);
        try {
          await dispatchText(v, signed, state.reachable);
          if ((await Promise.all(receivers)).some((ok) => !ok))
            throw new Error("Not every group member confirmed delivery.");
        } finally {
          clearTimeout(timer);
          clearTimeout(retry);
          pending.clear();
        }
      } finally {
        sending = false;
      }
    },
    leave() {
      if (closed) return Promise.resolve();
      if (leaving) return leaving;
      leaveToken = newDynamicGroupId();
      changed();
      const membership = view,
        members = [...edges].filter(([id, e]) => e.ready && !!member(id));
      const notices = (async () => {
        if (!membership || !localMember() || !members.length) return;
        const notice = await signRollingLeave(membership, signer);
        await Promise.all(
          members.map(async ([id, e]) => {
            const done = deferred<void>();
            leaveWaiters.set(id, done);
            try {
              await e.send({
                kind: "leave",
                head: membership.head,
                notice,
                token: leaveToken,
              });
              await done.promise;
            } catch {
              /* The tab may already have gone. */
            }
          }),
        );
      })().catch(() => {});
      let timer: ReturnType<typeof setTimeout>;
      leaving = Promise.race([
        notices,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, 1500);
        }),
      ])
        .then(() => {})
        .finally(() => {
          clearTimeout(timer);
          close();
        });
      return leaving;
    },
    close,
  };
}
