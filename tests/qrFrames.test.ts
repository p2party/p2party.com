import { expect, test } from "bun:test";
import QRCode from "qrcode";
import { frameReader, qrFrames } from "../src/lib/qrFrames";

const code = (seed: string, length = 1900) =>
  Array.from(
    { length },
    (_, i) =>
      "abcdefghijklmnopqrstuvwxyz0123456789-_."[
        (i * 7 + seed.charCodeAt(i % seed.length)) % 39
      ],
  ).join("");

const read = (frames: string[]) => {
  const next = frameReader();
  return frames.map(next);
};

test("a room code plays as near-equal frames that each fit a small QR code", () => {
  const frames = qrFrames(code("room"));
  const lengths = frames.map((frame) => frame.length);
  expect(frames.length).toBeGreaterThan(8);
  expect(Math.max(...lengths) - Math.min(...lengths)).toBeLessThanOrEqual(6);
  for (const frame of frames) {
    expect(frame.length).toBeLessThanOrEqual(120);
    expect(
      QRCode.create(frame, { errorCorrectionLevel: "M" }).version,
    ).toBeLessThanOrEqual(7);
  }
});

test("the reader still accepts earlier 180-byte frames and long codes", () => {
  const text = code("large", 180 * 99);
  expect(read(qrFrames(text)).at(-1)).toEqual({ done: text });
  const legacy = code("legacy");
  expect(read(qrFrames(legacy, 180)).at(-1)).toEqual({ done: legacy });
});

test("frames read in any order, with repeats, give the text back", () => {
  const text = code("reply");
  const frames = qrFrames(text);
  const shuffled = [...frames.slice(3), ...frames.slice(0, 3)].reverse();
  const steps = read([shuffled[0]!, shuffled[0]!, ...shuffled]);
  expect(steps[0]).toEqual({ have: 1, total: frames.length });
  expect(steps[1]).toEqual({ have: 1, total: frames.length });
  expect(steps.at(-1)).toEqual({ done: text });
  expect(steps.filter((step) => step && "done" in step)).toHaveLength(1);
});

test("a text that fits one code is that code, and any other code is itself", () => {
  expect(qrFrames("short code")).toEqual(["short code"]);
  expect(frameReader()(" pasted by hand ")).toEqual({ done: "pasted by hand" });
  expect(frameReader()("   ")).toBeUndefined();
});

test("frames of another text start a new reading instead of mixing in", () => {
  const first = qrFrames(code("first"));
  const second = qrFrames(code("second", 1500));
  const next = frameReader();
  next(first[0]!);
  next(first[1]!);
  expect(next(second[0]!)).toEqual({ have: 1, total: second.length });
  const steps = second.slice(1).map(next);
  expect(steps.at(-1)).toEqual({ done: code("second", 1500) });
});

test("a frame misread into other text never completes a reading", () => {
  const frames = qrFrames(code("damaged"));
  const last = frames.length - 1;
  const damaged = frames.map((frame, i) =>
    i === last ? frame.slice(0, -1) + (frame.endsWith("a") ? "b" : "a") : frame,
  );
  const steps = read(damaged);
  expect(steps.some((step) => step && "done" in step)).toBe(false);
  expect(steps.at(-1)).toEqual({ have: 0, total: frames.length });
});

test("text that cannot play as frames is refused", () => {
  expect(() => qrFrames("café " + "x".repeat(400))).toThrow(RangeError);
  expect(() => qrFrames("x".repeat(180 * 100))).toThrow(RangeError);
});
