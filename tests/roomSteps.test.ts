import { expect, test } from "bun:test";
import {
  connectionProblemWords,
  DoorAbsent,
  type ConnectionProblem,
} from "p2party/room";
import { endWords, problemWords, roomFailure } from "../src/lib/roomFailure";
import { stepWords, wordsNoticeWords } from "../src/lib/roomSteps";

const problems = Object.keys(connectionProblemWords) as ConnectionProblem[];
const steps = [
  "introducing",
  "finding",
  "checking",
  "confirming",
  "waiting",
  "retrying",
  "direct",
] as const;

test("the page never names the mechanism of a way in", () => {
  const said = [
    ...problems.map(problemWords),
    ...steps.flatMap((step) => [
      stepWords("link", step),
      stepWords("words", step),
    ]),
    ...problems.map((problem) => stepWords("link", "retrying", "", problem)),
    // The SDK's message for a failed try is not shown.
    stepWords("words", "retrying", "The door session was interrupted."),
    ...Object.values(wordsNoticeWords),
    ...problems.flatMap((problem) => [
      endWords(problem, "link"),
      endWords(problem, "words"),
      endWords(problem),
    ]),
  ];
  expect(said.filter((line) => /\bdoors?\b|—/iu.test(line))).toEqual([]);
  expect(said.every((line) => line.length > 0)).toBe(true);
});

test("once the page has stopped, it never says it keeps trying", () => {
  const ended = problems.flatMap((problem) => [
    endWords(problem, "link"),
    endWords(problem, "words"),
    endWords(problem),
  ]);
  expect(
    ended.filter((line) =>
      /keeps trying|is reconnecting|It keeps/iu.test(line),
    ),
  ).toEqual([]);
});

test("a words join that nobody answered, a mistyped PIN included, says to check them", () => {
  expect(roomFailure(new DoorAbsent(), "words")).toEqual({
    problem: "door-absent",
    words: "Nobody let you in. Check the words and PIN, then try again.",
    retry: true,
  });
  expect(roomFailure(new DoorAbsent(), "link").words).toStartWith(
    "Nobody let you in.",
  );
});
