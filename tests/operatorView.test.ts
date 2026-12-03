import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { operatorLabel, operatorView } from "../e2e/netlab/operator-view.mjs";

const digest = (byte: string) => byte.repeat(128);
const members = ["A", "B", "C", "D", "E"];
const defaults = {
  operator: "p2party",
  host: "introduction.test",
  role: "gateway",
  atMs: 100,
  kind: "request",
  bytes: 42,
};
type Observation = typeof defaults & { member: string; label?: string };
const visit = (member: string, values: Partial<Observation> = {}) => ({
  ...defaults,
  member,
  ...values,
});
const run = (
  observations: Observation[],
  bookingRelations: {
    operator: string;
    booking: string;
    labels: string[];
  }[] = [],
) => ({
  members,
  coverage: members.map((member) => ({ member, complete: true })),
  observations,
  bookingRelations,
});

test("the published baseline can be rebuilt from the three local browsers' sanitized observations", () => {
  const baseline = JSON.parse(
    readFileSync(
      new URL(
        "../docs/validation/2026-12-03-operator-view-baseline.json",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  const archive = new URL(
    "../docs/validation/" + baseline.capture.sanitizedInput,
    import.meta.url,
  );
  const input = gunzipSync(readFileSync(archive));
  expect(createHash("sha512").update(input).digest("hex")).toBe(
    baseline.capture.uncompressedInputSha512,
  );
  expect(operatorView(JSON.parse(input.toString("utf8")))).toEqual({
    members: baseline.members,
    linkedPairs: baseline.linkedPairs,
    darkMembers: baseline.darkMembers,
  });
});

test("a reused credential and a server's seat and ticket relations give distinct evidence", () => {
  const opening = digest("a");
  const seat = digest("b");
  const ticket = digest("c");
  const result = operatorView(
    run(
      [
        visit("A", { label: opening }),
        visit("A", { label: opening }),
        visit("B", { label: opening, atMs: 6000 }),
        visit("A", { label: seat, atMs: 12_000 }),
        visit("C", { role: "store", label: ticket, atMs: 18_000 }),
      ],
      [
        { operator: "p2party", booking: digest("d"), labels: [opening] },
        { operator: "p2party", booking: digest("e"), labels: [seat, ticket] },
      ],
    ),
  );
  expect(result.linkedPairs).toEqual([
    ["A", "B", "same bearer"],
    ["A", "B", "same booking"],
    ["A", "C", "same booking"],
  ]);
  expect(result.members.A.labels).toEqual([opening, seat]);
  expect(result.members.C).toEqual({ seenBy: ["store"], labels: [ticket] });
  expect(result.darkMembers).toEqual(["D", "E"]);
});

test("two operators cannot combine observed tokens, bookings, or timing", () => {
  const label = digest("a");
  const other = digest("b");
  const booking = digest("c");
  const result = operatorView(
    run(
      [
        visit("A", { label }),
        visit("B", { label, operator: "independent" }),
        visit("C", { label: other, operator: "independent", atMs: 5001 }),
      ],
      [
        { operator: "p2party", booking, labels: [label] },
        { operator: "independent", booking, labels: [other] },
      ],
    ),
  );
  expect(result.linkedPairs).toEqual([]);
});

test("a cold web-only visitor is visible and transport alone proves no same-window request", () => {
  const result = operatorView(
    run([
      visit("A", { host: "web.test", role: "web" }),
      visit("B", { host: "web.test", role: "web", kind: "tcp" }),
      visit("B", { role: "lookup", kind: "udp" }),
      visit("C", { host: "other.test", role: "directory" }),
    ]),
  );
  expect(result.members.A.seenBy).toEqual(["web"]);
  expect(result.members.B.seenBy).toEqual(["web", "lookup"]);
  expect(result.members.C.seenBy).toEqual(["directory"]);
  expect(result.darkMembers).toEqual(["D", "E"]);
  expect(result.linkedPairs).toEqual([]);
});

test("identified STUN requests can coincide at the lookup host", () => {
  const lookup = { host: "lookup.test", role: "lookup" };
  const { linkedPairs } = operatorView(
    run([
      visit("A", { ...lookup, kind: "udp" }),
      visit("B", { ...lookup, kind: "udp" }),
      visit("C", { ...lookup, kind: "udp" }),
      visit("A", lookup),
      visit("B", lookup),
    ]),
  );
  expect(linkedPairs).toEqual([["A", "B", "same window"]]);
});

test("timing hypotheses use a five-second window and count other active sources at that operator", () => {
  const observations = [
    visit("A", { atMs: 1 }),
    visit("B", { atMs: 4999.9 }),
    visit("C", { kind: "udp", host: "lookup.test", role: "lookup" }),
    visit("D", { kind: "tcp", host: "web.test", role: "web" }),
    visit("E", { operator: "independent" }),
    visit("C", { atMs: 5000 }),
  ];
  expect(operatorView(run(observations)).linkedPairs).toEqual([
    ["A", "B", "same window"],
  ]);
  observations.push(visit("E", { role: "relay", kind: "udp" }));
  expect(operatorView(run(observations)).linkedPairs).toEqual([]);
  observations.pop();
  observations.push(
    visit("E", { host: "web.test", role: "web", kind: "activity", bytes: 0 }),
  );
  expect(operatorView(run(observations)).linkedPairs).toEqual([]);
});

test("an incomplete collection or ambiguous booking cannot establish privacy", () => {
  const capture = run([]);
  capture.coverage[2].complete = false;
  expect(() => operatorView(capture)).toThrow("Incomplete capture");
  capture.coverage[2] = capture.coverage[1];
  expect(() => operatorView(capture)).toThrow("Incomplete capture");
  const label = digest("a");
  const unexpected = { ...visit("A"), url: "unexpected" };
  expect(() => operatorView(run([unexpected]))).toThrow("Unexpected field");
  expect(() =>
    operatorView(
      run(
        [],
        [
          { operator: "p2party", booking: digest("b"), labels: [label] },
          { operator: "p2party", booking: digest("c"), labels: [label] },
        ],
      ),
    ),
  ).toThrow("Conflicting booking");
  for (const observation of [
    visit("A", { label: "raw-test-token" }),
    visit("A", { kind: "udp", label }),
    visit("A", { atMs: -1 }),
    visit("A", { bytes: -1 }),
    visit("A", { kind: "activity", bytes: 9 }),
    visit("A", { role: "other" }),
  ]) {
    expect(() => operatorView(run([observation]))).toThrow(
      "Invalid lab observation",
    );
  }
});

test("SHA-512 labels are stable only under the run key and operator", () => {
  const secret = Buffer.alloc(32, 1);
  const storedDigest = Buffer.alloc(64, 2);
  const label = operatorLabel(secret, "p2party", storedDigest);
  expect(label).toMatch(/^[a-f0-9]{128}$/);
  expect(operatorLabel(secret, "p2party", storedDigest)).toBe(label);
  expect(operatorLabel(secret, "independent", storedDigest)).not.toBe(label);
  expect(operatorLabel(Buffer.alloc(32, 3), "p2party", storedDigest)).not.toBe(
    label,
  );
  expect(operatorLabel(secret, "p2party", Buffer.alloc(32, 2))).not.toBe(label);
  expect(() =>
    operatorLabel(Buffer.alloc(16), "p2party", storedDigest),
  ).toThrow();
  expect(() => operatorLabel(secret, "p2party", Buffer.alloc(33))).toThrow();
});
