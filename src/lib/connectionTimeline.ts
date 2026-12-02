const stages = [
  "invitation-opened",
  "reservation",
  "store-clock",
  "store-checkin",
  "peer-found",
  "ice-gathering",
  "ice-connected",
  "ice-failed",
  "session-ready",
  "admitted",
  "first-ack",
] as const;
export type Stage = (typeof stages)[number];
export interface StageEvent {
  stage: Stage;
  ms: number;
  detail?: Record<string, number | string | boolean>;
}
type Details = NonNullable<StageEvent["detail"]>;

const counts = new Set([
  "rttMs",
  "scannedWindows",
  "missedWindows",
  "bytesDownloaded",
  "hostCandidates",
  "srflxCandidates",
  "prflxCandidates",
  "relayCandidates",
]);
const candidateTypes = new Set(["host", "srflx", "prflx", "relay"]);
function checkDetail(detail: Details) {
  for (const [field, value] of Object.entries(detail)) {
    if (field === "globalIPv6" && typeof value === "boolean") continue;
    if (
      (field === "localType" || field === "remoteType") &&
      typeof value === "string" &&
      candidateTypes.has(value)
    )
      continue;
    if (typeof value === "number" && Number.isSafeInteger(value)) {
      if (field === "offsetMs" || (counts.has(field) && value >= 0)) continue;
      if (field === "httpStatus" && value >= 100 && value <= 599) continue;
    }
    // The error itself may be shown or copied. Keep the rejected input out.
    throw new Error("Unrecognised connection report detail.");
  }
}

const events: StageEvent[] = [];
const listeners = new Set<() => void>();
let started = 0;
let attempt: AbortController | undefined;
type InvitationKind = "members" | "named" | "blind";
let opened: InvitationKind | undefined;
const notify = () => {
  for (const listener of listeners) listener();
};

function appendStage(stage: Stage, detail: Details = {}) {
  if (!stages.includes(stage))
    throw new Error("Unrecognised connection stage.");
  checkDetail(detail);
  const now = performance.now();
  if (stage === "invitation-opened" || !events.length) {
    opened = undefined;
    attempt?.abort();
    attempt = new AbortController();
    events.length = 0;
    started = now;
  }
  if (stage === "first-ack" && events.some((event) => event.stage === stage))
    return;
  // Retain the start of this attempt and the most recent transitions.
  if (events.length === 96)
    events.splice(events[1].stage === "first-ack" ? 2 : 1, 1);
  const event = { stage, ms: Math.round(now - started), detail: { ...detail } };
  events.push(event);
  notify();
  return event;
}

export function recordStage(stage: Stage, detail: Details = {}): void {
  appendStage(stage, detail);
}

/** One source may sample a running phase repeatedly. A second peer connection
 * gets its own rows, even when both connections gather candidates at once. */
export function connectionAttempt() {
  const signal = attempt?.signal ?? AbortSignal.abort();
  const phases = new Map<Stage, StageEvent>();
  const record = (stage: Stage, detail?: Details) => {
    if (signal.aborted) return;
    const event = appendStage(stage, detail);
    if (event) phases.set(stage, event);
  };
  return {
    signal,
    record,
    update(stage: Stage, detail: Details) {
      if (signal.aborted) return;
      const event = phases.get(stage);
      if (!event || !events.includes(event)) return record(stage, detail);
      checkDetail(detail);
      if (
        Object.entries(detail).every(
          ([key, value]) => event.detail?.[key] === value,
        )
      )
        return;
      Object.assign((event.detail ??= {}), detail);
      notify();
    },
  };
}
export function openConnectionInvitation(kind: InvitationKind) {
  recordStage("invitation-opened");
  opened = kind;
}
export function beginConnectionTimeline(kind?: InvitationKind) {
  if (!kind || opened !== kind) recordStage("invitation-opened");
  opened = undefined;
  return connectionAttempt();
}

export const subscribeTimeline = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export const timelineReport = () =>
  events
    .map(({ stage, ms, detail }) =>
      [
        `+${ms}ms`,
        stage,
        ...Object.entries(detail ?? {}).map(
          ([key, value]) => `${key}=${value}`,
        ),
      ].join(" "),
    )
    .join("\n");
