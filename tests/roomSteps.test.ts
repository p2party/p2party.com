import { expect, test } from "bun:test";
import {
  AdmissionEnded,
  DoorAbsent,
  type ConnectionProblem,
} from "@p2party/rooms";
import { connectionProblemWords, roomStepWords } from "../src/lib/roomWords";
import { endWords, roomFailure, roomProblem } from "../src/lib/roomFailure";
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
    ...problems.map((problem) => connectionProblemWords[problem]),
    ...steps.flatMap((step) => [
      stepWords("link", step),
      stepWords("words", step),
    ]),
    ...problems.map((problem) => stepWords("link", "retrying", "", problem)),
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
    words: "The room didn’t respond. Check the words and PIN, then try again.",
    retry: true,
  });
  expect(roomFailure(new DoorAbsent(), "link").words).toStartWith(
    "The link timed out.",
  );
});

test("an admission that ended says why, never the general failure", () => {
  for (const problem of ["link", "retired", "introduction-ended"] as const) {
    const ended = new AdmissionEnded(problem);
    expect(roomFailure(ended, "link")).toMatchObject({
      problem,
      words: endWords(problem, "link"),
    });
    expect(roomProblem(ended)).toEqual({
      problem,
      words: connectionProblemWords[problem],
    });
    expect(roomFailure(ended).words).not.toBe(connectionProblemWords.failed);
  }
  // The room removed this tab: trying again cannot help.
  expect(roomFailure(new AdmissionEnded("retired")).retry).toBe(false);
});

test("a step shows the SDK's own words as they are", () => {
  for (const words of Object.values(roomStepWords))
    expect(stepWords("words", "retrying", words)).toBe(words);
  expect(stepWords("link", "finding")).toBe(roomStepWords.finding);
});
