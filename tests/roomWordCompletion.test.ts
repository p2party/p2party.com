import { describe, expect, it } from "bun:test";
import { roomWordCompletion } from "../src/lib/roomWordCompletion";

const atEnd = (value: string, limit: number) =>
  roomWordCompletion(value, value.length, value.length, limit);

describe("local named-room word completion", () => {
  it("completes just the word at the caret and keeps custom room names", () => {
    expect(atEnd("ＡＢＡ", 2)?.matches).toContain("abandon");
    expect(atEnd("Κύμα—zeb", 2)).toEqual({
      start: 5,
      end: 8,
      matches: ["zebra"],
      appendSpace: false,
    });
    expect(roomWordCompletion("abaxxx blue", 3, 3, 2)).toEqual({
      start: 0,
      end: 6,
      matches: ["abandon"],
      appendSpace: false,
    });
    expect(atEnd("Friday Poker", 2)).toBeUndefined();
  });

  it("advances until the normal last word and supports an optional check word", () => {
    expect(atEnd("zeb", 2)?.appendSpace).toBe(true);
    expect(atEnd("one two zeb", 5)?.appendSpace).toBe(true);
    expect(atEnd("one two three zeb", 5)?.appendSpace).toBe(false);
    expect(atEnd("one two three four zeb", 5)?.matches).toEqual(["zebra"]);
    expect(atEnd("one two three four five zeb", 5)).toBeUndefined();
  });

  it("skips empty, exact, selected and out-of-range tokens", () => {
    for (const value of ["", " ", "abandon", "a3", "one two z"]) {
      expect(atEnd(value, 2)).toBeUndefined();
    }
    expect(roomWordCompletion("ab", 1, 2, 2)).toBeUndefined();
    expect(atEnd("a", 2)?.matches).toHaveLength(4);
  });
});
