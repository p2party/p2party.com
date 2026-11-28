import { describe, expect, test } from "bun:test";
import { renderToString } from "react-dom/server";

import ServerUnreachable from "../src/components/room/ServerUnreachable";
import {
  advanceRecovery,
  ATTEMPT_LIMIT_MS,
  INITIAL_RECOVERY,
  retryDelay,
  tryNowRecovery,
  type RecoveryAction,
  type RecoveryInput,
  type RecoveryState,
  type RecoveryView,
} from "../src/lib/signalingRecovery";

/**
 * A room whose server never answers, driven the way the hook drives it: a
 * tick every 500 ms. `network` decides what an attempt does: "refused" ends
 * it 200 ms after it starts, "silent" never ends it.
 */
const simulate = ({
  network,
  until,
  sdkOwnsRetries = false,
  connectAt,
}: {
  network: "refused" | "silent";
  until: number;
  sdkOwnsRetries?: boolean;
  connectAt?: number;
}) => {
  let state: RecoveryState = INITIAL_RECOVERY;
  // The layout's own first attempt starts at 0.
  let attemptStart: number | null = 0;
  let attemptsStarted = 1;
  const actions: { at: number; action: RecoveryAction }[] = [];
  const views: { at: number; view: RecoveryView }[] = [];
  for (let now = 0; now <= until; now += 500) {
    const connected = connectAt !== undefined && now >= connectAt;
    const establishing =
      !connected &&
      attemptStart !== null &&
      (network === "silent" || now - attemptStart < 200);
    if (!establishing && network === "refused") attemptStart = null;
    const input: RecoveryInput = {
      wanted: true,
      connected,
      establishing,
      sdkOwnsRetries,
      attemptsStarted,
      now,
    };
    const step = advanceRecovery(state, input);
    state = step.state;
    views.push({ at: now, view: step.view });
    if (step.action) {
      actions.push({ at: now, action: step.action });
      attemptStart = now;
      attemptsStarted += 1;
    }
  }
  return { actions, views };
};

const firstVisible = (views: { at: number; view: RecoveryView }[]) =>
  views.find(({ view }) => view.visible);

describe("a room that cannot reach its server", () => {
  test("a refused connection is reported within five seconds, with the next try", () => {
    const { views, actions } = simulate({ network: "refused", until: 120_000 });
    const shown = firstVisible(views);
    expect(shown?.at).toBeLessThanOrEqual(5_000);
    expect(shown?.view.secondsToNextAttempt).toBeGreaterThanOrEqual(1);
    // It keeps trying, waiting longer each time, up to half a minute.
    const gaps = actions
      .slice(1)
      .map((entry, index) => entry.at - actions[index].at);
    expect(actions.length).toBeGreaterThanOrEqual(5);
    expect(
      gaps.every((gap, index) => index === 0 || gap >= gaps[index - 1]),
    ).toBe(true);
    // 30 s at most between tries, plus the failed attempt and one tick.
    expect(Math.max(...gaps)).toBeLessThanOrEqual(32_000);
    expect(actions.every(({ action }) => action === "connect")).toBe(true);
  });

  test("an attempt refused at once is counted at once, not timed out", () => {
    // The room's own attempt shows up, ends 200 ms later, and the next tick
    // must count to the short retry, not to the stall limit.
    const { views, actions } = simulate({ network: "refused", until: 6_000 });
    const firstRetry = actions[0];
    expect(firstRetry?.action).toBe("connect");
    const after = views.find(({ at }) => at === firstRetry.at + 500);
    // Second failure (the layout's attempt was the first): the ladder's wait.
    expect(after?.view.secondsToNextAttempt).toBe(retryDelay(2) / 1000);
    expect(after?.view.secondsToNextAttempt).toBeLessThan(
      ATTEMPT_LIMIT_MS / 1000,
    );
  });

  test("a connection the network never answers is reported and started again", () => {
    const { views, actions } = simulate({ network: "silent", until: 25_000 });
    const shown = firstVisible(views);
    expect(shown?.at).toBeLessThanOrEqual(5_000);
    expect(shown?.view.secondsToNextAttempt).toBe(
      Math.ceil((ATTEMPT_LIMIT_MS - shown!.at) / 1000),
    );
    expect(actions[0]).toEqual({ at: ATTEMPT_LIMIT_MS, action: "restart" });
  });

  test("it clears itself when the connection succeeds", () => {
    const { views } = simulate({
      network: "refused",
      until: 20_000,
      connectAt: 12_000,
    });
    expect(views.find(({ at }) => at === 11_500)?.view.visible).toBe(true);
    expect(
      views.filter(({ at }) => at >= 12_000).every(({ view }) => !view.visible),
    ).toBe(true);
  });

  test("after a connection has existed, the SDK retries and the page only says so", () => {
    const { views, actions } = simulate({
      network: "refused",
      until: 20_000,
      sdkOwnsRetries: true,
    });
    expect(actions).toEqual([]);
    const shown = firstVisible(views);
    expect(shown?.at).toBeLessThanOrEqual(5_000);
    expect(shown?.view.secondsToNextAttempt).toBeNull();
  });

  test("a room the visitor has not joined says nothing and tries nothing", () => {
    const step = advanceRecovery(INITIAL_RECOVERY, {
      wanted: false,
      connected: false,
      establishing: false,
      sdkOwnsRetries: false,
      attemptsStarted: 0,
      now: 60_000,
    });
    expect(step.action).toBeNull();
    expect(step.view.visible).toBe(false);
  });

  test("Try now starts an attempt at once, giving up one that hangs", () => {
    const input = {
      wanted: true,
      connected: false,
      sdkOwnsRetries: false,
      attemptsStarted: 1,
      now: 4_000,
    };
    expect(
      tryNowRecovery(INITIAL_RECOVERY, { ...input, establishing: false })
        .action,
    ).toBe("connect");
    expect(
      tryNowRecovery(INITIAL_RECOVERY, { ...input, establishing: true }).action,
    ).toBe("restart");
  });
});

describe("what the room shows", () => {
  const words = (html: string) =>
    html
      .replace(/<!-- -->/gu, "")
      .replace(/<[^>]*>/gu, " ")
      .replace(/&#x27;/gu, "'")
      .replace(/\s+/gu, " ")
      .replace(/ ([.,])/gu, "$1")
      .trim();

  test("it cannot reach the server, it is retrying, when, Try now, and the status line", () => {
    const html = renderToString(
      <ServerUnreachable
        host='signaling.p2party.com'
        secondsToNextAttempt={8}
        onTryNow={() => undefined}
      />,
    );
    expect(words(html)).toContain("Can’t reach the server");
    expect(words(html)).toContain(
      "Your browser cannot reach signaling.p2party.com. Retrying automatically.",
    );
    expect(words(html)).toContain("Next try in 8 s.");
    expect(html).toMatch(
      /<button[^>]*>(?:<span[^>]*><\/span>)?Try now<\/button>/u,
    );
    expect(html).toMatch(
      /<a[^>]*href="\/changelog\/"[^>]*>Check the service status/u,
    );
    // The live region holds the state, not the countdown that changes every second.
    const live =
      /<div role="status" aria-live="polite">([\s\S]*?)<\/div>/u.exec(
        html,
      )?.[1];
    expect(words(live ?? "")).toContain("Retrying automatically.");
    expect(live ?? "").not.toContain("Next try");
  });

  test("without a known time it still says it is retrying", () => {
    const html = renderToString(
      <ServerUnreachable
        host='signaling.p2party.com'
        secondsToNextAttempt={null}
        onTryNow={() => undefined}
      />,
    );
    expect(words(html)).toContain("Retrying automatically.");
    expect(words(html)).not.toContain("Next try");
  });
});
