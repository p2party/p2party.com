// Every peer-hosted room before the current format retired with no
// compatibility reader. Opening one of their links on the website or in the saved client
// shows the older-format notice and makes no network request beyond the
// static page: no fetch to a service, no WebSocket and no peer connection.
//
// npm run build && npx vite preview --port 5379 --strictPort
// APP_URL=http://127.0.0.1:5379 node e2e/retired-group-links.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const origin = new URL(process.env.APP_URL ?? "http://127.0.0.1:5379").origin;
const offline = new URL("../dist/downloads/private-group.html", import.meta.url)
  .href;
const retired = [
  "#p2party-private-group-v5." + "A".repeat(64),
  "#p2party-group-blind-v3." + "B".repeat(64),
  "#p2party-private-group-v3.retired",
];
const notice = "This invitation uses an older room format";

function staticRequest(url) {
  return (
    // The room page's SDK starts its worker from a Blob of its own code.
    url.protocol === "blob:" ||
    (url.protocol === "file:" && url.href.startsWith(offline.split("#")[0])) ||
    (url.origin === origin &&
      !url.search &&
      (url.pathname === "/" ||
        /\.(?:css|m?js|wasm|woff2?|ttf|svg|png|ico|webp|jpe?g|webmanifest|json)$/i.test(
          url.pathname,
        )))
  );
}

const browser = await chromium.launch();
const results = [];
try {
  for (const [where, base] of [
    ["website", origin + "/"],
    ["saved client", offline],
  ])
    for (const fragment of retired) {
      const context = await browser.newContext({ serviceWorkers: "block" });
      const requests = [];
      context.on("request", (r) => requests.push(new URL(r.url())));
      await context.addInitScript(() => {
        window.__connections = 0;
        window.__sockets = 0;
        const Peer = window.RTCPeerConnection;
        window.RTCPeerConnection = class extends Peer {
          constructor(...args) {
            super(...args);
            window.__connections++;
          }
        };
        const Socket = window.WebSocket;
        window.WebSocket = class extends Socket {
          constructor(...args) {
            super(...args);
            window.__sockets++;
          }
        };
      });
      const page = await context.newPage();
      await page.goto(base + fragment);
      await page
        .getByRole("heading", { name: notice, exact: true })
        .waitFor({ timeout: 15000 });
      // The website shows it on the room page, with the link out of the
      // address.
      if (where === "website") assert.equal(page.url(), origin + "/r/");
      // Leave time for anything the notice could have started.
      await page.waitForTimeout(1500);
      const opened = await page.evaluate(() => ({
        connections: window.__connections,
        sockets: window.__sockets,
      }));
      const network = requests.filter((url) => !staticRequest(url));
      assert.deepEqual(opened, { connections: 0, sockets: 0 });
      assert.deepEqual(
        network.map((url) => url.href),
        [],
        `${where} made a network request for ${fragment}`,
      );
      results.push({
        where,
        prefix: fragment.split(".")[0],
        staticRequests: requests.length,
        networkRequests: 0,
      });
      await context.close();
    }
} finally {
  await browser.close();
}
console.log(JSON.stringify(results, null, 2));
