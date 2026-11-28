/**
 * What a joined room does, and says, while it cannot reach its server.
 *
 * The SDK retries a socket on its own, but only after one has opened in this
 * page: a server that cannot be reached from the start (a blocked network, a
 * name that resolves nowhere) gets one attempt and no more, and the room said
 * nothing at all. So, until the first connection, this page retries: after a
 * quick failure it waits and tries again, backing off; an attempt the network
 * neither answers nor refuses (a WebSocket to an address that never replies
 * stalls for over a minute) is given up and started again. Once a connection
 * has existed, retrying is the SDK's job and the page only says so: its
 * schedule is internal and a second retry loop here would race it.
 *
 * This module is the clock-driven decision only. The hook that owns the timer
 * feeds it the signaling state and carries out what it returns.
 */

/**
 * Shown within five seconds of a failed or stalled connection: two and a half
 * seconds of not being connected, which a working connection never needs.
 */
export const SHOW_AFTER_MS = 2_500;

/** An attempt that has neither opened nor failed by then is started again. */
export const ATTEMPT_LIMIT_MS = 10_000;

/** Waits between the page's own attempts, by failures so far. */
export const RETRY_DELAYS_MS = [2_000, 2_000, 4_000, 8_000, 15_000, 30_000];

/** How long an attempt this page started may take to show up as one. */
const START_GRACE_MS = 1_500;

export interface RecoveryInput {
  /** The visitor has joined this room and has not left or declined it. */
  readonly wanted: boolean;
  readonly connected: boolean;
  readonly establishing: boolean;
  /** A connection existed since the visitor joined: the SDK now retries. */
  readonly sdkOwnsRetries: boolean;
  /**
   * How many attempts have been seen starting, counted by whoever watches the
   * connection state. An attempt can start and fail between two ticks, so the
   * clock cannot rely on seeing one in flight.
   */
  readonly attemptsStarted: number;
  readonly now: number;
}

export interface RecoveryState {
  readonly downSince: number | null;
  readonly attemptSince: number | null;
  /** attemptsStarted when this page started the current attempt. */
  readonly attemptMark: number;
  readonly nextAttemptAt: number | null;
  readonly failures: number;
  readonly graceUntil: number;
}

export const INITIAL_RECOVERY: RecoveryState = {
  downSince: null,
  attemptSince: null,
  attemptMark: Number.MAX_SAFE_INTEGER,
  nextAttemptAt: null,
  failures: 0,
  graceUntil: 0,
};

/** connect: start an attempt. restart: give up the current one, then start. */
export type RecoveryAction = "connect" | "restart";

export interface RecoveryView {
  readonly visible: boolean;
  /** Whole seconds until the next attempt; null when the SDK decides. */
  readonly secondsToNextAttempt: number | null;
}

export const HIDDEN_RECOVERY: RecoveryView = {
  visible: false,
  secondsToNextAttempt: null,
};

export const retryDelay = (failures: number): number =>
  RETRY_DELAYS_MS[Math.min(failures, RETRY_DELAYS_MS.length - 1)];

const view = (state: RecoveryState, input: RecoveryInput): RecoveryView => {
  const visible =
    state.downSince !== null && input.now - state.downSince >= SHOW_AFTER_MS;
  if (input.sdkOwnsRetries) return { visible, secondsToNextAttempt: null };
  const nextAt =
    state.attemptSince !== null
      ? state.attemptSince + ATTEMPT_LIMIT_MS
      : state.nextAttemptAt;
  return {
    visible,
    secondsToNextAttempt:
      nextAt === null
        ? null
        : Math.max(1, Math.ceil((nextAt - input.now) / 1000)),
  };
};

/** One step of the clock. */
export const advanceRecovery = (
  state: RecoveryState,
  input: RecoveryInput,
): {
  state: RecoveryState;
  action: RecoveryAction | null;
  view: RecoveryView;
} => {
  if (!input.wanted || input.connected)
    return { state: INITIAL_RECOVERY, action: null, view: HIDDEN_RECOVERY };

  const { now } = input;
  let { attemptSince, attemptMark, nextAttemptAt, failures, graceUntil } =
    state;
  const downSince = state.downSince ?? now;
  let action: RecoveryAction | null = null;

  if (input.establishing) {
    attemptSince ??= now;
    nextAttemptAt = null;
    if (!input.sdkOwnsRetries && now - attemptSince >= ATTEMPT_LIMIT_MS) {
      action = "restart";
      failures += 1;
      attemptSince = now;
      attemptMark = input.attemptsStarted;
      graceUntil = now + START_GRACE_MS;
    }
  } else if (now >= graceUntil || input.attemptsStarted > attemptMark) {
    // An attempt that ended without a connection is a failure: once the grace
    // for it to show up has passed, or at once if it started and ended.
    if (attemptSince !== null) {
      failures += 1;
      attemptSince = null;
      attemptMark = Number.MAX_SAFE_INTEGER;
    }
    if (input.sdkOwnsRetries) nextAttemptAt = null;
    else {
      nextAttemptAt ??= now + retryDelay(failures);
      if (now >= nextAttemptAt) {
        action = "connect";
        nextAttemptAt = null;
        attemptSince = now;
        attemptMark = input.attemptsStarted;
        graceUntil = now + START_GRACE_MS;
      }
    }
  }

  const next = {
    downSince,
    attemptSince,
    attemptMark,
    nextAttemptAt,
    failures,
    graceUntil,
  };
  return { state: next, action, view: view(next, input) };
};

/** "Try now": start an attempt at once, giving up one in progress. */
export const tryNowRecovery = (
  state: RecoveryState,
  input: RecoveryInput,
): { state: RecoveryState; action: RecoveryAction } => ({
  state: {
    ...state,
    downSince: state.downSince ?? input.now,
    attemptSince: input.now,
    attemptMark: input.attemptsStarted,
    nextAttemptAt: null,
    graceUntil: input.now + START_GRACE_MS,
  },
  action: input.establishing ? "restart" : "connect",
});
