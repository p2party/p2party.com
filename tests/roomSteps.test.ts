import { expect, test } from "bun:test";
import { connectionProblemWords, type ConnectionProblem } from "p2party/room";
import { problemWords } from "../src/lib/roomFailure";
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
    ...Object.values(wordsNoticeWords),
  ];
  expect(said.filter((line) => /\bdoors?\b|—/iu.test(line))).toEqual([]);
  expect(said.every((line) => line.length > 0)).toBe(true);
});
