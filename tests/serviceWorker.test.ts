import { describe, expect, mock, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { stampWorker } from "../scripts/serviceWorkerManifest.mjs";

/**
 * public/sw.js is the worker that lets a browser install the site and open it
 * without a network. Online it must change nothing about what a visitor or a
 * crawler receives, so these tests run it in a bare context that gives it what
 * a worker is given, send it the events a browser would, and look at what it
 * answers and what it keeps.
 */
const source = readFileSync(
  new URL("../public/sw.js", import.meta.url),
  "utf8",
);

const ORIGIN = "https://p2party.com";

type Listener = (event: unknown) => void;
interface Precache {
  version: string;
  pages: string[];
  core: string[];
  more: string[];
}

/** A build's lists, as the build step would stamp them. */
const BUILD: Precache = {
  version: "build1",
  pages: ["/", "/protocol/", "/r/"],
  core: ["/", "/r/", "/assets/app-1.js", "/icon.png"],
  more: ["/assets/later-1.js"],
};

/** Cache Storage as a worker sees it, in memory. */
const storage = () => {
  const stores = new Map<string, Map<string, Response>>();
  const open = (name: string) => {
    const entries = stores.get(name) ?? new Map<string, Response>();
    stores.set(name, entries);
    return Promise.resolve({
      put: (key: string, response: Response) => {
        entries.set(key, response);
        return Promise.resolve();
      },
      match: (key: string, options: { ignoreSearch?: boolean } = {}) => {
        const wanted = options.ignoreSearch ? key.replace(/\?.*$/u, "") : key;
        return Promise.resolve(entries.get(wanted)?.clone());
      },
    });
  };
  return {
    stores,
    open,
    keys: () => Promise.resolve([...stores.keys()]),
    delete: (name: string) => Promise.resolve(stores.delete(name)),
  };
};

interface Pending {
  callback: () => void;
  ms: number;
  cleared: boolean;
}

/** What a response from the site's own host is: a basic one, here and in its copies. */
const basic = (response: Response): Response => {
  Object.defineProperty(response, "type", { value: "basic" });
  const clone = response.clone.bind(response);
  response.clone = () => basic(clone());
  return response;
};

const appTab = (id: string, url = ORIGIN + "/r/") => ({
  type: "window",
  id,
  url,
  focus: mock(async () => {}),
  postMessage: mock<(message: unknown) => void>(() => {}),
});
type Tab = ReturnType<typeof appTab>;

const start = (precache?: Precache, saveData = false) => {
  const listeners = new Map<string, Listener>();
  const files = new Map<string, Response>();
  const network = mock<(request: Request) => Promise<Response>>((request) =>
    Promise.resolve(
      files.get(new URL(request.url).pathname)?.clone() ??
        basic(new Response("from the network")),
    ),
  );
  const timers: Pending[] = [];
  const caches = storage();
  const worker = {
    addEventListener: (type: string, listener: Listener) => {
      listeners.set(type, listener);
    },
    skipWaiting: mock(() => Promise.resolve()),
    clients: {
      claim: mock(() => Promise.resolve()),
      openWindow: mock<(url: string) => Promise<void>>(async () => {}),
      get: mock<(id: string) => Promise<Tab | undefined>>(
        async () => undefined,
      ),
      matchAll: mock(async (): Promise<Tab[]> => []),
    },
    registration: {
      getNotifications: mock<
        (filter: {
          tag: string;
        }) => Promise<{ tag: string; close: () => void }[]>
      >(async () => []),
      navigationPreload: { enable: mock(() => Promise.resolve()) },
      showNotification: mock<
        (title: string, options: NotificationOptions) => Promise<void>
      >(async () => {}),
    },
    location: new URL(ORIGIN + "/sw.js"),
    navigator: { connection: { saveData } },
  };
  runInNewContext(precache ? stampWorker(source, precache) : source, {
    self: worker,
    fetch: network,
    caches,
    Request,
    Response,
    URL,
    TextEncoder,
    crypto,
    btoa,
    setTimeout: (callback: () => void, ms: number) => {
      timers.push({ callback, ms, cleared: false });
      return timers.length - 1;
    },
    clearTimeout: (id: number) => {
      const timer = timers[id];
      if (timer) timer.cleared = true;
    },
  });
  const listener = (type: string) => {
    const found = listeners.get(type);
    if (!found) throw new Error(`The worker does not listen for ${type}`);
    return found;
  };
  return { listener, network, worker, caches, files, timers };
};

/** A worker event ends when the promises passed to waitUntil settle. */
const lifecycle = async (listener: Listener, extra: object = {}) => {
  const waiting: Promise<unknown>[] = [];
  listener({
    waitUntil: (promise: Promise<unknown>) => waiting.push(promise),
    ...extra,
  });
  await Promise.all(waiting);
};

interface Ask {
  mode?: string;
  method?: string;
  headers?: Record<string, string>;
  preloadResponse?: Promise<Response | undefined>;
}

/** What the worker answers a request with, or undefined if it leaves it to the network. */
const answer = (listener: Listener, url: string, ask: Ask = {}) => {
  let answered: Promise<Response> | undefined;
  const waiting: Promise<unknown>[] = [];
  const request = {
    url,
    mode: ask.mode ?? "navigate",
    method: ask.method ?? "GET",
    headers: new Headers(ask.headers),
  };
  listener({
    request,
    preloadResponse: ask.preloadResponse ?? Promise.resolve(undefined),
    respondWith: (promise: Promise<Response>) => {
      answered = promise;
    },
    waitUntil: (promise: Promise<unknown>) => waiting.push(promise),
  });
  return {
    answered,
    request,
    /** Everything the worker kept while answering. */
    kept: async () => {
      await answered?.catch(() => undefined);
      await Promise.all(waiting);
    },
  };
};

const html = (text: string, init: ResponseInit = {}) =>
  basic(
    new Response(text, {
      ...init,
      headers: { "Content-Type": "text/html; charset=utf-8", ...init.headers },
    }),
  );

const script = (text: string) =>
  basic(new Response(text, { headers: { "Content-Type": "text/javascript" } }));

/** A worker that finished installing and activating a build. */
const ready = async (precache: Precache = BUILD, saveData = false) => {
  const run = start(precache, saveData);
  for (const path of [...precache.core, ...precache.more])
    run.files.set(
      path,
      precache.pages.includes(path)
        ? html("page " + path)
        : script("file " + path),
    );
  await lifecycle(run.listener("install"));
  await lifecycle(run.listener("activate"));
  return run;
};

const kept = (run: ReturnType<typeof start>, version = BUILD.version) =>
  run.caches.stores.get("p2party-app-" + version);

describe("room wakeups", () => {
  const body = "Check your room for new messages.";
  const type = "p2party-room-text";

  test("always displays a generic notification without reading a payload or contacting a server", async () => {
    const { listener, worker, network } = start(BUILD);
    await lifecycle(listener("push"));
    await lifecycle(listener("push"), {
      data: {
        text() {
          throw Error("Unexpected payload read");
        },
      },
    });
    expect(worker.registration.showNotification).toHaveBeenCalledTimes(2);
    for (const call of worker.registration.showNotification.mock.calls)
      expect(call).toEqual(["p2party", { body, tag: type, renotify: true }]);
    expect(network).not.toHaveBeenCalled();
  });

  test("local alerts use only the issuing tab’s browser ID and can return from another page", async () => {
    const { listener, worker, network, caches } = start(BUILD);
    const first = appTab("first", ORIGIN + "/r/#invite=private");
    const second = appTab("second");
    for (const tab of [first, second])
      await lifecycle(listener("message"), {
        source: tab,
        data: { type, id: "spoofed", body: "private", url: tab.url },
      });
    const calls = worker.registration.showNotification.mock.calls;
    expect(calls).toEqual([
      ["p2party", { body, tag: type + ":first", renotify: true }],
      ["p2party", { body, tag: type + ":second", renotify: true }],
    ]);
    first.url = ORIGIN + "/blog/";
    worker.clients.get.mockResolvedValueOnce(first);
    const close = mock(() => {});
    await lifecycle(listener("notificationclick"), {
      notification: { close, tag: calls[0][1].tag },
    });
    expect(close).toHaveBeenCalledTimes(1);
    expect(worker.clients.get).toHaveBeenCalledWith(first.id);
    expect(first.focus).toHaveBeenCalledTimes(1);
    expect(first.postMessage.mock.calls).toEqual([
      [{ type: "p2party-open-room" }],
    ]);
    expect(second.focus).not.toHaveBeenCalled();
    expect(worker.clients.matchAll).not.toHaveBeenCalled();
    expect(worker.clients.openWindow).not.toHaveBeenCalled();
    expect(caches.stores.size).toBe(0);
    expect(network).not.toHaveBeenCalled();
  });

  test("marking read dismisses only this tab's local notification", async () => {
    const { listener, worker, network } = start(BUILD);
    const close = mock(() => {});
    const other = mock(() => {});
    worker.registration.getNotifications.mockResolvedValueOnce([
      { tag: type + ":first", close },
      { tag: type + ":second", close: other },
      { tag: type, close: other },
    ]);
    await lifecycle(listener("message"), {
      source: appTab("first"),
      data: { type: "p2party-room-read", tag: type + ":second" },
    });
    expect(worker.registration.getNotifications).toHaveBeenCalledWith({
      tag: type + ":first",
    });
    expect(close).toHaveBeenCalledTimes(1);
    expect(other).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
  });

  test("only a message from an app window can request a local alert", async () => {
    const { listener, worker } = start(BUILD);
    for (const source of [
      null,
      appTab(""),
      appTab("wallet", ORIGIN + "/wallet/"),
      appTab("foreign", "https://elsewhere.invalid/r/"),
      { ...appTab("worker"), type: "worker" },
    ])
      await lifecycle(listener("message"), { source, data: { type } });
    await lifecycle(listener("message"), {
      source: appTab("app"),
      data: { type: "p2party-open-room" },
    });
    expect(worker.registration.showNotification).not.toHaveBeenCalled();
  });

  test("a missing or ineligible source never redirects a local alert to another room", async () => {
    const { listener, worker } = start(BUILD);
    const other = appTab("other");
    const gone = appTab("first");
    gone.focus.mockRejectedValueOnce(Error("closed"));
    worker.clients.matchAll.mockResolvedValue([other]);
    for (const tab of [
      undefined,
      appTab("first", ORIGIN + "/wallet/"),
      appTab("first", "https://elsewhere.invalid/r/"),
      gone,
    ]) {
      worker.clients.get.mockResolvedValueOnce(tab);
      await lifecycle(listener("notificationclick"), {
        notification: { close() {}, tag: type + ":first" },
      });
      if (tab) expect(tab.postMessage).not.toHaveBeenCalled();
    }
    expect(other.focus).not.toHaveBeenCalled();
    expect(worker.clients.openWindow.mock.calls).toEqual(
      Array(4).fill(["/r/"]),
    );
  });

  test("push and legacy alerts only reuse an unambiguous room tab and ignore any supplied URL", async () => {
    const { listener, worker, network } = start(BUILD);
    const close = mock(() => {});
    const room = appTab("room", ORIGIN + "/r/#invite=private");
    const other = appTab("other");
    const wallet = appTab("wallet", ORIGIN + "/wallet/");
    const foreign = appTab("foreign", "https://elsewhere.invalid/r/");
    const click = (tag?: string) =>
      lifecycle(listener("notificationclick"), {
        notification: {
          close,
          tag,
          data: { url: "https://elsewhere.invalid/" },
        },
      });
    worker.clients.matchAll.mockResolvedValueOnce([foreign, wallet, room]);
    await click(type);
    expect(room.focus).toHaveBeenCalledTimes(1);
    expect(wallet.focus).not.toHaveBeenCalled();
    expect(foreign.focus).not.toHaveBeenCalled();
    expect(worker.clients.openWindow).not.toHaveBeenCalled();
    worker.clients.matchAll.mockResolvedValueOnce([room, other]);
    await click(type);
    await click();
    expect(room.focus).toHaveBeenCalledTimes(1);
    expect(other.focus).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(3);
    expect(worker.clients.openWindow.mock.calls).toEqual([["/r/"], ["/r/"]]);
    expect(network).not.toHaveBeenCalled();
  });
});

describe("the service worker without a build's lists", () => {
  test("takes over at once and asks the browser to send it only page loads", async () => {
    const { listener, worker } = start();
    const addRoutes = mock(() => Promise.resolve());
    await lifecycle(listener("install"), { addRoutes });
    expect(worker.skipWaiting).toHaveBeenCalledTimes(1);
    expect(addRoutes).toHaveBeenCalledWith({
      condition: { not: { or: [{ requestMode: "navigate" }] } },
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
        answer(listener("fetch"), ORIGIN + "/assets/app.js", { mode }).answered,
      ).toBeUndefined();
  });

  test("keeps nothing, and clears what an earlier build's worker kept", async () => {
    const { listener, caches } = start();
    await caches.open("p2party-app-old");
    await caches.open("somebody-else");
    await lifecycle(listener("activate"));
    expect([...caches.stores.keys()]).toEqual(["somebody-else"]);
    const { answered, kept } = answer(listener("fetch"), ORIGIN + "/r/");
    await answered;
    await kept();
    expect(caches.stores.size).toBe(1);
  });

  test("leaves the wallet to the network, and only the wallet", () => {
    const { listener } = start();
    for (const path of ["/wallet", "/wallet/", "/wallet/help/"])
      expect(answer(listener("fetch"), ORIGIN + path).answered).toBeUndefined();
    expect(
      answer(listener("fetch"), ORIGIN + "/wallets/").answered,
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
      ORIGIN + "/protocol",
    );
    expect(await answered).toBe(redirect);
    expect(network).toHaveBeenCalledWith(request);
  });

  test("uses the browser's head start when it has one", async () => {
    const { listener, network } = start();
    const early = new Response("early");
    const { answered } = answer(listener("fetch"), ORIGIN + "/", {
      preloadResponse: Promise.resolve(early),
    });
    expect(await answered).toBe(early);
    expect(network).not.toHaveBeenCalled();
  });

  test("answers a page load that fails with an offline page no search engine should keep", async () => {
    const { listener, network } = start();
    network.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const response = await answer(listener("fetch"), ORIGIN + "/").answered;
    expect(response?.status).toBe(503);
    expect(response?.headers.get("content-type")).toBe(
      "text/html; charset=utf-8",
    );
    const page = (await response?.text()) ?? "";
    expect(page).toContain('<meta name="robots" content="noindex">');
    expect(page).toContain("You’re offline");
    // The page's policy allows its own script, and only that.
    const inline = /<script>([\s\S]*?)<\/script>/u.exec(page)?.[1] ?? "";
    const policy = response?.headers.get("content-security-policy") ?? "";
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain(
      `script-src 'sha256-${createHash("sha256").update(inline).digest("base64")}'`,
    );
  });

  test("answers a head start that fails in the same way", async () => {
    const { listener } = start();
    const response = await answer(listener("fetch"), ORIGIN + "/", {
      preloadResponse: Promise.reject(
        new TypeError("net::ERR_INTERNET_DISCONNECTED"),
      ),
    }).answered;
    expect(response?.status).toBe(503);
  });
});

describe("the service worker of a build", () => {
  test("keeps what a room needs before it takes over, and the rest after", async () => {
    const { listener, worker, network, files, caches } = start(BUILD);
    for (const path of [...BUILD.core, ...BUILD.more])
      files.set(
        path,
        BUILD.pages.includes(path) ? html("page") : script("file"),
      );
    const order: string[] = [];
    worker.skipWaiting = mock(() => {
      order.push("skipWaiting");
      return Promise.resolve();
    });
    network.mockImplementation((request) => {
      order.push(new URL(request.url).pathname);
      return Promise.resolve(files.get(new URL(request.url).pathname)!.clone());
    });
    await lifecycle(listener("install"));
    expect(order.at(-1)).toBe("skipWaiting");
    expect(order.slice(0, -1).sort()).toEqual(
      [...BUILD.core, ...BUILD.more].sort(),
    );
    // Each file is asked for afresh, past the browser's own cache.
    for (const [request] of network.mock.calls)
      expect(request.cache).toBe("reload");
    expect(
      [...(caches.stores.get("p2party-app-build1")?.keys() ?? [])].sort(),
    ).toEqual(
      [...BUILD.core, ...BUILD.more].map((path) => ORIGIN + path).sort(),
    );
  });

  test("lets only the pages and the files it answers reach it, where the browser can route", async () => {
    const { listener, files } = start(BUILD);
    for (const path of [...BUILD.core, ...BUILD.more])
      files.set(
        path,
        BUILD.pages.includes(path) ? html("page") : script("file"),
      );
    const addRoutes = mock(() => Promise.resolve());
    await lifecycle(listener("install"), { addRoutes });
    expect(addRoutes).toHaveBeenCalledWith({
      condition: {
        not: {
          or: [
            { requestMode: "navigate" },
            { urlPattern: "/assets/*" },
            { urlPattern: "/vendor/p2party-*" },
            { urlPattern: "/assets/app-1.js" },
            { urlPattern: "/icon.png" },
          ],
        },
      },
      source: "network",
    });
  });

  test("does not take over when it could not keep what it needs, and leaves nothing behind", async () => {
    for (const broken of [
      new Response("gone", { status: 404 }),
      // A host that answers a missing file with its home page.
      html("the home page"),
    ]) {
      const { listener, worker, files, caches } = start(BUILD);
      for (const path of [...BUILD.core, ...BUILD.more])
        files.set(
          path,
          BUILD.pages.includes(path) ? html("page") : script("file"),
        );
      files.set("/assets/app-1.js", broken);
      await expect(lifecycle(listener("install"))).rejects.toThrow();
      expect(worker.skipWaiting).not.toHaveBeenCalled();
      expect(caches.stores.has("p2party-app-build1")).toBe(false);
    }
  });

  test("takes over although a file it would only like to have is missing", async () => {
    const { listener, worker, files, caches } = start(BUILD);
    for (const path of BUILD.core)
      files.set(
        path,
        BUILD.pages.includes(path) ? html("page") : script("file"),
      );
    files.set("/assets/later-1.js", new Response("gone", { status: 404 }));
    await lifecycle(listener("install"));
    expect(worker.skipWaiting).toHaveBeenCalledTimes(1);
    expect(
      caches.stores
        .get("p2party-app-build1")
        ?.has(ORIGIN + "/assets/later-1.js"),
    ).toBe(false);
  });

  test("asks for less where the browser asks to save data", async () => {
    const run = await ready(BUILD, true);
    expect(kept(run)?.has(ORIGIN + "/assets/later-1.js")).toBe(false);
    expect(kept(run)?.has(ORIGIN + "/r/")).toBe(true);
  });

  test("activating deletes every earlier build's copies and keeps its own", async () => {
    const run = await ready();
    await run.caches.open("p2party-app-build0");
    await run.caches.open("somebody-else");
    await lifecycle(run.listener("activate"));
    expect([...run.caches.stores.keys()].sort()).toEqual([
      "p2party-app-build1",
      "somebody-else",
    ]);
    expect(run.worker.clients.claim).toHaveBeenCalledTimes(2);
  });

  test("passes a page load on as the network answered it, and keeps a copy for when it cannot", async () => {
    const run = await ready();
    const fresh = html("a newer page");
    run.network.mockResolvedValueOnce(fresh);
    const { answered, kept: done } = answer(
      run.listener("fetch"),
      ORIGIN + "/r/",
    );
    expect(await answered).toBe(fresh);
    await done();
    expect(
      await kept(run)
        ?.get(ORIGIN + "/r/")
        ?.text(),
    ).toBe("a newer page");
  });

  test("files a page's copy under its path alone", async () => {
    const run = await ready();
    for (const url of [
      ORIGIN + "/r?room=1",
      ORIGIN + "/r/?a=b",
      ORIGIN + "/protocol",
    ]) {
      run.network.mockResolvedValueOnce(html("page of " + url));
      const { kept: done } = answer(run.listener("fetch"), url);
      await done();
    }
    expect([...(kept(run)?.keys() ?? [])]).toEqual(
      expect.arrayContaining([ORIGIN + "/r/", ORIGIN + "/protocol/"]),
    );
    expect(
      [...(kept(run)?.keys() ?? [])].some((key) => key.includes("?")),
    ).toBe(false);
  });

  test("keeps no copy of an address the site has no page at, or of an answer that is not a page", async () => {
    const run = await ready();
    const before = new Set(kept(run)?.keys());
    const asked: [string, Response][] = [
      [ORIGIN + "/made-up/", html("page")],
      [ORIGIN + "/r/#room=secret", new Response("down", { status: 503 })],
      [ORIGIN + "/protocol/", new Response("moved", { status: 404 })],
      [ORIGIN + "/r/", script("not a page")],
      [ORIGIN + "/rooms/", html("a removed route")],
    ];
    for (const [url, response] of asked) {
      run.network.mockResolvedValueOnce(response);
      const { kept: done } = answer(run.listener("fetch"), url);
      await done();
    }
    expect(new Set(kept(run)?.keys())).toEqual(before);
    expect(
      await kept(run)
        ?.get(ORIGIN + "/r/")
        ?.text(),
    ).toBe("page /r/");
  });

  test("keeps no copy of a page that was reached by a redirect", async () => {
    const run = await ready();
    const redirected = html("elsewhere");
    Object.defineProperty(redirected, "redirected", { value: true });
    run.network.mockResolvedValueOnce(redirected);
    const { kept: done } = answer(run.listener("fetch"), ORIGIN + "/protocol/");
    await done();
    expect(kept(run)?.has(ORIGIN + "/protocol/")).toBe(false);
  });

  test("opens a kept page when the device is offline, whatever follows its address", async () => {
    const run = await ready();
    run.network.mockRejectedValue(new TypeError("Failed to fetch"));
    for (const url of [
      ORIGIN + "/r/",
      ORIGIN + "/r",
      ORIGIN + "/r/?x=1",
      ORIGIN + "/",
    ]) {
      const response = await answer(run.listener("fetch"), url).answered;
      expect(response?.status).toBe(200);
      expect(await response?.text()).toContain("page /");
    }
  });

  test("tells a visitor offline that a page was never kept, as it always has", async () => {
    const run = await ready();
    run.network.mockRejectedValue(new TypeError("Failed to fetch"));
    for (const url of [ORIGIN + "/protocol/", ORIGIN + "/made-up/"]) {
      const response = await answer(run.listener("fetch"), url).answered;
      expect(response?.status).toBe(503);
    }
  });

  test("opens a kept page when the network does not answer in time", async () => {
    const run = await ready();
    run.network.mockImplementation(() => new Promise(() => undefined));
    const { answered } = answer(run.listener("fetch"), ORIGIN + "/r/");
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const wait = run.timers.find((timer) => timer.ms === 4000);
    expect(wait).toBeDefined();
    wait?.callback();
    expect(await (await answered)?.text()).toBe("page /r/");
  });

  test("does not wait on a page that was never kept", async () => {
    const run = await ready();
    run.timers.length = 0;
    const late = html("late");
    run.network.mockResolvedValueOnce(late);
    const { answered } = answer(run.listener("fetch"), ORIGIN + "/protocol/");
    expect(await answered).toBe(late);
    expect(run.timers).toHaveLength(0);
  });

  test("opens a kept page when the host is down, and passes the error on when none was kept", async () => {
    const run = await ready();
    run.network.mockResolvedValueOnce(
      new Response("bad gateway", { status: 502 }),
    );
    const down = await answer(run.listener("fetch"), ORIGIN + "/r/").answered;
    expect(await down?.text()).toBe("page /r/");
    const error = new Response("bad gateway", { status: 502 });
    run.network.mockResolvedValueOnce(error);
    expect(
      await answer(run.listener("fetch"), ORIGIN + "/protocol/").answered,
    ).toBe(error);
  });

  test("answers a file from its copy without asking the network", async () => {
    const run = await ready();
    run.network.mockClear();
    for (const path of [
      "/assets/app-1.js",
      "/assets/later-1.js",
      "/icon.png",
    ]) {
      const response = await answer(run.listener("fetch"), ORIGIN + path, {
        mode: "cors",
      }).answered;
      expect(await response?.text()).toBe("file " + path);
    }
    expect(run.network).not.toHaveBeenCalled();
  });

  test("keeps a file it was not told of the first time it is asked for it", async () => {
    const run = await ready();
    run.files.set("/assets/lazy-9.js", script("lazy"));
    const first = answer(run.listener("fetch"), ORIGIN + "/assets/lazy-9.js", {
      mode: "cors",
    });
    expect(await (await first.answered)?.text()).toBe("lazy");
    await first.kept();
    run.network.mockClear();
    const again = await answer(
      run.listener("fetch"),
      ORIGIN + "/assets/lazy-9.js",
      {
        mode: "cors",
      },
    ).answered;
    expect(await again?.text()).toBe("lazy");
    expect(run.network).not.toHaveBeenCalled();
  });

  test("does not keep a file that is missing or that the host answered with a page", async () => {
    const run = await ready();
    run.files.set("/assets/gone-1.js", new Response("nope", { status: 404 }));
    run.files.set("/assets/page-1.js", html("the home page"));
    for (const path of ["/assets/gone-1.js", "/assets/page-1.js"]) {
      const asked = answer(run.listener("fetch"), ORIGIN + path, {
        mode: "cors",
      });
      await asked.answered;
      await asked.kept();
      expect(kept(run)?.has(ORIGIN + path)).toBe(false);
    }
  });

  test("passes on the error of a file it has no copy of and the network does not answer", async () => {
    const run = await ready();
    run.network.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(
      answer(run.listener("fetch"), ORIGIN + "/assets/new-1.js", {
        mode: "cors",
      }).answered,
    ).rejects.toThrow("Failed to fetch");
  });

  test("leaves everything else to the network", async () => {
    const run = await ready();
    for (const [url, ask] of [
      [ORIGIN + "/downloads/private-group.html", { mode: "cors" }],
      [ORIGIN + "/robots.txt", { mode: "cors" }],
      [ORIGIN + "/sw.js", { mode: "same-origin" }],
      // The wallet, a request another site made, a range of a file and a post.
      [ORIGIN + "/wallet/assets/signer.js", { mode: "cors" }],
      ["https://signal.example/assets/app-1.js", { mode: "cors" }],
      [
        ORIGIN + "/assets/app-1.js",
        { mode: "cors", headers: { Range: "bytes=0-9" } },
      ],
      [ORIGIN + "/assets/app-1.js", { mode: "cors", method: "POST" }],
      [ORIGIN + "/r/", { method: "POST" }],
    ] as [string, Ask][])
      expect(answer(run.listener("fetch"), url, ask).answered).toBeUndefined();
  });
});
