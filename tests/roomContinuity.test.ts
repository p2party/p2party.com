import { expect, test } from "bun:test";
import { RoomDraft } from "../src/lib/roomDraft";
import { deliveryCaption, roomDelivery } from "../src/lib/roomDelivery";

test("draft follows the room session, survives remount and cannot leak across rooms", async () => {
  const draft = new RoomDraft();
  let calls = 0;
  const unsubscribe = draft.subscribe(() => calls++);
  draft.set("written before navigating");
  unsubscribe();
  expect(draft.snapshot().text).toBe("written before navigating");
  expect(new RoomDraft().snapshot().text).toBe("");
  const first = draft.send(async () => false);
  draft.set("later");
  await first;
  expect(draft.snapshot()).toEqual({
    text: "later",
    unconfirmed: ["written before navigating"],
  });
  draft.edit(0);
  expect(draft.snapshot().text).toBe("later");
  draft.set("");
  draft.edit(0);
  expect(draft.snapshot().text).toBe("written before navigating");
  expect(draft.snapshot().unconfirmed).toEqual([]);
  const pending = draft.send(async () => false);
  draft.clear();
  await pending;
  expect(draft.snapshot()).toEqual({ text: "", unconfirmed: [] });
  expect(calls).toBe(1);
});

test("one submission consumes the draft and failure restores it", async () => {
  const draft = new RoomDraft();
  draft.set("message");
  let submissions = 0;
  const submit = async () => {
    submissions++;
    throw Error("offline");
  };
  await Promise.all([draft.send(submit), draft.send(submit)]);
  expect(submissions).toBe(1);
  expect(draft.snapshot().text).toBe("message");
  await draft.send(() => true);
  expect(draft.snapshot().text).toBe("");
});

test("delivery distinguishes a stored copy from a live receipt and a pending member", () => {
  const pending = {
    id: "x",
    audience: ["a", "b", "c"],
    waiting: ["b", "c"],
    stored: ["b"],
  };
  const labels = (s: string) => s.toUpperCase();
  const status = roomDelivery(pending, labels, false);
  expect(deliveryCaption(status, false)).toEqual({
    label: "1 delivered · 1 stored for pickup · 1 pending",
    detail: ["A · delivered", "B · stored for pickup", "C · waiting"],
  });
  const uncertain = deliveryCaption(roomDelivery(pending, labels, true), true);
  expect(uncertain.label).not.toContain("delivered");
  expect(uncertain.label).toContain("Unconfirmed");
  const single = roomDelivery(
    { id: "x", waiting: ["a"], stored: ["a"] },
    labels,
    false,
  );
  expect(deliveryCaption(single, true).label).toBe("Stored for pickup");
});
