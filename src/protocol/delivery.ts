import { deliveryKey } from "./roomUiStorage";
import type { SendMessageResult } from "./v4";

/**
 * A send in flight, and what became of it.
 *
 * These lived in TransferTray, the floating card that used to report delivery.
 * The card is gone -- delivery is now a caption on the message bubble -- but
 * the shape it described is the domain, not the widget, so it belongs next to
 * the function that interprets it rather than in whichever component happens
 * to render it this month.
 */
export type TransferStatus =
  "preparing" | "cancelling" | "delivered" | "partial" | "failed" | "cancelled";

const waitingForDirect = "This file is waiting for a direct connection";

type SdkOutcome = SendMessageResult["outcomes"][number];
type DisplayOutcome =
  | Exclude<SdkOutcome, { status: "failed" }>
  | (Omit<Extract<SdkOutcome, { status: "failed" }>, "reason"> & {
      reason: string;
    });

export interface TrackedTransfer {
  transferId: string;
  label: string;
  status: TransferStatus;
  result?: { outcomes: DisplayOutcome[] };
  error?: string;
}

/** Keep at most 128 recent terminal rows in React. A failed or partial send's
 * compact receipt summary can be read by its message even after this window. */
export function updateTransferHistory(
  current: TrackedTransfer[],
  row: TrackedTransfer,
) {
  const rows = [
    ...current.filter((item) => item.transferId !== row.transferId),
    row,
  ];
  let settled = 0;
  return rows
    .reverse()
    .filter(
      (item) =>
        item.status === "preparing" ||
        item.status === "cancelling" ||
        ++settled <= 128,
    )
    .reverse();
}

/** Store only the recipient IDs and whether each one acknowledged delivery.
 * Message text, file names, exceptions and native handles stay out of storage. */
export function saveDelivery(
  tag: string | undefined,
  row: TrackedTransfer,
  storage: () => Storage = () => localStorage,
): boolean {
  if (!tag) return false;
  try {
    const key = deliveryKey(tag, row.transferId);
    if (row.status === "failed" || row.status === "partial") {
      const receipts =
        row.result?.outcomes.map((o) => [
          o.peerId,
          o.status === "failed" && o.reason === waitingForDirect
            ? "direct-connection-required"
            : o.status === "delivered",
        ]) ?? [];
      storage().setItem(key, JSON.stringify(receipts));
    } else if (row.status === "delivered" || row.status === "cancelled") {
      storage().removeItem(key);
    }
    return true;
  } catch {
    return false;
  }
}

export function readUnconfirmedDelivery(
  tag: string | undefined,
  transferId: string,
  storage: () => Storage = () => localStorage,
): TrackedTransfer | undefined {
  if (!tag) return;
  try {
    const value = storage().getItem(deliveryKey(tag, transferId));
    if (value === null) return;
    const receipts: unknown = JSON.parse(value);
    if (!Array.isArray(receipts)) return;
    const outcomes: DisplayOutcome[] = [];
    for (const pair of receipts) {
      if (
        !Array.isArray(pair) ||
        pair.length !== 2 ||
        typeof pair[0] !== "string" ||
        (typeof pair[1] !== "boolean" &&
          pair[1] !== "direct-connection-required")
      )
        return;
      outcomes.push(
        pair[1] === true
          ? { peerId: pair[0], status: "delivered" }
          : {
              peerId: pair[0],
              status: "failed",
              phase: "transfer",
              reason:
                pair[1] === "direct-connection-required"
                  ? waitingForDirect
                  : "No delivery receipt",
            },
      );
    }
    return {
      transferId,
      label: "",
      status: deliveryStatus(outcomes),
      result: { outcomes },
    };
  } catch {
    return;
  }
}

function deliveryStatus(outcomes: DisplayOutcome[]): TransferStatus {
  const delivered = outcomes.filter(
    (item) => item.status === "delivered",
  ).length;
  if (!delivered) return "failed";
  return delivered === outcomes.length ? "delivered" : "partial";
}

/** A retry returns the remaining recipients. Preserve receipts already obtained
 * from other peers before that retry started. */
export function applyRetry(
  previous: TrackedTransfer,
  retried: TrackedTransfer,
): TrackedTransfer {
  const byPeer = new Map(
    previous.result?.outcomes.map((outcome) => [outcome.peerId, outcome]),
  );
  for (const outcome of retried.result?.outcomes ?? [])
    byPeer.set(outcome.peerId, outcome);
  const outcomes = [...byPeer.values()];
  return {
    ...retried,
    label: previous.label,
    status: deliveryStatus(outcomes),
    result: { outcomes },
  };
}

export function settledTransfer(
  transferId: string,
  label: string,
  result: SendMessageResult | undefined,
  error: string | undefined,
  cancelled: boolean,
): TrackedTransfer {
  // A rejected SDK send can carry its entire WebAssembly execution context
  // through a failed peer's Error. Copy only the values rendered in the room.
  const outcomes = result?.outcomes.map((outcome) => {
    const { peerId, status } = outcome;
    if (status === "delivered") return { peerId, status };
    if (status === "skipped") return { peerId, status, reason: outcome.reason };
    return {
      peerId,
      status,
      phase: outcome.phase,
      reason: reasonText(outcome.reason),
    };
  });
  const hasReceipt = outcomes?.some(
    (outcome) => outcome.status === "delivered",
  );
  const status =
    cancelled && !hasReceipt ? "cancelled" : deliveryStatus(outcomes ?? []);
  return {
    transferId,
    label,
    status,
    result: outcomes ? { outcomes } : undefined,
    error,
  };
}

/**
 * One source of truth for what a send's outcome means.
 *
 * The delivery state used to live only in a floating toast, phrased for a
 * notification ("DELIVERED TO ALL PEERS"). Moving it onto the message bubble
 * means the same facts have to read as a caption next to the text they belong
 * to, and the summarising has to happen in one place rather than being
 * re-derived by whichever component is rendering it.
 *
 * `tone` is the semantic, not a colour: the bubble decides how to paint it.
 */
export type DeliveryTone = "pending" | "good" | "warn" | "bad";

export interface DeliverySummary {
  tone: DeliveryTone;
  /** Caption for the bubble. Short enough to sit under a line of text. */
  label: string;
  /** Per-peer lines, for the expanded view. Empty while still in flight. */
  detail: string[];
  /** True while the transfer can still be cancelled. */
  cancellable: boolean;
  /**
   * Ticks to draw, in the sense every messaging app has taught people to read:
   * one while the message is still being turned into chunks, two once those
   * chunks are on the wire, two in the good tone once receipts come back. Zero
   * when the send never got far enough to claim either.
   */
  ticks: 0 | 1 | 2;
  /**
   * 0-100, and only while chunks are still being created -- the one outbound
   * phase with a real denominator. Once they are all created the transport
   * reports nothing until receipts arrive, so anything shown here would be
   * invented. That silence is exactly why the second state is a tick and not a
   * percentage.
   */
  progress?: number;
}

/** Chunk creation, the only sender-side progress the store actually exposes. */
export interface ChunkProgress {
  created: number;
  total: number;
  /**
   * Whether staging has finished, which is NOT `created >= total`: the store
   * writes `chunksCreated + 1`, so the counter reaches its total one chunk
   * early (754 of 753 observed on a 40 MB file, with the root still unbound).
   * The merkle root is bound exactly once, when the last chunk is staged and
   * the fanout begins, so it is the honest boundary between the two phases.
   */
  staged: boolean;
  /**
   * Real payload bytes the slowest peer has receipted, from the SDK's
   * getTransferAcks. Percentages are taken against real bytes: a receipt for a
   * decoy never resolves to a staged chunk on the sender, so cover traffic
   * cannot inflate progress. Undefined before any receipt arrives.
   */
  ackedBytes?: number;
  /** Real payload bytes in this message -- the denominator for the above. */
  realBytes?: number;
}

const PEER_ID_PREFIX = 8;

const shortPeer = (peerId: string) =>
  peerId.length > PEER_ID_PREFIX + 4
    ? `${peerId.slice(0, PEER_ID_PREFIX)}…`
    : peerId;

/**
 * `skipped` is not a failure of the send, it is a statement about the peer:
 * they were not connected, not yet authenticated, or the transfer was
 * cancelled before reaching them. Saying "failed" for those would blame the
 * message for the room's state.
 */
const reasonText = (reason: unknown): string => {
  if (typeof reason === "string") return reason;
  if (reason instanceof Error) return reason.message;
  return "unknown reason";
};

export const summariseDelivery = (
  status: TransferStatus,
  result: Pick<SendMessageResult, "outcomes"> | undefined,
  error?: string,
  chunks?: ChunkProgress,
): DeliverySummary => {
  if (status === "preparing" && error)
    return {
      tone: "warn",
      label: "Could not cancel",
      detail: [error],
      cancellable: true,
      ticks: 1,
    };
  if (status === "preparing") {
    // Measured on a 24 MB file: chunksCreated climbs to its total in about two
    // seconds, then sits there for the five seconds the bytes are actually in
    // flight. So "preparing" covers two genuinely different states, and only
    // the first of them can be counted.
    //
    // The split is on `staged`, not on the counter: gating by count flipped to
    // two ticks while the last chunk was still being written, and the
    // percentage jumped from 91% straight to "Sending" without ever reaching
    // 100. The clamp stays for the same +1 overshoot.
    const creating = chunks !== undefined && chunks.total > 0 && !chunks.staged;
    if (creating)
      return {
        tone: "pending",
        label: "Preparing",
        detail: [],
        cancellable: true,
        ticks: 1,
        progress: Math.min(
          100,
          Math.round((chunks.created / chunks.total) * 100),
        ),
      };
    // Once staging is done the receipts are the progress, and they are the
    // sender's own have-set rather than an estimate.
    const sent =
      chunks?.realBytes !== undefined &&
      chunks.realBytes > 0 &&
      chunks.ackedBytes !== undefined
        ? Math.min(
            100,
            Math.round((chunks.ackedBytes / chunks.realBytes) * 100),
          )
        : undefined;
    return {
      tone: "pending",
      label: "Sending",
      detail: [],
      cancellable: true,
      ticks: 2,
      progress: sent,
    };
  }

  if (status === "cancelling")
    return {
      tone: "pending",
      label: "Cancelling…",
      detail: [],
      cancellable: false,
      ticks: 2,
    };

  const outcomes = result?.outcomes ?? [];
  const detail = outcomes.map((outcome) => {
    const peer = shortPeer(outcome.peerId);
    if (outcome.status === "delivered") return `${peer} · delivered`;
    if (outcome.status === "skipped")
      return `${peer} · skipped (${outcome.reason})`;
    if (reasonText(outcome.reason) === waitingForDirect)
      return `${peer} · waiting for direct connection`;
    return `${peer} · failed (${reasonText(outcome.reason)})`;
  });

  if (error && !detail.includes(error)) detail.push(error);

  // Cancelled and failed get no ticks at all: a tick is a claim that the
  // message got somewhere, and neither of these did.
  if (status === "cancelled")
    return {
      tone: "warn",
      label: "Cancelled",
      detail,
      cancellable: false,
      ticks: 0,
    };

  const delivered = outcomes.filter(
    (outcome) => outcome.status === "delivered",
  ).length;

  if (status === "delivered")
    return {
      tone: "good",
      // A room of one is the common case and "delivered to 1 of 1" reads like
      // a report. Only say the arithmetic when there is arithmetic to do.
      label:
        outcomes.length > 1 ? `Delivered to ${outcomes.length}` : "Delivered",
      detail,
      cancellable: false,
      ticks: 2,
    };

  if (status === "partial")
    return {
      tone: "warn",
      label: `Delivered to ${delivered} of ${outcomes.length}`,
      detail,
      cancellable: false,
      ticks: 2,
    };

  if (
    outcomes.length > 0 &&
    outcomes.every(
      (outcome) =>
        outcome.status === "failed" &&
        reasonText(outcome.reason) === waitingForDirect,
    )
  ) {
    return {
      tone: "pending",
      label: "Waiting for a direct connection",
      detail,
      cancellable: false,
      ticks: 0,
    };
  }

  // failed
  return {
    tone: "bad",
    label: outcomes.length === 0 ? (error ?? "Not delivered") : "Not delivered",
    detail,
    cancellable: false,
    ticks: 0,
  };
};
