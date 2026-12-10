import { expect, test } from "bun:test";
import { ENGLISH_WORDLIST } from "@p2party/crypto";
import { SAY_THE_WORDS, sayTheWords } from "../src/lib/sayTheWords";

const room = "r".repeat(20);
const alice = "a".repeat(64);
const bob = "b".repeat(64);
const mallory = "c".repeat(64);

test("both sides read the same words about each other", async () => {
  const fromAlice = await sayTheWords(room, alice, bob);
  const fromBob = await sayTheWords(room, bob, alice);
  expect(fromAlice).toEqual(fromBob);
  expect(fromAlice).toHaveLength(SAY_THE_WORDS);
  for (const word of fromAlice) expect(ENGLISH_WORDLIST).toContain(word);
});

test("a different key, member or room reads different words", async () => {
  const words = (await sayTheWords(room, alice, bob)).join(" ");
  expect((await sayTheWords(room, alice, mallory)).join(" ")).not.toBe(words);
  expect((await sayTheWords(room, mallory, bob)).join(" ")).not.toBe(words);
  expect((await sayTheWords("s".repeat(20), alice, bob)).join(" ")).not.toBe(
    words,
  );
});

test("the words stay put for the same keys", async () => {
  expect((await sayTheWords(room, alice, bob)).join(" ")).toBe(
    (await sayTheWords(room, alice, bob)).join(" "),
  );
});

test("the words are spread over the whole list", async () => {
  const seen = new Set<string>();
  for (let i = 0; i < 400 && seen.size < 1500; i++)
    for (const word of await sayTheWords(room, alice, `k${i}`)) seen.add(word);
  expect(seen.size).toBeGreaterThan(1200);
});
