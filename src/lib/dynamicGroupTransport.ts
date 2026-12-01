import type { RoomFileProgress } from "p2party/session";
import { GroupElection } from "./dynamicGroupElection";
import { GroupLossChecks } from "./dynamicGroupFailure";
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
import { HistorySuffix, historyPage } from "./dynamicGroupHistory";
import { GROUP_VOTES_PER_PAGE } from "./dynamicGroupWire";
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
  ROLLING_PROBE_GRACE_MS,
  ROLLING_TEXT_BYTES,
  ROLLING_VERSION,
  verifyRollingGenesis,
  signRollingStandby,
  verifyRollingStandby,
  type RollingDelegation,
  type RollingChain,
  type RollingGenesis,
  type RollingCertificate,
  type RollingGrant,
  type RollingMember,
  type RollingProposal,
  type RollingView,
  type RollingVote,
} from "./rollingGroupMembership";

export type DynamicGroupContact = RollingMember;
export type DynamicGroupInvite = {
  version: typeof ROLLING_VERSION;
  groupId: string;
  id: string;
  expiresAt: number;
  anchor: string;
  head: string;
  coordinator: RollingMember;
  description: VolunteerDescription;
};
export type DynamicGroupAnswer = {
  version: typeof ROLLING_VERSION;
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
  standby: string | null;
  standbyReady: boolean;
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
  allowDirect?: boolean;
  name?: string;
  useStun?: boolean | "auto";
  onState?: (state: DynamicGroupState) => void;
  onMessage?: (m: { from: string; text: string }) => void;
  onFile?: (from: string, progress: RoomFileProgress | null) => void;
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
  sendFile(
    file: File,
    signal: AbortSignal,
    confirmed: (bytes: number) => void,
  ): Promise<void>;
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
  const allowDirect = options.allowDirect ?? true;
  if (!validRollingRoomId(groupId) || typeof allowDirect !== "boolean")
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
  const removalGrace = ROLLING_PROBE_GRACE_MS;
  let removalTimer: ReturnType<typeof setTimeout> | undefined,
    removalTries = 0;
  const signedLeaves = new Map<string, RollingLeave>();
  const redundant = new WeakSet<DynamicGroupLink>();
  let trimTimer: ReturnType<typeof setTimeout> | undefined;
  let leaving: Promise<void> | undefined,
    leaveToken = "";
  let closed = false,
    joinFailed = false,
    sending = false,
    sendingFile = false,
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
  const filePeers = new Set<string>();
  const cancelledFiles = new Map<string, string>();
  let directoryTimer: ReturnType<typeof setTimeout> | undefined;
  let tipTimer: ReturnType<typeof setTimeout> | undefined;
  type ReceiptWait = ReturnType<typeof deferred<boolean>>;
  const pending = new Map<
    string,
    { text: RollingText; members: Map<string, ReceiptWait> }
  >();
  type Codec = Awaited<ReturnType<typeof sdk.createRoomFileCodec>>;
  let codec: Promise<Codec> | undefined;
  const files = () =>
    (codec ??= sdk.createRoomFileCodec({ wasmBinary }).catch((cause) => {
      codec = undefined;
      throw cause;
    }));
  let epoch = new AbortController();
  const readers = new Map<
    string,
    {
      id: string;
      write: ReturnType<Codec["receiver"]>;
      timer?: ReturnType<typeof setTimeout>;
    }
  >();
  function forgetFile(from: string) {
    clearTimeout(readers.get(from)?.timer);
    if (readers.delete(from)) options.onFile?.(from, null);
  }
  function stopDeliveries() {
    epoch.abort(
      new Error(
        "Group membership changed or the group closed. Send again to the current members.",
      ),
    );
    epoch = new AbortController();
    cancelledFiles.clear();
    for (const from of readers.keys()) forgetFile(from);
    for (const { members } of pending.values())
      for (const wait of members.values()) wait.resolve(false);
  }
  let serialized: Promise<void> = Promise.resolve(),
    previousStatus = "";
  const error = (message: string) => options.onError?.(message);
  function live() {
    if (closed) throw new Error("The group is closed.");
  }
  let indexView: RollingView | undefined;
  let memberIndex = new Map<string, RollingMember>();
  function member(id: string) {
    if (indexView !== view) {
      memberIndex = new Map(view?.members.map((m) => [m.identity, m]));
      indexView = view;
    }
    return memberIndex.get(id);
  }
  function localMember() {
    return !!member(self);
  }
  function online(id: string) {
    return id === self || edges.get(id)?.ready === true;
  }
  let backups: string[] = [];
  const protectedBackups = new Set<string>();
  let lastBackupReport = "";
  const roomQuorumReady = () =>
    !!view &&
    view.members.filter((m) => m.identity !== view!.host && online(m.identity))
      .length >= rollingMajority(view.members.length);
  let delegation: RollingDelegation | undefined,
    standbyAcknowledged = false,
    issuingDelegation = "";
  const outgoingRetirement = new Set<string>();
  const leaveConfirmed = deferred<void>();
  function backupOrder() {
    return (
      view?.members
        .filter((m) => m.identity !== view!.host && consents.has(m.identity))
        .map((m) => m.identity)
        .slice(0, 2) ?? []
    );
  }
  function preparedBackup() {
    return backups.find(
      (id) =>
        online(id) &&
        (id === self ? roomQuorumReady() : protectedBackups.has(id)),
    );
  }
  const lossChecks = new GroupLossChecks({
    signer,
    current: () => view,
    online,
    observedLoss,
    lossTime: (id) => lost.get(id),
    // On a partial mesh the actual bridge can be an ordinary member. Ask
    // the already authenticated neighbors as well as the preferred hubs.
    witnesses: () =>
      [...(view ? [view.host] : []), ...backups, ...edges.keys()].filter(
        (id) => !!member(id) && online(id),
      ),
    send: route,
  });
  const checkingVotes = new Set<string>(),
    checkedVotes = new Map<string, RollingVote>();
  const election = new GroupElection({
    signer,
    current: () => view,
    online,
    neighbors: () =>
      [...edges].filter(([id, e]) => e.ready && !!member(id)).map(([id]) => id),
    send: route,
    changed: () => scheduleElection(40),
  });
  function availableSuccessor() {
    return [
      ...new Set([
        ...(preparedBackup() ? [preparedBackup()!] : []),
        ...backups,
        ...(view?.members.map((m) => m.identity) ?? []),
      ]),
    ].find((id) => id !== view?.host && online(id));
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
      standby:
        members.length === 2
          ? (members.find((m) => m.identity !== view?.host)?.identity ?? null)
          : (preparedBackup() ?? backups[0] ?? null),
      standbyReady:
        !!view &&
        !closed &&
        (members.length === 2
          ? self === view.host
            ? standbyAcknowledged && connected.length === 1
            : !!delegation
          : !!preparedBackup()),
      epoch: view?.epoch ?? 0,
      canInvite:
        !leaveToken &&
        phase === "ready" &&
        view?.host === self &&
        !sponsor &&
        !poll,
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
        !redundant.has(edge) &&
        member(id) &&
        id !== view?.host &&
        !lost.has(id)
      )
        lost.set(id, Date.now());
      edges.delete(id);
      clearAttempt(id);
      clearSync(edge);
      if (!view || view.host === self || id === view.host || !online(view.host))
        for (const record of pending.values())
          record.members.get(id)?.resolve(false);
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
    void announceOptions();
    scheduleDirectory();
    scheduleElection();
    scheduleRemoval();
    if (
      id &&
      view &&
      member(id) &&
      id !== view.host &&
      localMember() &&
      !redundant.has(edge)
    )
      scheduleRepair(id);
  }
  function make(
    offerer: boolean,
    anchor: string,
    ice: boolean | "auto" = options.useStun ?? false,
  ) {
    return new DynamicGroupLink(
      {
        sdk,
        identity,
        own: contact,
        wasmBinary,
        certificate,
        groupId,
        anchor,
        useStun: ice,
      },
      offerer,
      {
        rosterSize: () => view?.members.length ?? 1,
        ready: async (edge) => {
          const remote = edge.peer!;
          verifiedLinks.add(edge);
          electionTries = 0;
          removalTries = 0;
          unavailableElection = false;
          lost.delete(remote.identity);
          clearAttempt(remote.identity);
          retryCounts.delete(remote.identity);
          if (sponsor?.edge === edge && view && chain) {
            const grant = await authorizeRollingJoin(view, remote, signer);
            await edge.send({
              kind: "welcome",
              genesis: chain.genesis,
              epoch: view.epoch,
              head: view.head,
              grant,
            });
          } else if (view && localMember() && member(remote.identity)) {
            await edge.send({
              kind: "tip",
              epoch: view.epoch,
              head: view.head,
            });
          }
          if (view && localMember()) void announceOptions();
          void prepareStandby();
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
          if (
            data.kind === "election-report" ||
            data.kind === "election-prepare"
          ) {
            if (
              edge.peer &&
              edges.get(edge.peer.identity) === edge &&
              member(edge.peer.identity) &&
              localMember() &&
              !closed
            )
              return election.receive(edge.peer.identity, data).catch(() => {});
            return Promise.resolve();
          }
          if (data.kind.startsWith("probe-")) {
            if (
              edge.peer &&
              member(edge.peer.identity) &&
              localMember() &&
              !closed
            )
              return lossChecks
                .receive(edge.peer.identity, data)
                .catch(() => {});
            return Promise.resolve();
          }
          if (
            data.kind === "group-text" ||
            data.kind === "group-file" ||
            data.kind === "group-receipt"
          )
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
    return (
      consents.has(a) &&
      consents.has(b) &&
      (a === view?.host ||
        b === view?.host ||
        backups.includes(a) ||
        backups.includes(b))
    );
  }
  function scheduleDirectory() {
    if (closed || !view || view.host !== self || directoryTimer !== undefined)
      return;
    directoryTimer = setTimeout(() => {
      directoryTimer = undefined;
      if (closed || !view || view.host !== self) return;
      backups = backupOrder();
      changed();
      const directory = {
        kind: "paths",
        head: view.head,
        online: view.members
          .filter((m) => online(m.identity))
          .map((m) => m.identity),
        filePeers: [...edges]
          .filter(([id, edge]) => member(id) && edge.supportsRoomFiles)
          .map(([id]) => id),
        consents: [...consents.values()],
        protected: [...protectedBackups],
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
      const grant = allowDirect
        ? (consents.get(self) ?? (await offerDirect(v, signer)))
        : undefined;
      if (closed || view !== v) return;
      if (grant) consents.set(self, grant);
      if (v.host === self) scheduleDirectory();
      else if (online(v.host)) {
        const prepared = roomQuorumReady(),
          report = v.head + ":" + prepared + ":" + !!grant;
        if (lastBackupReport === report) return;
        lastBackupReport = report;
        await route(v.host, {
          kind: "path-request",
          head: v.head,
          prepared,
          ...(grant ? { grant } : {}),
        });
      }
    } catch {
      lastBackupReport = "";
      if (!closed) changed();
    }
  }
  async function paths(from: string, f: DynamicFrame) {
    const v = view;
    if (!v || !localMember() || f.head !== v.head) return;
    if (f.kind === "path-request" && v.host === self) {
      if (f.prepared === true) protectedBackups.add(from);
      else protectedBackups.delete(from);
      if (v.members.length === 2 && !standbyAcknowledged) {
        issuingDelegation = "";
        void prepareStandby();
      }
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
      f.online.length > v.members.length ||
      !Array.isArray(f.consents) ||
      f.consents.length > v.members.length
    )
      return;
    const ready = f.online.filter(
      (id: unknown) => typeof id === "string" && !!member(id),
    );
    const checked: DirectConsent[] = [];
    for (let i = 0; i < f.consents.length; i += 16) {
      if (closed || view !== v) return;
      const verified = await Promise.all(
        f.consents.slice(i, i + 16).map((c) => {
          const existing = consents.get(c?.from);
          return existing && existing.signature === c?.signature
            ? existing
            : checkDirect(v, c);
        }),
      );
      checked.push(...verified);
    }
    if (closed || v !== view) return;
    viaCoordinator.clear();
    for (const id of ready) viaCoordinator.add(id);
    filePeers.clear();
    if (Array.isArray(f.filePeers) && f.filePeers.length <= v.members.length)
      for (const id of f.filePeers)
        if (viaCoordinator.has(id)) filePeers.add(id);
    for (const grant of checked) consents.set(grant.from, grant);
    protectedBackups.clear();
    if (Array.isArray(f.protected) && f.protected.length <= v.members.length)
      for (const id of f.protected)
        if (typeof id === "string" && member(id)) protectedBackups.add(id);
    backups = backupOrder();
    changed();
    reconcile();
  }
  function scheduleRepair(id: string) {
    if (
      closed ||
      !allowDirect ||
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
    fast = false,
  ) {
    edges.set(id, edge);
    attempts.set(id, {
      id: token,
      via,
      head: view!.head,
      timer: setTimeout(
        () => {
          if (edges.get(id) === edge)
            edge.close("Direct member connection timed out.");
        },
        fast ? 3500 : 26_000,
      ),
    });
  }
  async function repair(id: string) {
    if (
      closed ||
      !view ||
      !allowDirect ||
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
    const attempt = retryCounts.get(id)!;
    const help =
      options.useStun === true || (options.useStun === "auto" && attempt > 1);
    const edge = make(true, view.anchor, help),
      token = newDynamicGroupId(),
      head = view.head;
    bindAttempt(id, via, token, edge, attempt === 1);
    try {
      const description = await edge.description("offer");
      live();
      if (view.head !== head || !member(id)) throw new Error("Changed roster");
      await route(via, {
        kind: "signal",
        retry: attempt > 1,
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
    // Initial consent announcements can arrive in a different order. Close
    // obsolete extra links once the newly ranked backups had time to prepare.
    clearTimeout(trimTimer);
    const v = view;
    trimTimer = setTimeout(() => {
      if (closed || view !== v || !backups.length || !online(v.host)) return;
      for (const [id, e] of edges)
        if (
          e.ready &&
          member(id) &&
          id !== v.host &&
          self !== v.host &&
          consents.has(self) &&
          consents.has(id) &&
          !permitted(self, id)
        ) {
          redundant.add(e);
          e.close("A prepared room path replaced this connection.");
        }
    }, 2500);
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
    if (!allowDirect || f.to !== self || source !== f.via) return;
    const id = f.from,
      contactPin = member(id)!;
    if (description.type === "offer") {
      if (id >= self || edges.has(id)) return;
      const edge = make(
        false,
        view.anchor,
        options.useStun === true ||
          (options.useStun === "auto" && f.retry === true),
      );
      bindAttempt(id, source, f.token, edge, f.retry !== true);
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
    appended: readonly RollingCertificate[],
    admission?: string,
  ) {
    const previous = view!;
    observeRollingView(signer, verified);
    // The verified predecessor is still current. Extend its private journal
    // once instead of copying every old certificate on each new admission.
    for (const certificate of appended) chain!.certificates.push(certificate);
    view = verified;
    filePeers.clear();
    consents.clear();
    viaCoordinator.clear();
    signedLeaves.clear();
    lossChecks.reset();
    election.reset();
    checkingVotes.clear();
    checkedVotes.clear();
    protectedBackups.clear();
    lastBackupReport = "";
    delegation = undefined;
    standbyAcknowledged = false;
    issuingDelegation = "";
    stopDeliveries();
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
        if (!outgoingRetirement.has(before.identity))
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
      if (leaveToken) leaveConfirmed.resolve();
      else error("This tab's membership was retired.");
      for (const e of edges.values()) e.close();
    }
    retryCounts.clear();
    changed();
    void announceOptions();
    void prepareStandby();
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
      [cert],
      cert.proposal.type === "add"
        ? cert.proposal.grant.member.identity
        : undefined,
    );
    return true;
  }
  type Sync = {
    suffix: HistorySuffix;
    base?: RollingView;
    genesis: RollingGenesis;
    grant?: RollingGrant;
    timeout?: ReturnType<typeof setTimeout>;
  };
  const syncing = new Map<DynamicGroupLink, Sync>();
  function clearSync(edge: DynamicGroupLink) {
    const s = syncing.get(edge);
    if (s) clearTimeout(s.timeout);
    syncing.delete(edge);
  }
  async function endPage(edge: DynamicGroupLink, s: Sync) {
    if (closed || syncing.get(edge) !== s) return;
    const suffix = s.suffix;
    if (!suffix.complete) {
      clearTimeout(s.timeout);
      s.timeout = setTimeout(() => {
        if (syncing.get(edge) !== s) return;
        clearSync(edge);
        if (s.grant) {
          edge.close(
            "The coordinator stopped supplying the pinned room history.",
          );
          return;
        }
        for (const [id, e] of edges)
          if (e !== edge && e.ready && member(id))
            void e.send({ kind: "tip-request" }).catch(() => {});
      }, 15_000);
      await edge.send(suffix.request());
      return;
    }
    clearSync(edge);
    if (s.grant) {
      const invite = guestInvite,
        verified = suffix.view;
      if (
        view ||
        !invite ||
        invite.head !== verified.head ||
        verified.host !== edge.peer?.identity ||
        verified.roomId !== groupId ||
        !same(
          verified.members.find((m) => m.identity === verified.host)!,
          edge.peer,
        )
      )
        throw Error("Wrong coordinator for the private invitation.");
      observeRollingView(signer, verified);
      const proof = await proveRollingJoin(verified, s.grant, signer);
      if (proof.type !== "add" || !same(proof.grant.member, contact))
        throw Error("The admission grant is for another contact.");
      view = verified;
      chain = { genesis: s.genesis, certificates: suffix.certificates };
      await edge.send({ kind: "proof", proposal: proof });
      changed();
    } else if (view === s.base && chain) {
      install(suffix.view, suffix.certificates);
    }
  }
  async function requestHistory(
    edge: DynamicGroupLink,
    head: string,
    epoch: number,
  ) {
    if (
      !view ||
      !chain ||
      syncing.has(edge) ||
      syncing.size >= 2 ||
      epoch <= view.epoch
    )
      return;
    const s: Sync = {
      base: view,
      genesis: chain.genesis,
      suffix: new HistorySuffix(view, head, epoch),
    };
    syncing.set(edge, s);
    await endPage(edge, s).catch(() => clearSync(edge));
  }
  async function prepareStandby() {
    const v = view;
    if (
      closed ||
      !v ||
      v.host !== self ||
      v.members.length !== 2 ||
      issuingDelegation === v.head
    )
      return;
    const backup = v.members.find((m) => m.identity !== self)!;
    if (!online(backup.identity)) return;
    issuingDelegation = v.head;
    try {
      const grant = await signRollingStandby(v, signer);
      if (view !== v || closed) return;
      await route(backup.identity, { kind: "standby", head: v.head, grant });
    } catch {
      if (view === v) issuingDelegation = "";
    }
  }
  async function finishPoll() {
    const p = poll,
      old = view;
    if (!p || !old) return;
    const reserve =
      p.proposal.type === "handoff" &&
      old.members.length === 2 &&
      p.votes.size === 1
        ? delegation
        : undefined;
    if (!reserve && p.votes.size < rollingMajority(old.members.length)) return;
    let cert: RollingCertificate;
    try {
      cert = await certifyRollingChange(
        old,
        p.proposal,
        [...p.votes.values()],
        reserve,
      );
    } catch {
      return;
    }
    if (p !== poll || closed) return;
    const candidate =
      p.proposal.type === "add" ? p.proposal.grant.member.identity : undefined;
    const retiring =
      p.proposal.type === "handoff"
        ? old.host
        : p.proposal.type === "remove"
          ? p.proposal.departed
          : undefined;
    const retireEdge = retiring ? edges.get(retiring) : undefined;
    if (retiring && retireEdge?.ready) outgoingRetirement.add(retiring);
    if (!(await apply(cert))) return;
    const commit: DynamicFrame =
      cert.votes.length <= GROUP_VOTES_PER_PAGE
        ? { kind: "commit", cert }
        : { kind: "tip", epoch: view!.epoch, head: view!.head };
    if (retiring && retireEdge?.ready) {
      void retireEdge.send(commit).catch(() => {});
      setTimeout(() => {
        outgoingRetirement.delete(retiring);
        retireEdge.close();
      }, 15_000);
    }
    // Send to the candidate before existing peers may introduce their links.
    if (candidate && edges.get(candidate)?.ready)
      await route(candidate, commit).catch(() => {});
    await Promise.allSettled(
      [...edges]
        .filter(([id, e]) => e.ready && id !== candidate && !!member(id))
        .map(([, e]) => e.send(commit)),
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
    const retiring =
      p.type === "handoff"
        ? view.host
        : p.type === "remove"
          ? p.departed
          : undefined;
    const notice = retiring ? signedLeaves.get(retiring) : undefined;
    if (notice && (await rollingProposalId(notice.proposal)) === id)
      poll.votes.set(notice.from, notice.vote);
    const own = await voter.vote(view, p, proof);
    poll.votes.set(self, own);
    if (p.type === "add" && sponsor) sponsor.voted = true;
    await Promise.allSettled(
      [...edges]
        .filter(([id, e]) => e.ready && !!member(id) && !poll?.votes.has(id))
        .map(([, e]) =>
          e.send({
            kind: "propose",
            proposal: p,
            ...(notice ? { notice } : {}),
          }),
        ),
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
      removalTries >= 8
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
    const v = view;
    if (
      leaveToken ||
      closed ||
      !v ||
      !localMember() ||
      online(v.host) ||
      v.members.length < 2
    )
      return;
    const evaluate = async () => {
      if (v.members.length === 2) {
        if (!delegation) return;
      } else {
        await election.refresh();
        if (!election.prepared(v)) return;
      }
      if (view !== v || online(v.host)) return;
      const task = serialized.then(async () => {
        if (
          view !== v ||
          online(v.host) ||
          (v.members.length > 2 && !election.prepared(v))
        )
          return;
        await begin(rollingHandoff(v, self));
      });
      serialized = task.catch(() => {
        unavailableElection = true;
        changed();
      });
      try {
        await task;
      } finally {
        if (!closed && view === v && !online(v.host)) {
          if (++electionTries < 8) scheduleElection(900);
          else {
            unavailableElection = true;
            changed();
          }
        }
      }
    };
    void evaluate().catch(() => {});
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
      f.kind === "history-request" &&
      chain &&
      (member(from) || sponsor?.edge === edge || outgoingRetirement.has(from))
    ) {
      const page = historyPage(chain, f);
      if (page) await edge.send(page);
      return;
    }
    if (f.kind === "history-page") {
      const s = syncing.get(edge);
      if (!s || s.suffix.target !== f.goal) return;
      if (s.base && s.base !== view) {
        clearSync(edge);
        return;
      }
      await s.suffix.accept(f);
      await endPage(edge, s);
      return;
    }
    if (
      f.kind === "welcome" &&
      guestInvite &&
      !view &&
      !syncing.has(edge) &&
      from === guestInvite.coordinator.identity
    ) {
      if (f.head !== guestInvite.head || typeof f.epoch !== "number")
        throw Error("The private invitation head changed.");
      const base = await verifyRollingGenesis(f.genesis, guestInvite.anchor);
      const s: Sync = {
        genesis: f.genesis as RollingGenesis,
        grant: f.grant as RollingGrant,
        suffix: new HistorySuffix(base, guestInvite.head, f.epoch),
      };
      syncing.set(edge, s);
      await endPage(edge, s);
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

      const p = notice.proposal;
      if (
        (p.type === "handoff" && p.successor === self) ||
        (p.type === "remove" && v.host === self)
      )
        await begin(p);
      return;
    }
    if (leaveToken && !["commit", "tip", "tip-request"].includes(f.kind))
      return;
    if (f.kind === "tip-request") {
      await edge.send({ kind: "tip", epoch: view.epoch, head: view.head });
      return;
    }
    if (f.kind === "tip") {
      if (
        typeof f.epoch === "number" &&
        Number.isSafeInteger(f.epoch) &&
        f.epoch > view.epoch &&
        key(f.head)
      )
        await requestHistory(edge, f.head, f.epoch);
      return;
    }
    if (
      f.kind === "standby" &&
      f.head === view.head &&
      from === view.host &&
      localMember() &&
      view.members.length === 2
    ) {
      delegation = await verifyRollingStandby(view, f.grant);
      await edge.send({ kind: "standby-ready", head: view.head });
      changed();
      return;
    }
    if (
      f.kind === "standby-ready" &&
      view.host === self &&
      view.members.length === 2 &&
      f.head === view.head
    ) {
      standbyAcknowledged = true;
      changed();
      return;
    }
    if (f.kind === "commit") {
      const c = f.cert as RollingCertificate;
      if (c.proposal.parent === view.head) await apply(c);
      else if (c.proposal.epoch > view.epoch)
        await edge.send({ kind: "tip-request" });
      return;
    }
    if (!localMember()) return;
    if (f.kind === "propose") {
      if ((f.proposal as RollingProposal)?.parent !== view.head) return;
      const p = await verifyRollingProposal(view, f.proposal);
      if (p.type === "handoff" ? from !== p.successor : from !== view.host)
        return;
      if (f.notice) {
        const notice = await verifyRollingLeave(view, f.notice);
        if (
          (await rollingProposalId(notice.proposal)) !==
          (await rollingProposalId(p))
        )
          return;
        signedLeaves.set(notice.from, notice);
      } else if (
        p.type === "handoff" &&
        p.successor !== election.selected(view)
      )
        return;
      const evidence = localLoss(p);
      if (!evidence) {
        if (p.type === "remove" && view.members.length >= 4) {
          const current = view,
            cacheKey = p.parent + p.departed,
            cached = checkedVotes.get(cacheKey);
          if (cached) {
            await edge.send({ kind: "vote", vote: cached }).catch(() => {});
            return;
          }
          if (checkingVotes.has(cacheKey)) return;
          checkingVotes.add(cacheKey);
          // Keep the signaling reader available for the voter's own positive
          // reply and independent witness observations while the probe runs.
          void lossChecks
            .evidence(current, p.departed)
            .then(async (checked) => {
              if (
                !checked ||
                closed ||
                view !== current ||
                online(p.departed) ||
                !edge.ready
              )
                return;
              const vote = await voter.vote(current, p, checked);
              if (view === current) {
                checkedVotes.set(cacheKey, vote);
                await edge.send({ kind: "vote", vote });
              }
            })
            .catch(() => {})
            .finally(() => checkingVotes.delete(cacheKey));
        }
        return;
      }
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
    if (f.kind === "group-text" || f.kind === "group-file") {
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
    const bytes = f.bytes;
    if (bytes && bytes.length > sdk.MAX_ROOM_FILE_WRITE)
      throw Error("Oversized room file write.");
    const signed = await verifyRollingText(v, f.payload, self, bytes);
    if (closed || v !== view || (source !== signed.from && source !== v.host))
      return;
    const w = received.get(signed.from) ?? new RollingTextWindow();
    received.set(signed.from, w);
    const signal = epoch.signal;
    let applied: boolean;
    try {
      applied = await w.deliver(signed, async () => {
        signal.throwIfAborted();
        if (!bytes) {
          options.onMessage?.({ from: signed.from, text: signed.text });
          return;
        }
        // An authenticated empty write stops an unfinished file. Remember its
        // ID so a delayed retry via another edge cannot reopen it.
        if (!bytes.length) {
          cancelledFiles.set(signed.from, signed.text);
          if (readers.get(signed.from)?.id === signed.text)
            forgetFile(signed.from);
          return;
        }
        if (cancelledFiles.get(signed.from) === signed.text)
          throw Error("Cancelled file.");
        const fileCodec = await files();
        signal.throwIfAborted();
        let reader = readers.get(signed.from);
        if (reader?.id !== signed.text) {
          forgetFile(signed.from);
          reader = { id: signed.text, write: fileCodec.receiver() };
          readers.set(signed.from, reader);
        }
        clearTimeout(reader.timer);
        const progress = await reader.write(bytes, signal);
        signal.throwIfAborted();
        if (readers.get(signed.from) !== reader)
          throw Error("File transfer superseded.");
        if (progress.file) readers.delete(signed.from);
        else reader.timer = setTimeout(() => forgetFile(signed.from), 120_000);
        options.onFile?.(signed.from, progress);
      });
    } catch {
      if (bytes && view === v && readers.get(signed.from)?.id === signed.text)
        forgetFile(signed.from);
      return;
    }
    if (!applied || closed || view !== v) return;
    if (
      self === v.host &&
      source === signed.from &&
      Array.isArray(f.targets) &&
      f.targets.length <= v.members.length
    ) {
      const targets = [...new Set(f.targets)].filter(
        (id) =>
          typeof id === "string" &&
          id !== source &&
          id !== self &&
          !!member(id) &&
          online(id),
      );
      // The per-edge writer bounds its own queue. Keep reading incoming
      // traffic, including acknowledgments for simultaneously crossed sends.
      void Promise.allSettled(
        targets.map((to) =>
          route(to, { kind: f.kind, head: v.head, payload: signed, bytes }),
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
      void route(to, {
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
      const record = pending.get(raw.id);
      const wait = record?.members.get(raw.from);
      if (!wait || !record || (source !== raw.from && source !== v.host))
        return;
      await verifyRollingReceipt(v, raw, record.text, raw.from);
      if (view === v) {
        record.members.delete(raw.from);
        wait.resolve(true);
      }
      return;
    }
    if (v.host !== self || source !== raw.from || !online(raw.to)) return;
    const receipt = await inspectRollingReceipt(v, raw);
    if (view === v)
      void route(receipt.to, {
        kind: "group-receipt",
        head: v.head,
        payload: receipt,
      }).catch(() => {});
  }
  async function dispatchBroadcast(
    v: RollingView,
    text: RollingText,
    targets: string[],
    bytes?: Uint8Array<ArrayBuffer>,
    throughHost = false,
  ) {
    const direct: string[] = [],
      relayed: string[] = [];
    for (const id of targets) {
      if (id !== v.host && v.host !== self && (throughHost || !online(id)))
        relayed.push(id);
      else direct.push(id);
    }
    if (relayed.length && !direct.includes(v.host)) direct.push(v.host);
    await Promise.allSettled(
      direct.map((id) =>
        route(id, {
          kind: bytes ? "group-file" : "group-text",
          bytes,
          head: v.head,
          payload: text,
          ...(id === v.host && relayed.length ? { targets: relayed } : {}),
        }),
      ),
    );
  }
  function recipients() {
    live();
    const state = snapshot();
    if (!view || !state.canSend)
      throw Error("Wait for the other group members to become reachable.");
    return { view, targets: state.reachable };
  }
  async function broadcast(
    room: ReturnType<typeof recipients>,
    text: string,
    signal: AbortSignal,
    bytes?: Uint8Array<ArrayBuffer>,
  ) {
    signal.throwIfAborted();
    const signed = await signRollingText(
      room.view,
      signer,
      String(++sequence),
      text,
      bytes,
    );
    signal.throwIfAborted();
    const members = new Map(
      room.targets.map((id) => [id, deferred<boolean>()]),
    );
    const all = Promise.all([...members.values()].map((wait) => wait.promise));
    const stop = () => {
      for (const wait of members.values()) wait.resolve(false);
    };
    pending.set(signed.id, { text: signed, members });
    signal.addEventListener("abort", stop, { once: true });
    let retry: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(stop, bytes?.length ? 90_000 : 10_000);
    try {
      void dispatchBroadcast(room.view, signed, room.targets, bytes).then(
        () => {
          if (!pending.has(signed.id) || !members.size || signal.aborted)
            return;
          retry = setTimeout(() => {
            if (members.size && !signal.aborted)
              void dispatchBroadcast(
                room.view,
                signed,
                [...members.keys()],
                bytes,
                true,
              );
          }, 2500);
        },
      );
      const confirmed = await all;
      signal.throwIfAborted();
      if (confirmed.some((ok) => !ok))
        throw Error("Delivery was not confirmed by every member.");
    } finally {
      clearTimeout(timer);
      clearTimeout(retry);
      pending.delete(signed.id);
      signal.removeEventListener("abort", stop);
    }
  }
  function close() {
    if (closed) return;
    closed = true;
    lossChecks.reset();
    election.reset();
    clearTimeout(admissionTimer);
    clearTimeout(electionTimer);
    clearTimeout(removalTimer);
    clearTimeout(directoryTimer);
    clearTimeout(tipTimer);
    for (const a of attempts.values()) clearTimeout(a.timer);
    for (const t of retryTimers.values()) clearTimeout(t);
    clearTimeout(trimTimer);
    for (const edge of syncing.keys()) clearSync(edge);
    stopDeliveries();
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
          version: ROLLING_VERSION,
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
        invite.version !== ROLLING_VERSION ||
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
          version: ROLLING_VERSION,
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
        reply.version !== ROLLING_VERSION ||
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
      const room = recipients();
      if (
        sending ||
        !text ||
        text.length > ROLLING_TEXT_BYTES ||
        encoder.encode(text).length > ROLLING_TEXT_BYTES
      )
        throw Error(
          "Choose a shorter nonempty text and wait for the previous message.",
        );
      sending = true;
      try {
        await broadcast(room, text, epoch.signal);
      } finally {
        sending = false;
      }
    },
    async sendFile(file, signal, confirmed) {
      const room = recipients();
      if (sendingFile)
        throw Error("Wait for the current attachment to finish.");
      if (
        room.targets.some(
          (id) =>
            !(
              (edges.get(id)?.supportsRoomFiles && online(id)) ||
              (edges.get(room.view.host)?.supportsRoomFiles &&
                filePeers.has(id))
            ),
        )
      )
        throw Error(
          "An older browser in this group needs to reopen the updated site before receiving files.",
        );
      const transfer = AbortSignal.any([epoch.signal, signal]);
      let started = false;
      const id = newDynamicGroupId();
      sendingFile = true;
      try {
        const fileCodec = await files();
        for await (const { bytes, sentSize } of fileCodec.encode(
          file,
          transfer,
        )) {
          started = true;
          await broadcast(room, id, transfer, bytes);
          confirmed(sentSize);
        }
        transfer.throwIfAborted();
      } catch (cause) {
        if (started && !closed && room.view === view)
          void broadcast(room, id, epoch.signal, new Uint8Array()).catch(
            () => {},
          );
        throw cause;
      } finally {
        sendingFile = false;
      }
    },
    leave() {
      if (closed) return Promise.resolve();
      if (leaving) return leaving;
      leaveToken = newDynamicGroupId();
      changed();
      const membership = view,
        members = [...edges].filter(([id, e]) => e.ready && !!member(id));
      let timer: ReturnType<typeof setTimeout>;
      leaving = (async () => {
        if (!membership || !localMember() || membership.members.length === 1) {
          close();
          return;
        }
        const nominee =
          self === membership.host ? availableSuccessor() : undefined;
        if (!members.length || (self === membership.host && !nominee))
          throw Error("No reachable member can confirm the handoff.");
        const notice = await signRollingLeave(membership, signer, nominee);
        signedLeaves.set(self, notice);
        const frame = {
          kind: "leave",
          head: membership.head,
          notice,
          token: leaveToken,
        };
        await Promise.allSettled(members.map(([, e]) => e.send(frame)));
        await Promise.race([
          leaveConfirmed.promise,
          new Promise<void>((_, reject) => {
            timer = setTimeout(
              () =>
                reject(
                  Error(
                    "The other members have not yet confirmed your departure.",
                  ),
                ),
              9000,
            );
          }),
        ]);
        close();
      })().finally(() => {
        clearTimeout(timer);
        leaving = undefined;
        if (!closed) changed();
      });
      return leaving;
    },
    close,
  };
}
