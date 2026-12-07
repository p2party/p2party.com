// The developers page's two-browser example, run as a reader would run it:
// built by Vite from the file, opened in two browsers, which then exchange
// "hello" through a room made with words and a PIN.
//
//   DIRECTORY='{"instances":[…]}' node e2e/developers-example.mjs
//
// DIRECTORY is the signed directory's signal-role instances, as
// scripts/serverDirectory.mjs --local prints them for local servers
// (e2e/one-room-stack.sh passes its own). The example is filled from it as
// the page fills it from the bundled directory. Without DIRECTORY it runs
// against our public signaling server. Local servers bind above port 5000.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { build } from "vite";
import { fillTwoBrowserExample } from "../src/lib/twoBrowserExample.ts";

const site = join(dirname(fileURLToPath(import.meta.url)), "..");
const directory = JSON.parse(
  process.env.DIRECTORY ??
    readFileSync(join(site, "src/content/server-directory.json"), "utf8"),
);
const shots = process.env.SHOTS;

// Under the site, so `@p2party/rooms` and the ledger client resolve from its
// node_modules as they would from a reader's folder after `npm install`.
const work = join(site, "node_modules", ".cache", "developers-example");
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
writeFileSync(
  join(work, "index.html"),
  fillTwoBrowserExample(
    readFileSync(
      join(site, "src/content/developers/two-browsers.html"),
      "utf8",
    ),
    directory.instances,
  ),
);
await build({
  root: work,
  configFile: false,
  logLevel: "warn",
  build: { outDir: join(work, "dist"), emptyOutDir: true },
});

const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".wasm": "application/wasm",
  ".css": "text/css",
};
const server = createServer((request, response) => {
  const path = new URL(request.url, "http://localhost").pathname;
  const file = join(work, "dist", path === "/" ? "index.html" : path);
  try {
    const body = readFileSync(file);
    response.writeHead(200, {
      "content-type": types[extname(file)] ?? "application/octet-stream",
    });
    response.end(body);
  } catch {
    response.writeHead(404).end();
  }
});
const port = await new Promise((resolve) => {
  const tryPort = (candidate) =>
    server
      .once("error", () => tryPort(candidate + 1))
      .listen(candidate, "127.0.0.1", () => resolve(candidate));
  tryPort(5000 + Math.floor(Math.random() * 20000) + 1);
});
const page = `http://127.0.0.1:${port}/`;

// Both browsers run on this machine: as in e2e/one-room.mjs, Chromium may
// connect them over loopback and show its host addresses.
const browser = await chromium.launch({
  args: [
    "--no-proxy-server",
    "--allow-loopback-in-peer-connection",
    "--disable-features=WebRtcHideLocalIpsWithMdns",
  ],
});
try {
  const open = async (label) => {
    const tab = await (await browser.newContext()).newPage();
    tab.on("pageerror", (error) => console.error(label, "page error:", error));
    tab.on("console", (message) => {
      if (message.type() === "error" || process.env.DEBUG)
        console.error(label, message.type(), message.text());
    });
    await tab.goto(page);
    return tab;
  };
  const first = await open("first");
  const second = await open("second");
  const started = Date.now();
  await first.getByRole("button", { name: "Create room" }).click();
  const invitation = first.locator("#invitation");
  await invitation.filter({ hasText: " / " }).waitFor({ timeout: 60_000 });
  const [name, pin] = (await invitation.textContent()).split(" / ");
  await second.getByLabel("Room words").fill(name);
  await second.getByLabel("PIN").fill(pin);
  await second.getByRole("button", { name: "Join" }).click();
  for (const tab of [first, second])
    await tab
      .locator("#received")
      .filter({ hasText: "hello" })
      .waitFor({ timeout: 90_000 });
  if (shots)
    await second.screenshot({ path: join(shots, "developers-example.png") });
  assert.match(await first.locator("#received").textContent(), /hello/u);
  console.log(
    `ok developers example: both browsers said hello in ${Date.now() - started} ms`,
  );
} finally {
  await browser.close();
  server.close();
}
