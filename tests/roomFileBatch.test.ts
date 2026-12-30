import { expect, test } from "bun:test";
import {
  fileAudience,
  sendFileBatch,
  updateReceiving,
  type FailedFile,
  type SendingFile,
} from "../src/lib/roomFileBatch";

const a = { identity: "a" },
  b = { identity: "b" },
  c = { identity: "c" };
const audience = fileAudience({ members: [a, b] })!;
const file = (name: string) => new File([new Uint8Array(1000)], name);
const fixture = () => {
  const stop = new AbortController();
  const sent: File[] = [],
    failed: FailedFile[] = [],
    progress: SendingFile[] = [];
  const batch = {
    signal: stop.signal,
    audience,
    currentAudience: () => audience,
    progress: (item: SendingFile) => progress.push(item),
    sent: (item: File) => sent.push(item),
    failed: (item: FailedFile) => failed.push(item),
  };
  return { batch, stop, sent, failed, progress };
};

test("a refusal or failed send leaves later files eligible and retries just that file", async () => {
  const { batch, sent, failed, progress } = fixture();
  const first = file("same.bin"),
    second = file("same.bin");
  await sendFileBatch([new File([], "empty"), first, second], {
    ...batch,
    send: async (item) => {
      if (item === first) throw Error("unconfirmed");
    },
  });
  expect(failed).toHaveLength(2);
  expect(failed[0].reason).toContain("Empty");
  expect(failed[0].audience).toBeUndefined();
  expect(failed[1].file).toBe(first);
  expect(failed[1].audience).toBe(audience);
  expect(failed[0].id).not.toBe(failed[1].id);
  expect(progress.at(-1)).toMatchObject({ position: 3, total: 3 });
  expect(sent).toHaveLength(1);
  expect(sent[0]).toBe(second);
  await sendFileBatch([failed[1].file], { ...batch, send: async () => {} });
  expect(sent).toHaveLength(2);
  expect(sent[1]).toBe(first);
});

test("cancelling the current file also stops every queued file", async () => {
  const { batch, stop, sent, failed, progress } = fixture();
  await sendFileBatch([file("one"), file("two")], {
    ...batch,
    send: async (_, report) => {
      stop.abort();
      report(230);
      stop.signal.throwIfAborted();
    },
  });
  expect(progress.map((item) => item.name)).toEqual(["one"]);
  expect(sent).toHaveLength(0);
  expect(failed).toHaveLength(0);
});

test("pause and reordering preserve the audience, membership changes stop queued sends and retries", async () => {
  const { batch, sent, failed } = fixture();
  let current = fileAudience({ members: [b], paused: [a] });
  const send = async () => {
    current = fileAudience({ members: [a, c] });
  };
  const original = file("one"),
    queued = file("two");
  const options = { ...batch, currentAudience: () => current, send };
  await sendFileBatch([original, queued], options);
  await sendFileBatch([queued], options);
  expect(sent).toEqual([original]);
  expect(failed).toHaveLength(2);
  expect(failed[0].reason).toContain("members changed");
  expect(failed[0].audience).toBeUndefined();
});

test("a single send reports preparation and distinct percentage changes", async () => {
  const { batch, progress, sent } = fixture();
  const single = file("a.bin");
  await sendFileBatch([single], {
    ...batch,
    send: async (_, report) => {
      for (const n of [0, 1, 2, 10, 10, 12, 1000, 1000]) report(n);
    },
  });
  expect(progress.map((item) => item.percent)).toEqual([null, 0, 1, 100]);
  expect(sent).toEqual([single]);
});

test("two same-name files from one author keep independent progress and completion", () => {
  const file = { filename: "same.bin", totalSize: 1000, savedSize: 21 };
  const first = updateReceiving({}, "a/1", "a", "Alex", file);
  const both = updateReceiving(first, "a/2", "a", "Alex", file);
  expect(Object.keys(both)).toEqual(["a/1", "a/2"]);
  expect(
    updateReceiving(both, "a/1", "a", "Alex", { ...file, savedSize: 23 }),
  ).toBe(both);
  const newer = updateReceiving(both, "a/2", "a", "Alex", {
    ...file,
    savedSize: 503,
  });
  expect(newer["a/1"].percent).toBe(2);
  expect(newer["a/2"].percent).toBe(50);
  const last = updateReceiving(newer, "a/1", "a", "Alex");
  expect(Object.keys(last)).toEqual(["a/2"]);
  expect(updateReceiving(last, "a/1", "a", "Alex")).toBe(last);
});
