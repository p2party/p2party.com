import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// The SDK reads localStorage as it loads. Configurable, and only when nothing
// has stubbed it already: bun runs every test file in one process.
if (!("localStorage" in globalThis))
  Object.defineProperty(globalThis, "localStorage", {
    value: {
      length: 0,
      clear: () => undefined,
      getItem: () => null,
      key: () => null,
      removeItem: () => undefined,
      setItem: () => undefined,
    } satisfies Storage,
    configurable: true,
    writable: true,
  });

const { renderToString } = await import("react-dom/server");
const { StaticRouter } = await import("react-router");
const { default: p2party } = await import("p2party");
const { resolveRoomInvite } = await import("../src/protocol/roomAccess");
const { default: InvitationProblem } =
  await import("../src/components/room/InvitationProblem");
const { inviteProblemWords } = await import("../src/lib/inviteProblems");

const capability = p2party.encodeRoomCapabilityBase64Url(
  Uint8Array.from({ length: 32 }, (_, index) => (index * 7 + 1) & 0xff),
);

const page = (hash: string, search = "") => {
  const resolution = resolveRoomInvite("/r/", hash, search);
  if (resolution.kind !== "invalid")
    throw new Error(`${hash}${search} resolved as ${resolution.kind}`);
  const html = renderToString(
    <StaticRouter location='/r/'>
      <InvitationProblem problem={{ kind: resolution.problem }} />
    </StaticRouter>,
  );
  return {
    problem: resolution.problem,
    html,
    text: html
      .replace(/<!-- -->/gu, "")
      .replace(/<[^>]*>/gu, " ")
      .replace(/\s+/gu, " ")
      .trim(),
  };
};

describe("an invitation that cannot be opened", () => {
  test("the audit's crafted link puts none of its words on the page", () => {
    const { text } = page(
      `#v5.${capability}&Your+wallet+code+expired.+Re-enter+it+at+evil.example=1`,
    );
    for (const word of ["wallet", "expired", "Re-enter", "evil", "example"])
      expect(text).not.toContain(word);
    expect(text).toContain("This invitation link is incomplete or damaged.");
  });

  test("no parameter name or value from the link is ever shown", () => {
    const marker = "zqxjv";
    for (const [hash, search] of [
      [`#v5.${capability}&${marker}=1`, ""],
      [`#v5.${capability}&v=${marker}`, ""],
      [`#v5.${capability}&auth=${marker}`, ""],
      [`#v5.${capability}&pq=${marker}`, ""],
      [`#v5.${capability}&policy=${marker}`, ""],
      [`#v5.${capability}&pq=768&pq=${marker}`, ""],
      [`#v5.${marker}`, ""],
      [`#${marker}`, ""],
      [`#v5.${capability}`, `?auth=${marker}`],
    ])
      expect(page(hash, search).text).not.toContain(marker);
  });

  test("a missing invitation says so plainly, with a new room and the way home", () => {
    for (const hash of ["", "#"]) {
      const { problem, html, text } = page(hash);
      expect(problem).toBe("missing");
      expect(text).toContain(
        "This invitation link is incomplete or damaged. Ask the person who sent it to send it again.",
      );
      expect(html).toMatch(
        /<button[^>]*>(?:<span[^>]*><\/span>)?Start a new room<\/button>/u,
      );
      expect(html).toMatch(/<a[^>]*href="\/"[^>]*>Go to the home page<\/a>/u);
    }
  });

  test("every kind is one of a fixed set of sentences", () => {
    const fixed = new Set([
      "This invitation belongs to an older room.",
      "This invitation link is incomplete or damaged.",
      "This invitation does not match the room saved on this device.",
    ]);
    for (const kind of [
      "missing",
      "malformed",
      "unsupported",
      "outdated",
    ] as const)
      expect(fixed.has(inviteProblemWords({ kind }).headline)).toBe(true);
    for (const field of ["auth", "pq", "version", "cover"] as const)
      expect(
        fixed.has(inviteProblemWords({ kind: "conflict", field }).headline),
      ).toBe(true);
  });

  test("no invitation error message is built from what the link says", () => {
    for (const file of [
      "src/protocol/roomAccess.ts",
      "src/hooks/useRoom.tsx",
    ]) {
      const source = readFileSync(join(import.meta.dir, "..", file), "utf8");
      expect({
        file,
        interpolated: /Error\(\s*(?:"[^"]*",\s*)?`[^`]*\$\{/u.test(source),
      }).toEqual({ file, interpolated: false });
    }
  });
});
