import { describe, expect, mock, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

/**
 * public/sw.js is the worker that lets a browser offer to install the site. It
 * must change nothing about what a visitor or a crawler receives, so these
 * tests run it in a bare context that gives it what a worker is given, send it
 * the events a browser would, and look at what it answers.
 */
const source = readFileSync(
  new URL("../public/sw.js", import.meta.url),
  "utf8",
);

type Listener = (event: unknown) => void;
interface PageRequest {
  url: string;
  mode: string;
}

const start = () => {
  const listeners = new Map<string, Listener>();
  const network = mock<(request: PageRequest) => Promise<Response>>(() =>
    Promise.resolve(new Response("from the network")),
  );
  const worker = {
    addEventListener: (type: string, listener: Listener) => {
      listeners.set(type, listener);
    },
    skipWaiting: mock(() => Promise.resolve()),
    clients: { claim: mock(() => Promise.resolve()) },
    registration: {
      navigationPreload: { enable: mock(() => Promise.resolve()) },
    },
  };
  runInNewContext(source, {
    self: worker,
    fetch: network,
    Response,
    URL,
    TextEncoder,
    crypto,
    btoa,
  });
  const listener = (type: string) => {
    const found = listeners.get(type);
    if (!found) throw new Error(`The worker does not listen for ${type}`);
    return found;
  };
  return { listener, network, worker };
};

/** An install or activate event, which ends when the promises given to waitUntil do. */
const lifecycle = async (listener: Listener, extra: object = {}) => {
  const waiting: Promise<unknown>[] = [];
  listener({
    waitUntil: (promise: Promise<unknown>) => waiting.push(promise),
    ...extra,
  });
  await Promise.all(waiting);
};

/** What the worker answers a request with, or undefined if it leaves it to the network. */
const answer = (
  listener: Listener,
  url: string,
  mode = "navigate",
  preloadResponse: Promise<Response | undefined> = Promise.resolve(undefined),
) => {
  let answered: Promise<Response> | undefined;
  const request: PageRequest = { url, mode };
  listener({
    request,
    preloadResponse,
    respondWith: (promise: Promise<Response>) => {
      answered = promise;
    },
  });
  return { answered, request };
};

describe("the service worker", () => {
  test("takes over at once and asks the browser to send it only page loads", async () => {
    const { listener, worker } = start();
    const addRoutes = mock(() => Promise.resolve());
    await lifecycle(listener("install"), { addRoutes });
    expect(worker.skipWaiting).toHaveBeenCalledTimes(1);
    expect(addRoutes).toHaveBeenCalledWith({
      condition: { not: { requestMode: "navigate" } },
      source: "network",
    });
  });

  test("installs in a browser that has no routing rules or refuses them", async () => {
    const { listener, worker } = start();
    await lifecycle(listener("install"));
    await lifecycle(listener("install"), {
      addRoutes: () => Promise.reject(new Error("unsupported")),
    });
    expect(worker.skipWaiting).toHaveBeenCalledTimes(2);
  });

  test("activating turns on the head start for page loads and claims the open pages", async () => {
    const { listener, worker } = start();
    await lifecycle(listener("activate"));
    expect(worker.registration.navigationPreload.enable).toHaveBeenCalledTimes(
      1,
    );
    expect(worker.clients.claim).toHaveBeenCalledTimes(1);
  });

  test("still claims the open pages when the head start is refused", async () => {
    const { listener, worker } = start();
    worker.registration.navigationPreload.enable = mock(() =>
      Promise.reject(new Error("refused")),
    );
    await lifecycle(listener("activate"));
    expect(worker.clients.claim).toHaveBeenCalledTimes(1);
  });

  test("leaves every request that is not a page load to the network", () => {
    const { listener } = start();
    for (const mode of ["cors", "no-cors", "same-origin"])
      expect(
        answer(listener("fetch"), "https://p2party.com/assets/app.js", mode)
          .answered,
      ).toBeUndefined();
  });

  test("leaves the wallet to the network, and only the wallet", () => {
    const { listener } = start();
    for (const path of ["/wallet", "/wallet/", "/wallet/help/"])
      expect(
        answer(listener("fetch"), "https://p2party.com" + path).answered,
      ).toBeUndefined();
    expect(
      answer(listener("fetch"), "https://p2party.com/wallets/").answered,
    ).toBeDefined();
  });

  test("passes a page load on exactly as the network answered it, redirects included", async () => {
    const { listener, network } = start();
    const redirect = new Response(null, {
      status: 301,
      headers: { Location: "/protocol/" },
    });
    network.mockResolvedValueOnce(redirect);
    const { answered, request } = answer(
      listener("fetch"),
      "https://p2party.com/protocol",
    );
    expect(await answered).toBe(redirect);
    expect(network).toHaveBeenCalledWith(request);
  });

  test("uses the browser's head start when it has one", async () => {
    const { listener, network } = start();
    const early = new Response("early");
    const { answered } = answer(
      listener("fetch"),
      "https://p2party.com/",
      "navigate",
      Promise.resolve(early),
    );
    expect(await answered).toBe(early);
    expect(network).not.toHaveBeenCalled();
  });

  test("answers a page load that fails with an offline page no search engine should keep", async () => {
    const { listener, network } = start();
    network.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const response = await answer(listener("fetch"), "https://p2party.com/")
      .answered;
    expect(response?.status).toBe(503);
    expect(response?.headers.get("content-type")).toBe(
      "text/html; charset=utf-8",
    );
    const page = (await response?.text()) ?? "";
    expect(page).toContain('<meta name="robots" content="noindex">');
    expect(page).toContain("You’re offline");
    // The page's policy allows its own script, and only that.
    const script = /<script>([\s\S]*?)<\/script>/u.exec(page)?.[1] ?? "";
    const policy = response?.headers.get("content-security-policy") ?? "";
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain(
      `script-src 'sha256-${createHash("sha256").update(script).digest("base64")}'`,
    );
  });

  test("answers a head start that fails in the same way", async () => {
    const { listener } = start();
    const response = await answer(
      listener("fetch"),
      "https://p2party.com/",
      "navigate",
      Promise.reject(new TypeError("net::ERR_INTERNET_DISCONNECTED")),
    ).answered;
    expect(response?.status).toBe(503);
  });
});
