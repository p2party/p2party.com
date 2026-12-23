import { expect, test } from "bun:test";
import { introductionLookup } from "@p2party/rooms";
import { receipt, type ReceiptInput } from "../src/lib/receipt";
import { roomConfiguration } from "../src/lib/roomConnection";

const base = (more: Partial<ReceiptInput> = {}): ReceiptInput => ({
  site: "p2party.com",
  config: roomConfiguration("blind"),
  offline: false,
  words: false,
  inviterOnly: false,
  others: 0,
  signaling: ["signaling.p2party.com"],
  ...more,
});

const who = (input: ReceiptInput) => receipt(input).map((line) => line.id);

test("a room alone, by link, names the site and the introduction servers and nobody else", () => {
  const lines = receipt(base());
  expect(lines.map((line) => line.id)).toEqual(["site", "introduction"]);
  expect(lines[0].who).toEqual(["p2party.com"]);
  expect(lines[1].who).toEqual([
    "validator-1.p2party.com",
    "validator-2.p2party.com",
  ]);
});

test("the site is never said to see a room's link", () => {
  expect(receipt(base())[0].sees).toContain("the part after # stays");
});

test("the receipt explains how unpadded public feed traffic can identify a conversation", () => {
  const introduction = (offlineTexts: boolean) =>
    receipt(base({ offlineTexts })).find((line) => line.id === "introduction");
  expect(introduction(false)?.sees).not.toContain("public feed");
  const visible = introduction(true)?.sees;
  expect(visible).toContain("unpadded encrypted record sizes");
  expect(visible).toContain("public feed requests");
  expect(visible).toContain(
    "deletes its copy immediately after verified pickup",
  );
  expect(visible).toContain("link the requesting IP to the deleted copy");
  expect(visible).toContain("infer who talks to whom");
  expect(visible).toContain("24 hours");
});

test("a room carried by hand has no server to name but the site", () => {
  expect(
    who(
      base({
        offline: true,
        config: roomConfiguration("exchange"),
        words: true,
        others: 2,
      }),
    ),
  ).toEqual(["site", "members"]);
  expect(who(base({ config: roomConfiguration("exchange") }))).toEqual([
    "site",
  ]);
});

test("a room that only reconnects through the servers still names them", () => {
  expect(
    who(
      base({
        config: { ...roomConfiguration("exchange"), recovery: "blind" },
      }),
    ),
  ).toContain("introduction");
});

test("the signaling service appears only when words are in use", () => {
  expect(who(base())).not.toContain("signaling");
  const lines = receipt(base({ words: true }));
  const signaling = lines.find((line) => line.id === "signaling");
  expect(signaling?.who).toEqual(["signaling.p2party.com"]);
  expect(signaling?.sees).toContain("anyone who joins with the words");
  expect(
    receipt(base({ words: true, signaling: [] })).find(
      (line) => line.id === "signaling",
    )?.who,
  ).toEqual(["The signaling service"]);
});

test("an address lookup is listed only when the room has one, and only as a possibility", () => {
  expect(who(base())).not.toContain("lookup");
  const lookup = receipt(base({ lookup: introductionLookup() })).find(
    (line) => line.id === "lookup",
  );
  expect(lookup?.who).toEqual(["stun.p2party.com"]);
  expect(lookup?.sees).toContain("if your browser asks it");
});

test("a relay is named by host, and never said to see what is sent", () => {
  const relay = receipt(base({ relay: "https://relay.example.org/turn" })).find(
    (line) => line.id === "relay",
  );
  expect(relay?.who).toEqual(["relay.example.org"]);
  expect(relay?.sees).toContain("Never what.");
  expect(who(base())).not.toContain("relay");
});

test("members are listed once someone is linked, and an inviter-only guest says only the inviter sees the IP", () => {
  expect(who(base())).not.toContain("members");
  const open = receipt(base({ others: 3 })).find((l) => l.id === "members");
  expect(open?.who).toEqual(["Members you are linked to"]);
  expect(open?.sees).toBe("Your IP address and your messages.");
  const closed = receipt(base({ others: 3, inviterOnly: true })).find(
    (l) => l.id === "members",
  );
  expect(closed?.who).toEqual(["Your inviter"]);
  expect(closed?.sees).toContain(
    "Other members see your messages, not your IP",
  );
});

test("no line claims a server kept or logged anything", () => {
  const every = receipt(
    base({
      words: true,
      others: 2,
      relay: "https://relay.example.org",
      lookup: introductionLookup(),
    }),
  )
    .map((line) => line.sees)
    .join(" ");
  expect(every).not.toMatch(/\b(keeps?|kept|stores?|stored|logs?|logged)\b/iu);
});
