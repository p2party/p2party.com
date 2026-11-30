// Two isolated visitors use the public UI and actual independently keyed
// SQLite stores. Only the two temporary HTTPS proxies use a test certificate.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { chromium } from "playwright";

const app = new URL(process.env.APP_URL ?? "http://127.0.0.1:5379").origin;
const sdk = process.env.P2PARTY_SDK_CHECKOUT;
const storeProfiles = JSON.parse(
  await readFile(
    new URL("../vendor/blind-rendezvous/profiles.json", import.meta.url),
    "utf8",
  ),
);
const storeProfile =
  process.env.BLIND_STORE_PROFILE === "full" ? "full" : "compact";
const windowMs = Number(process.env.BLIND_STORE_WINDOW_MS ?? 500);
if (!sdk) throw Error("Set P2PARTY_SDK_CHECKOUT to the matching SDK checkout.");
const temp = await mkdtemp(join(tmpdir(), "p2party-blind-chat-"));
const children = [],
  proxies = [];
let browser;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function startStore(index, tls) {
  const reserve = http.createServer().listen(0, "127.0.0.1");
  await once(reserve, "listening");
  const port = reserve.address().port;
  await new Promise((resolve) => reserve.close(resolve));
  const proxy = https
    .createServer(tls, (request, response) => {
      const upstream = http.request(
        {
          hostname: "127.0.0.1",
          port,
          path: request.url,
          method: request.method,
          headers: request.headers,
        },
        (reply) => {
          response.writeHead(reply.statusCode, reply.headers);
          reply.pipe(response);
        },
      );
      upstream.on("error", () => {
        response.writeHead(502);
        response.end();
      });
      request.pipe(upstream);
    })
    .listen(0, "127.0.0.1");
  proxies.push(proxy);
  await once(proxy, "listening");
  const origin = "https://127.0.0.1:" + proxy.address().port;
  const child = spawn(
    "bun",
    ["run", "src/blindRendezvous/prototype/store/storeServer.ts"],
    {
      cwd: sdk,
      stdio: ["ignore", "ignore", "pipe"],
      env: {
        ...process.env,
        P2PARTY_STORE_PROTOTYPE: "1",
        P2PARTY_STORE_OPEN_ALLOCATION: "1",
        P2PARTY_STORE_PORT: String(port),
        P2PARTY_STORE_PUBLIC_ORIGIN: origin,
        P2PARTY_STORE_WINDOW_MS: String(windowMs),
        P2PARTY_STORE_DELIVERY_PROFILE: storeProfiles[storeProfile].name,
        P2PARTY_STORE_DB: join(temp, index + ".sqlite"),
        P2PARTY_STORE_KEY_FILE: join(temp, index + ".key"),
      },
    },
  );
  children.push(child);
  let errors = "";
  child.stderr.on("data", (chunk) => {
    errors = (errors + chunk).slice(-2000);
  });
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) throw Error("Store startup failed " + errors);
    if (
      await fetch("http://127.0.0.1:" + port + "/health").then(
        (r) => r.ok,
        () => false,
      )
    )
      return origin;
    await sleep(50);
  }
  throw Error("Temporary store did not listen.");
}
try {
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-subj",
      "/CN=localhost",
      "-keyout",
      join(temp, "test.key"),
      "-out",
      join(temp, "test.crt"),
    ],
    { stdio: "ignore" },
  );
  const tls = {
    key: await readFile(join(temp, "test.key")),
    cert: await readFile(join(temp, "test.crt")),
  };
  // Sequential reservation keeps both private listen ports distinct.
  const a = await startStore("a", tls),
    b = await startStore("b", tls);
  browser = await chromium.launch();
  async function visitor(width) {
    const context = await browser.newContext({
      ignoreHTTPSErrors: true,
      viewport: { width, height: 844 },
    });
    await context.grantPermissions(["local-network-access"], { origin: app });
    const page = await context.newPage();
    const requests = [];
    page.on("request", (r) => requests.push(new URL(r.url()).origin));
    return { page, requests, view: page.locator("#blind-chat") };
  }
  const host = await visitor(1120),
    guest = await visitor(390);
  await host.page.goto(app + "/session-lab/#blind-chat");
  await host.view.getByLabel("First store").fill(a);
  await host.view.getByLabel("Second store").fill(b);
  await host.view.getByText("Store settings", { exact: true }).click();
  if (storeProfile === "full")
    await host.view.getByLabel("Store profile").selectOption("full");
  await host.view
    .getByLabel("Stores’ window interval")
    .selectOption(String(windowMs));
  await host.view
    .getByRole("button", { name: "Create private invitation" })
    .click();
  const link = await host.view.getByLabel("Private invitation").inputValue();
  assert(
    new URL(link).hash.startsWith(
      storeProfile === "compact" ? "#blind-v2&" : "#blind-v1&",
    ),
  );
  await guest.page.goto(link);
  await guest.view.getByRole("button", { name: "Connect to peer" }).waitFor();
  assert.equal(new URL(guest.page.url()).hash, "#blind-chat");
  for (const visitor of [host, guest]) {
    const mb = Math.round(
      (2 * storeProfiles[storeProfile].scanBytesPerStore * 60000) /
        windowMs /
        1e6,
    );
    assert.match(
      await visitor.view.locator(".blind-endpoints").innerText(),
      new RegExp(mb + " MB per minute"),
    );
    assert(
      !visitor.requests.includes(a) && !visitor.requests.includes(b),
      "Store contacted before Connect",
    );
  }
  const start = performance.now();
  await Promise.all(
    [host, guest].map((v) =>
      v.view.getByRole("button", { name: "Connect to peer" }).click(),
    ),
  );
  try {
    await Promise.all(
      [host, guest].map((v) =>
        v.view
          .getByLabel("Message", { exact: true })
          .waitFor({ timeout: 55000 }),
      ),
    );
  } catch {
    throw Error(
      "Peer status: " +
        (await host.view.getByRole("status").innerText()) +
        " / " +
        (await guest.view.getByRole("status").innerText()),
    );
  }
  const authenticatedMs = Math.round(performance.now() - start);
  for (const [sender, recipient, text] of [
    [host, guest, "Meet at dusk"],
    [guest, host, "See you there"],
  ]) {
    await sender.view.getByLabel("Message", { exact: true }).fill(text);
    await sender.view
      .getByRole("button", { name: "Send", exact: true })
      .click();
    await recipient.view
      .getByRole("list", { name: "Conversation" })
      .getByText(text, { exact: false })
      .waitFor({ timeout: 10000 });
  }
  assert(
    await guest.page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
    "The chat overflows the mobile viewport",
  );
  await guest.view.getByRole("button", { name: "Add one minute" }).click();
  const bothMessagesMs = Math.round(performance.now() - start);
  for (const visitor of [host, guest]) {
    assert(visitor.requests.includes(a) && visitor.requests.includes(b));
    await visitor.view
      .getByRole("button", { name: /End chat|Discard invitation/ })
      .click();
    assert.equal(
      await visitor.view.getByLabel("Private invitation").count(),
      0,
    );
  }
  console.log(
    JSON.stringify({
      authenticatedMs,
      bothMessagesMs,
      stores: 2,
      peers: 2,
      storeProfile,
      windowMs,
      applicationOrigin: app,
    }),
  );
} finally {
  await browser?.close();
  for (const proxy of proxies) {
    proxy.closeAllConnections();
    proxy.close();
  }
  await Promise.all(
    children.map(async (child) => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const exited = once(child, "exit");
      child.kill("SIGTERM");
      await exited;
    }),
  );
  await rm(temp, { recursive: true, force: true });
}
