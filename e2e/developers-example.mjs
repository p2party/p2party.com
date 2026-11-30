// The /developers/ page's two-browser example, run exactly as the page shows
// it: two headless Chromium browser contexts open the same file against a
// local signaling server and each receives the other's message.
//
// The CDN's script and cryptography module are answered with the vendored
// SDK's files, which are byte for byte what the CDN serves for this version,
// so the browser still checks the example's integrity attribute against them.
// Nothing else leaves the machine: any other request fails the check.
//
//   SIGNALING_URL=ws://127.0.0.1:5977/ws node e2e/developers-example.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { chromium } from "playwright";

const signaling = process.env.SIGNALING_URL;
assert(signaling, "SIGNALING_URL must name a running local signaling server");
const signalingUrl = new URL(signaling);
assert(
  ["127.0.0.1", "localhost", "[::1]"].includes(signalingUrl.hostname),
  "the example check runs against a local signaling server only",
);
const signalingPort = Number(signalingUrl.port);
assert(signalingPort > 5000 && signalingPort !== 5432);

const read = (path) => readFileSync(new URL(path, import.meta.url));
const example = read("../src/content/developers/two-browsers.html");
const releases = JSON.parse(read("../src/content/releases.json"));
const cdnBase = releases.sdk.cdn.slice(
  0,
  releases.sdk.cdn.lastIndexOf("/") + 1,
);
const assets = new Map([
  [
    "p2party.min.js",
    ["text/javascript", read("../node_modules/p2party/lib/index.min.js")],
  ],
  [
    "libcrypto.wasm",
    ["application/wasm", read("../node_modules/p2party/lib/libcrypto.wasm")],
  ],
  [
    "db.worker.js",
    ["text/javascript", read("../node_modules/p2party/lib/db.worker.js")],
  ],
]);

// The example as a file on a page of its own. Port 0 is an ephemeral port,
// which is above 5000 on every platform this runs on.
const server = createServer((request, response) => {
  response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  response.end(example);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
assert(port > 5000);
const origin = `http://127.0.0.1:${port}`;
const address = `${origin}/?server=${encodeURIComponent(signaling)}`;

const report = {
  started: new Date().toISOString(),
  address,
  served: [],
  unexpected: [],
  errors: [],
};
const browser = await chromium.launch({
  args: [
    // Headless Chromium otherwise hides host candidates behind mDNS names
    // that two contexts on one machine cannot resolve.
    "--disable-features=WebRtcHideLocalIpsWithMdns",
    // The SDK's default STUN server is production's; on loopback the host
    // candidates are enough.
    "--host-resolver-rules=MAP stun.p2party.com ~NOTFOUND",
  ],
});

/** One browser: its own storage, so its own identity. */
const open = async (label, url) => {
  const context = await browser.newContext();
  await context.route("**/*", async (route) => {
    const requested = route.request().url();
    if (requested.startsWith(origin)) return route.continue();
    const asset = requested.startsWith(cdnBase)
      ? assets.get(requested.slice(cdnBase.length))
      : undefined;
    if (asset) {
      report.served.push(`${label} ${requested}`);
      return route.fulfill({
        status: 200,
        contentType: asset[0],
        headers: { "access-control-allow-origin": "*" },
        body: asset[1],
      });
    }
    report.unexpected.push(`${label} ${requested}`);
    return route.abort();
  });
  const page = await context.newPage();
  page.on("pageerror", (error) =>
    report.errors.push(`${label}: ${error.stack ?? error.message}`),
  );
  page.on("console", (message) => {
    if (message.type() === "error")
      report.errors.push(`${label} console: ${message.text()}`);
  });
  await page.goto(url);
  return page;
};

const received = (page) =>
  page.waitForFunction(
    () => document.getElementById("received").textContent.includes("hello"),
    null,
    {
      timeout: 60_000,
    },
  );

try {
  const first = await open("A", address);
  await first.getByRole("button", { name: "Create room" }).click();
  await first.waitForFunction(() =>
    document.getElementById("invitation").textContent.includes(" / "),
  );
  const [name, words] = (await first.locator("#invitation").innerText()).split(
    " / ",
  );
  const second = await open("B", address);
  await second.getByLabel("Room name").fill(name);
  await second.getByLabel("Four-word PIN").fill(words);
  await second.getByRole("button", { name: "Join", exact: true }).click();
  await Promise.all([received(first), received(second)]);
  report.messages = {
    A: await first.locator("#received").innerText(),
    B: await second.locator("#received").innerText(),
  };
  assert.deepEqual(report.errors, [], "page errors");
  assert.deepEqual(report.unexpected, [], "requests that left the machine");
  assert(report.served.some((url) => url.endsWith("p2party.min.js")));
  report.passed = true;
} catch (error) {
  report.passed = false;
  report.failure = error instanceof Error ? error.message : String(error);
  process.exitCode = 1;
} finally {
  report.finished = new Date().toISOString();
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
  server.close();
}
