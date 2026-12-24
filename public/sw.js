// The service worker of p2party.com.
//
// Chrome offers to install a site as an app only when the site has a service
// worker that answers page loads, and this is that worker. It also lets the
// site open without a network, which is what lets two phones that share only
// a hotspot, or a wall, set up a room by hand with nothing else in between.
//
// What it keeps is the site itself: its own pages and the scripts, styles and
// files they load, and nothing a visitor types, sends, receives or is invited
// with. A room's invitation lives in the address fragment. The network
// request omits it, and each cached copy uses the page's path alone.
// A local notification uses the browser's temporary window ID as its tag.
//
// Online, a page load is answered by the network exactly as it would be
// without this worker, and its answer is kept for the next time the network
// is not there. A file whose name carries its content (everything under
// /assets/ and the self-hosted WASM) is served from the copy kept by the
// build that made it, because a name that carries its content can never mean
// different bytes. Offline, or when the network does not answer in a few
// seconds, a page load gets its kept copy, and a page that was never kept
// gets a short page that says so.
//
// scripts/buildServiceWorker.mjs fills PRECACHE below with the build's own
// list after the site is built. Without that list this file keeps nothing and
// is the plain pass-through it was before, which is what a development
// server, and the tests that do not stamp it, get. A new build has a new
// version, so its worker keeps its copies apart and deletes every earlier
// build's. The wallet (/wallet/) is a separate app and is left to the network,
// as is every request to another address. src/lib/serviceWorker.ts registers
// this file, and the uploader serves it uncached so that a change reaches
// visitors at their next visit.

// Set by scripts/buildServiceWorker.mjs, between these two comments. pages:
// every address the site serves a page at. core: what a visitor needs to open
// a room, fetched while the worker installs; the worker is not ready without
// it. more: what the rest of a room loads when it is used, fetched after it
// and skipped where the browser asks for less data.
/* precache:begin */
const PRECACHE = {
  version: "",
  pages: [],
  core: [],
  more: [],
};
/* precache:end */

const CACHE_PREFIX = "p2party-app-";
const CACHE = CACHE_PREFIX + PRECACHE.version;
const KEEPING = PRECACHE.version !== "" && PRECACHE.pages.length > 0;
const PAGES = new Set(PRECACHE.pages);
// A file that is not named by its content is kept for the build that made it.
const FILES = new Set(PRECACHE.core.filter((path) => !PAGES.has(path)));
// How long a page load waits for the network when it has a kept copy to show.
const PATIENCE_MS = 4000;

// Reloading, rather than following a link to the same address, keeps the
// address's fragment, which can be a room's invitation.
const OFFLINE_SCRIPT =
  'addEventListener("online",()=>location.reload());' +
  'document.querySelector("button").addEventListener("click",()=>location.reload());';

const OFFLINE_STYLE = `
:root{color-scheme:light dark;--ink:#09090b;--paper:#fff;--muted:#52525b}
@media (prefers-color-scheme:dark){:root{--ink:#e4e4e7;--paper:#000;--muted:#d4d4d8}}
html{background:var(--paper);color:var(--ink);font:1rem/1.5 system-ui,sans-serif}
body{display:grid;place-items:center;min-height:100svh;margin:0;padding:1.5rem}
main{max-width:30rem}
h1{margin:0 0 .75rem;font-size:clamp(2.2rem,9vw,3.25rem);font-weight:900;line-height:1;letter-spacing:-.055em}
p{margin:0 0 1.75rem;color:var(--muted)}
button{min-height:3rem;padding:.65rem 1.1rem;border:2px solid var(--ink);background:#eb5e28;color:#09090b;font:inherit;font-weight:750;box-shadow:3px 3px 0 var(--ink);cursor:pointer}
button:focus-visible{outline:2px solid #f97316;outline-offset:3px}
`;

const OFFLINE_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>Offline · p2party</title>
<style>${OFFLINE_STYLE}</style>
</head>
<body>
<main>
<h1>You’re offline</h1>
<p>p2party needs a connection to open a room. Check your network, then try again. This page tries again by itself when you are back online.</p>
<button type="button">Try again</button>
</main>
<script>${OFFLINE_SCRIPT}</script>
</body>
</html>
`;

// A response made here is not given the headers the site's host adds to its
// own, so the page carries a policy that allows only its own style and script.
const offlineResponse = async () => {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(OFFLINE_SCRIPT),
  );
  const hash = btoa(String.fromCharCode(...new Uint8Array(digest)));
  return new Response(OFFLINE_PAGE, {
    status: 503,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": [
        "default-src 'none'",
        "style-src 'unsafe-inline'",
        `script-src 'sha256-${hash}'`,
        "base-uri 'none'",
        "form-action 'none'",
        "frame-ancestors 'none'",
      ].join("; "),
    },
  });
};

const isWallet = (pathname) =>
  pathname === "/wallet" || pathname.startsWith("/wallet/");

const isHtml = (response) =>
  (response.headers.get("content-type") ?? "").includes("text/html");

// Only a plain answer is kept: not an error, not a redirect (a page loaded
// through one cannot be given to a page load again), not another site's.
const keepable = (response) =>
  response.status === 200 && response.type === "basic" && !response.redirected;

// A file the worker answers from its copy: one named by its content, one the
// build listed, and the self-hosted WASM.
const isFile = (pathname) =>
  pathname.startsWith("/assets/") ||
  pathname.startsWith("/vendor/p2party-") ||
  FILES.has(pathname);

// Where a page's copy is kept: its path, as the host serves it, and nothing
// else. Only an address the site has a page at is kept, so an address a
// visitor made up, or one that carries anything private, never is.
const pageKey = (url) => {
  const path = url.pathname.endsWith("/") ? url.pathname : url.pathname + "/";
  return PAGES.has(path) ? url.origin + path : undefined;
};

const keep = async (key, response) => {
  try {
    await (await caches.open(CACHE)).put(key, response);
  } catch {
    // A store that is full or refused leaves the site as it was without one.
  }
};

const find = async (key) => {
  try {
    return await (
      await caches.open(CACHE)
    ).match(key, { ignoreSearch: true, ignoreVary: true });
  } catch {
    return undefined;
  }
};

// The copy of one file, asked for afresh: the browser's own HTTP cache may
// hold a file of an earlier build under the same name.
const fetchNew = async (path) => {
  const response = await fetch(
    new Request(self.location.origin + path, { cache: "reload" }),
  );
  // A host that answers a missing file with a page must not leave that page
  // standing in for the file.
  if (!keepable(response) || isHtml(response) !== PAGES.has(path))
    throw new Error(
      `Unexpected answer for ${path}: ${String(response.status)} ${response.type} ${response.headers.get("content-type") ?? "no type"}`,
    );
  return response;
};

const fill = async (paths, essential) => {
  const cache = await caches.open(CACHE);
  await Promise.all(
    paths.map(async (path) => {
      try {
        await cache.put(self.location.origin + path, await fetchNew(path));
      } catch (error) {
        if (essential) throw error;
      }
    }),
  );
};

const within = (promise, ms) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Too slow")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });

// Where the browser supports routing rules, only what this worker answers
// reaches it. Elsewhere every request wakes it, and it leaves the others to
// the network.
const routeRequests = async (event) => {
  const files = KEEPING
    ? [
        { urlPattern: "/assets/*" },
        { urlPattern: "/vendor/p2party-*" },
        ...[...FILES].map((path) => ({ urlPattern: path })),
      ]
    : [];
  try {
    await event.addRoutes?.({
      condition: { not: { or: [{ requestMode: "navigate" }, ...files] } },
      source: "network",
    });
  } catch {
    // Without the rule the worker still answers only what it should.
  }
};

self.addEventListener("install", (event) => {
  // Called while the event is running, as the browser requires.
  const routed = routeRequests(event);
  event.waitUntil(
    (async () => {
      if (KEEPING) {
        try {
          await fill(PRECACHE.core, true);
          if (!self.navigator?.connection?.saveData)
            await fill(PRECACHE.more, false);
        } catch (error) {
          // A worker that could not keep what it promised does not take over.
          await caches.delete(CACHE);
          throw error;
        }
      }
      await Promise.all([routed, self.skipWaiting()]);
    })(),
  );
});

self.addEventListener("activate", (event) => {
  // Starting this worker for a page load must not delay the load: the browser
  // asks the network at the same time, and the worker passes that answer on.
  event.waitUntil(
    (async () => {
      try {
        await self.registration.navigationPreload?.enable();
      } catch {
        // Page loads still work, only without the head start.
      }
      try {
        const names = await caches.keys();
        await Promise.all(
          names
            .filter(
              (name) =>
                name.startsWith(CACHE_PREFIX) && !(KEEPING && name === CACHE),
            )
            .map((name) => caches.delete(name)),
        );
      } catch {
        // An earlier build's copies that stay are deleted by the next worker.
      }
      await self.clients.claim();
    })(),
  );
});

const page = async (event, url) => {
  const { request } = event;
  const key = KEEPING ? pageKey(url) : undefined;
  const network = (async () =>
    (await event.preloadResponse) ?? (await fetch(request)))();
  // The answer may fail while the copy is still being looked for.
  network.catch(() => undefined);
  const copy = key ? await find(key) : undefined;
  try {
    const response = copy ? await within(network, PATIENCE_MS) : await network;
    // A host that is down is not a reason to lose a page that was kept.
    if (copy && response.status >= 500) return copy;
    if (key && keepable(response) && isHtml(response))
      event.waitUntil(keep(key, response.clone()));
    return response;
  } catch {
    return copy ?? offlineResponse();
  }
};

const file = async (event, url) => {
  const key = url.origin + url.pathname;
  const copy = await find(key);
  if (copy) return copy;
  const response = await fetch(event.request);
  if (keepable(response) && !isHtml(response))
    event.waitUntil(keep(key, response.clone()));
  return response;
};

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || isWallet(url.pathname)) return;
  if (request.mode === "navigate") event.respondWith(page(event, url));
  else if (KEEPING && isFile(url.pathname) && !request.headers.has("range"))
    event.respondWith(file(event, url));
});

const ROOM_TEXT = "p2party-room-text";
const LOCAL_TAG = ROOM_TEXT + ":";
const notify = (tag) =>
  self.registration.showNotification("p2party", {
    body: "Check your room for new messages.",
    tag,
    renotify: true,
  });

const appWindow = (client) => {
  if (client?.type !== "window") return false;
  const url = new URL(client.url);
  return url.origin === self.location.origin && !isWallet(url.pathname);
};

// A local alert uses only the browser's temporary client ID. Reloading or
// closing the document retires that ID. Never copy a page's data into an alert.
self.addEventListener("message", (event) => {
  const { source } = event;
  if (!appWindow(source) || !source.id) return;
  const tag = LOCAL_TAG + source.id;
  if (event.data?.type === ROOM_TEXT) event.waitUntil(notify(tag));
  if (
    event.data?.type === "p2party-room-read" &&
    self.registration.getNotifications
  )
    event.waitUntil(
      self.registration.getNotifications({ tag }).then((alerts) => {
        for (const alert of alerts) if (alert.tag === tag) alert.close();
      }),
    );
});

// Web Push has no tab or room information. Never read a push payload.
self.addEventListener("push", (event) => {
  event.waitUntil(notify(ROOM_TEXT));
});

const openRoom = async (tag) => {
  try {
    if (tag?.startsWith(LOCAL_TAG)) {
      const client = await self.clients.get(tag.slice(LOCAL_TAG.length));
      if (appWindow(client)) {
        await client.focus();
        // Let the app switch views in place, keeping the live session.
        client.postMessage({ type: "p2party-open-room" });
        return;
      }
    } else if (!tag || tag === ROOM_TEXT) {
      // Push and older alerts can safely reuse a lone room page. With more
      // than one app tab, even a tab displaying the blog may hold a room.
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const tabs = windows.filter(appWindow);
      if (
        tabs.length === 1 &&
        ["/r", "/r/", "/r/index.html"].includes(new URL(tabs[0].url).pathname)
      ) {
        await tabs[0].focus();
        return;
      }
    }
  } catch {
    // A window can disappear between lookup and focus.
  }
  await self.clients.openWindow("/r/");
};

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(openRoom(event.notification.tag));
});
