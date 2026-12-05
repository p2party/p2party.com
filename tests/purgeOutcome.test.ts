import { describe, expect, test } from "bun:test";

import {
  purgeCauses,
  purgeFailed,
  purgeSucceeded,
} from "../src/protocol/purgeOutcome";

/**
 * What a purge is allowed to claim.
 *
 * Both purges are fail-closed settlements, so a rejection means "every step
 * was attempted and some did not stick", never "nothing happened". The screen
 * cannot tell the difference: the identity reset lands before the durable
 * deletions are awaited, so the app renders as purged either way. Every sentence here therefore has to survive being read
 * next to a screen that already looks successful.
 */

describe("purge outcomes", () => {
  test("a failed identity purge contradicts the screen", () => {
    const outcome = purgeFailed("identity", new Error("idb write failed"));

    expect(outcome.tone).toBe("bad");
    expect(outcome.retryable).toBe(true);
    expect(outcome.detail[0]).toContain("looks purged");
    expect(outcome.detail[1]).toContain(
      "may still be in this device's storage",
    );
    // The success wording must not appear on a failure path.
    expect(outcome.detail.join(" ")).not.toContain("were deleted from this");
  });

  test("causes survive the shapes the library actually rejects with", () => {
    // The database worker rejects with String(error); RTK Query flattens a
    // queryFn throw into a plain object; the rest are real Errors.
    const lines = purgeCauses(
      new AggregateError(
        [
          "Error: deleting the room failed",
          { name: "Error", message: "teardown timed out", stack: "…" },
          new Error("identity delete failed"),
          undefined,
        ],
        "Purge did not fully settle",
      ),
    );

    expect(lines).toEqual([
      "Error: deleting the room failed",
      "teardown timed out",
      "identity delete failed",
      "A step failed without saying why.",
    ]);
  });

  test("nested AggregateErrors are flattened, not stringified", () => {
    const lines = purgeCauses(
      new AggregateError(
        [new AggregateError([new Error("inner step failed")], "rooms")],
        "everything",
      ),
    );

    expect(lines).toEqual(["inner step failed"]);
    expect(lines.join(" ")).not.toContain("[object Object]");
  });

  test("identical failures are listed once", () => {
    const outcome = purgeFailed(
      "everything",
      new AggregateError(
        [new Error("idb is closing"), new Error("idb is closing")],
        "everything",
      ),
    );

    expect(outcome.causes).toEqual(["idb is closing"]);
  });

  test("success claims only what settled", () => {
    // The repo rule: an untested guarantee does not get printed. A settlement
    // reports that no step threw, which is not "everything is gone".
    expect(purgeSucceeded("identity").detail.join(" ")).toContain(
      "were not touched",
    );
    expect(purgeSucceeded("everything").detail.join(" ")).toContain(
      "were deleted",
    );
    expect(purgeSucceeded("everything").causes).toEqual([]);
  });
});

test("identity and full purges name the unacknowledged rooms and an incomplete inventory", () => {
  for (const target of ["identity", "everything"] as const) {
    const outcome = purgeSucceeded(target, {
      unacknowledgedRoomIds: ["room-a", "room-b"],
      roomInventoryComplete: false,
    });
    expect(outcome.tone).toBe("warn");
    expect(outcome.detail.join(" ")).toContain("room-a, room-b");
    expect(outcome.detail.join(" ")).toContain(
      "Additional memberships may remain",
    );
    expect(
      purgeSucceeded(target, {
        unacknowledgedRoomIds: [],
        roomInventoryComplete: true,
      }).detail.join(" "),
    ).toContain("acknowledged every requested leave");
    expect(
      purgeFailed(target, new Error("local storage unavailable"), {
        unacknowledgedRoomIds: ["room-b"],
        roomInventoryComplete: true,
      }).detail.join(" "),
    ).toContain("room-b");
    expect(purgeSucceeded(target).detail.join(" ")).toContain(
      "Some room memberships may remain",
    );
  }
});
