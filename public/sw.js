// The service worker of p2party.com.
//
// Chrome offers to install a site as an app only when the site has a service
// worker that answers page loads, and this is that worker. It keeps no cache,
// stores nothing and logs nothing: every page, script and file comes from the
// network exactly as it would without it. The one thing it adds is a short
// page for a page load that fails because the device is offline, where the
// browser would show its own error.
//
// The wallet (/wallet/) is a separate app and is left to the network, as is
// every request that is not a page load. src/lib/serviceWorker.ts registers
// this file, and the uploader serves it uncached so that a change reaches
// visitors at their next visit.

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

const isWallet = (url) => {
  const { pathname } = new URL(url);
  return pathname === "/wallet" || pathname.startsWith("/wallet/");
};

// Where the browser supports routing rules, only page loads reach this worker.
// Elsewhere every request wakes it, and it answers none of them.
const routeOnlyPageLoads = async (event) => {
  try {
    await event.addRoutes?.({
      condition: { not: { requestMode: "navigate" } },
      source: "network",
    });
  } catch {
    // Without the rule the worker still answers only page loads.
  }
};

self.addEventListener("install", (event) => {
  // Nothing is cached, so a new worker has no earlier one's work to wait for.
  event.waitUntil(Promise.all([self.skipWaiting(), routeOnlyPageLoads(event)]));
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
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.mode !== "navigate" || isWallet(request.url)) return;
  event.respondWith(
    (async () => {
      try {
        return (await event.preloadResponse) ?? (await fetch(request));
      } catch {
        return offlineResponse();
      }
    })(),
  );
});
