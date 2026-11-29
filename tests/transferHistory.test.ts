import { describe, expect, test } from "bun:test";
import {
  applyRetry,
  saveDelivery,
  readUnconfirmedDelivery,
  summariseDelivery,
  settledTransfer,
  updateTransferHistory,
  type TrackedTransfer,
} from "../src/protocol/delivery";
import type { SendMessageResult } from "../src/protocol/v4";

describe("chat transfer history", () => {
  test("an undelivered send retains just display values", () => {
    const retained = { memory: new WebAssembly.Memory({ initial: 1 }) };
    const cause = Object.assign(new Error("Peer disconnected"), { retained });
    const result: SendMessageResult = {
      transferId: "one",
      merkleRootHex: "",
      startedTransfers: 1,
      outcomes: [
        { peerId: "peer", status: "failed", phase: "transfer", reason: cause },
      ],
    };
    const rejection = Object.assign(
      new AggregateError([cause], "Nobody received the message"),
      { result },
    );
    const active: TrackedTransfer = {
      transferId: "one",
      label: "hello",
      status: "preparing",
    };
    const stored = updateTransferHistory(
      [active],
      settledTransfer(
        active.transferId,
        active.label,
        result,
        rejection.message,
        false,
      ),
    );
    const walk = (value: unknown): void => {
      if (value && typeof value === "object") {
        expect([Object.prototype, Array.prototype]).toContain(
          Object.getPrototypeOf(value),
        );
        for (const child of Object.values(value)) walk(child);
      } else
        expect(["string", "number", "boolean", "undefined"]).toContain(
          typeof value,
        );
    };
    walk(stored);
    expect(stored[0].result?.outcomes).toEqual([
      {
        peerId: "peer",
        status: "failed",
        phase: "transfer",
        reason: "Peer disconnected",
      },
    ]);
    expect(stored[0].status).toBe("failed");
    expect(stored[0].error).toBe("Nobody received the message");
  });
  test("a retry of remaining peers preserves an earlier receipt and clears the failure", () => {
    const first: TrackedTransfer = {
      transferId: "file",
      label: "photo",
      status: "partial",
      result: {
        outcomes: [
          { peerId: "a", status: "delivered" },
          {
            peerId: "b",
            status: "failed",
            phase: "transfer",
            reason: "offline",
          },
        ],
      },
    };
    const retry: TrackedTransfer = {
      transferId: "file",
      label: "",
      status: "delivered",
      result: { outcomes: [{ peerId: "b", status: "delivered" }] },
    };
    expect(applyRetry(first, retry)).toEqual({
      transferId: "file",
      label: "photo",
      status: "delivered",
      result: {
        outcomes: [
          { peerId: "a", status: "delivered" },
          { peerId: "b", status: "delivered" },
        ],
      },
    });
  });
  test("keeps live sends and bounds terminal captions independently of pending outbox items", () => {
    let rows: TrackedTransfer[] = [
      { transferId: "active", label: "file", status: "cancelling" },
    ];
    for (let i = 0; i < 200; i++)
      rows = updateTransferHistory(rows, {
        transferId: String(i),
        label: "text",
        status: "delivered",
      });
    expect(rows).toHaveLength(129);
    expect(rows[0].transferId).toBe("active");
    expect(rows.at(-1)?.transferId).toBe("199");
    expect(rows.find((row) => row.transferId === "0")).toBeUndefined();
  });
  test("an old partial caption survives loss of its outbox row and merges a later receipt", () => {
    const values = new Map<string, string>();
    const storage = () =>
      ({
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key),
      }) as unknown as Storage;
    const row: TrackedTransfer = {
      transferId: "first",
      label: "private message",
      status: "partial",
      result: {
        outcomes: [
          { peerId: "a", status: "delivered" },
          {
            peerId: "b",
            status: "failed",
            phase: "transfer",
            reason: "private detail",
          },
        ],
      },
    };
    expect(saveDelivery("room-tag", row, storage)).toBe(true);
    expect([...values.values()].join("")).not.toContain("private");
    let recent = [row];
    for (let i = 0; i < 130; i++)
      recent = updateTransferHistory(recent, {
        transferId: String(i),
        label: "",
        status: "delivered",
      });
    expect(recent).toHaveLength(128);
    expect(recent).not.toContain(row);
    const original = readUnconfirmedDelivery("room-tag", "first", storage)!;
    expect(original.status).toBe("partial");
    expect(
      readUnconfirmedDelivery("different", "first", storage),
    ).toBeUndefined();
    const resolved = applyRetry(original, {
      ...row,
      status: "delivered",
      result: { outcomes: [{ peerId: "b", status: "delivered" }] },
    });
    expect(resolved.result?.outcomes).toHaveLength(2);
    expect(resolved.status).toBe("delivered");
    saveDelivery("room-tag", resolved, storage);
    expect(
      readUnconfirmedDelivery("room-tag", "first", storage),
    ).toBeUndefined();
    expect(
      summariseDelivery("preparing", undefined, "storage unavailable"),
    ).toMatchObject({ label: "Could not cancel", cancellable: true });
  });
});
