import { afterEach, describe, expect, test } from "bun:test";

import {
  checkSignaling,
  checkValidator,
  NOT_CHECKED,
  statusSentence,
} from "../src/lib/serviceStatus";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** A fetch that answers each call in turn and records every request's options. */
const answering = (...answers: (Response | Error)[]) => {
  const requests: (RequestInit | undefined)[] = [];
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    requests.push(init);
    const answer = answers.shift();
    if (!answer || answer instanceof Error) throw answer ?? new Error("none");
    return answer;
  }) as typeof fetch;
  return requests;
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

/** No request may be one whose answer the page cannot read. */
const readableOnly = (requests: (RequestInit | undefined)[]) => {
  for (const init of requests) expect(init?.mode ?? "cors").not.toBe("no-cors");
};

describe("the signaling service's status", () => {
  test("a readable answer shows what it read", async () => {
    const requests = answering(
      json({ status: "ok", protocolVersion: 5, version: "0.2.4" }),
    );
    const status = await checkSignaling();
    expect(requests.length).toBe(1);
    readableOnly(requests);
    expect(status).toEqual({ state: "reachable", protocol: 5 });
  });

  test("a blocked request says the page cannot check it", async () => {
    // What the live service does today: /health has no CORS header, so the
    // browser refuses the answer as it would a network failure.
    const requests = answering(new TypeError("Failed to fetch"));
    const status = await checkSignaling();
    expect(requests.length).toBe(1);
    readableOnly(requests);
    expect(status).toEqual({ state: "unknown" });
  });

  test("a host that answers 502 is not called reachable", async () => {
    const requests = answering(new Response("Bad Gateway", { status: 502 }));
    const status = await checkSignaling();
    expect(requests.length).toBe(1);
    readableOnly(requests);
    expect(status).toEqual({ state: "unknown" });
  });

  test("an answer that is not the health report is not called reachable", async () => {
    answering(json({ status: "starting" }));
    expect(await checkSignaling()).toEqual({ state: "unknown" });
  });
});

describe("the testnet validator's status", () => {
  test("a readable answer gives the ledger height", async () => {
    const requests = answering(
      json({ status: "ok", rpcChainId: "0x50325054", height: "0x3" }),
    );
    expect(await checkValidator()).toEqual({ state: "reachable", height: 3 });
    readableOnly(requests);
  });

  test("an error or a bad answer is not reachable", async () => {
    answering(new TypeError("Failed to fetch"));
    expect(await checkValidator()).toEqual({ state: "unreachable" });
    answering(new Response("oops", { status: 502 }));
    expect(await checkValidator()).toEqual({ state: "unreachable" });
  });
});

describe("the sentence the page shows", () => {
  test("until both answers are in, it says only what is true without them", () => {
    expect(NOT_CHECKED).toBe(
      "With JavaScript on, this line checks from your browser whether the signaling service and the testnet validator answer.",
    );
  });

  test("each pair of answers reads as one sentence with single full stops", () => {
    const sentences = [
      NOT_CHECKED,
      statusSentence(
        { state: "reachable", protocol: 5 },
        { state: "reachable", height: 3 },
      ),
      statusSentence({ state: "unknown" }, { state: "unreachable" }),
      statusSentence(
        { state: "reachable", protocol: null },
        { state: "reachable", height: null },
      ),
    ];
    expect(sentences.slice(1)).toEqual([
      "Signaling service: reachable, speaking signaling protocol 5. Testnet validator: reachable, at ledger height 3.",
      "Signaling service: this page cannot check it. Testnet validator: not reachable from your browser.",
      "Signaling service: reachable. Testnet validator: reachable.",
    ]);
    for (const sentence of sentences) expect(sentence).not.toMatch(/\.\.|…\./u);
  });
});
