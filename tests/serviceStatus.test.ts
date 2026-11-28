import { afterEach, describe, expect, test } from "bun:test";

import {
  checkSignaling,
  checkValidator,
  signalingText,
  validatorText,
} from "../src/lib/serviceStatus";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** A fetch that answers each call in turn, recording the request modes. */
const answering = (...answers: (Response | Error)[]) => {
  const modes: (string | undefined)[] = [];
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    modes.push(init?.mode);
    const answer = answers.shift();
    if (!answer || answer instanceof Error) throw answer ?? new Error("none");
    return answer;
  }) as typeof fetch;
  return modes;
};

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json" },
  });

describe("the signaling service's status", () => {
  test("a readable answer gives its protocol version", async () => {
    answering(json({ status: "ok", protocolVersion: 5, version: "0.2.4" }));
    const status = await checkSignaling();
    expect(status).toEqual({ state: "reachable", protocol: 5 });
    expect(signalingText(status)).toBe(
      "reachable, speaking signaling protocol 5",
    );
  });

  test("an answer the browser hides from this page still counts as reachable", async () => {
    // What the live service does today: /health has no CORS header, so the
    // readable request fails like a network error and the opaque one succeeds.
    const modes = answering(
      new TypeError("Failed to fetch"),
      new Response(null, { status: 200 }),
    );
    const status = await checkSignaling();
    expect(modes).toEqual([undefined, "no-cors"]);
    expect(status).toEqual({ state: "reachable", protocol: null });
    expect(signalingText(status)).toBe(
      "reachable (this page cannot read its protocol version)",
    );
  });

  test("no answer at all is not reachable, with no error text", async () => {
    answering(
      new TypeError("Failed to fetch"),
      new TypeError("Failed to fetch"),
    );
    const status = await checkSignaling();
    expect(status).toEqual({ state: "unreachable" });
    expect(signalingText(status)).toBe("not reachable from your browser");
  });
});

describe("the testnet validator's status", () => {
  test("a readable answer gives the ledger height", async () => {
    answering(json({ status: "ok", rpcChainId: "0x50325054", height: "0x3" }));
    const status = await checkValidator();
    expect(status).toEqual({ state: "reachable", height: 3 });
    expect(validatorText(status)).toBe("reachable, at ledger height 3");
  });

  test("an error or a bad answer is not reachable", async () => {
    answering(new TypeError("Failed to fetch"));
    expect(await checkValidator()).toEqual({ state: "unreachable" });
    answering(new Response("oops", { status: 502 }));
    expect(await checkValidator()).toEqual({ state: "unreachable" });
    expect(validatorText({ state: "unreachable" })).toBe(
      "not reachable from your browser",
    );
  });
});
