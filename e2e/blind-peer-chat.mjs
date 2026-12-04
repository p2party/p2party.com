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
import { chromium, firefox, webkit } from "playwright";
const engineName = process.env.BROWSER ?? "chromium";
const guestEngine = process.env.BLIND_GUEST_BROWSER ?? engineName;
const engines = { chromium, firefox, webkit };
assert(engines[engineName] && engines[guestEngine]);
const joinDelay = Number(process.env.BLIND_JOIN_DELAY_MS ?? 3000);
assert(Number.isInteger(joinDelay) && joinDelay >= 0 && joinDelay <= 20000);

const app = new URL(process.env.APP_URL ?? "http://127.0.0.1:5379").origin;
const sdk = process.env.P2PARTY_SDK_CHECKOUT;
const storeProfiles = JSON.parse(
  await readFile(
    new URL("../vendor/blind-rendezvous/profiles.json", import.meta.url),
    "utf8",
  ),
);
const fixture = process.env.BLIND_FIXTURE ?? "compatible";
assert(["compatible", "retired", "mismatch"].includes(fixture));
const windowMs = Number(process.env.BLIND_STORE_WINDOW_MS ?? 500);
const storeRttMs = Number(process.env.BLIND_STORE_RTT_MS ?? 0);
assert(
  Number.isSafeInteger(storeRttMs) && storeRttMs >= 0 && storeRttMs <= 2000,
);
if (!sdk) throw Error("Set P2PARTY_SDK_CHECKOUT to the matching SDK checkout.");
const temp = await mkdtemp(join(tmpdir(), "p2party-blind-chat-"));
const children = [],
  proxies = [];
const browsers = new Map();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function startStore(index, tls) {
  const reserve = http.createServer().listen(0, "127.0.0.1");
  await once(reserve, "listening");
  const port = reserve.address().port;
  await new Promise((resolve) => reserve.close(resolve));
  const proxy = https
    .createServer(tls, async (request, response) => {
      if (storeRttMs) await sleep(storeRttMs / 2);
      const upstream = http.request(
        {
          hostname: "127.0.0.1",
          port,
          path: request.url,
          method: request.method,
          headers: request.headers,
        },
        async (reply) => {
          if (storeRttMs) await sleep(storeRttMs / 2);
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
        P2PARTY_STORE_WINDOW_MS: String(
          index === "b" && fixture === "mismatch"
            ? windowMs === 1000
              ? 500
              : 1000
            : windowMs,
        ),
        P2PARTY_STORE_DELIVERY_PROFILE:
          index === "b" && fixture === "retired"
            ? "experimental-early-read-v1"
            : storeProfiles.compact.name,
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
  async function visitor(width, name) {
    if (!browsers.has(name)) browsers.set(name, await engines[name].launch());
    const context = await browsers.get(name).newContext({
      ignoreHTTPSErrors: true,
      viewport: { width, height: 844 },
    });
    if (name === "chromium")
      await context.grantPermissions(["local-network-access"], { origin: app });
    const page = await context.newPage();
    const requests = [];
    const networkErrors = [];
    page.on("pageerror", (e) => networkErrors.push(e.name + ": " + e.message));
    page.on("requestfailed", (r) => {
      const url = new URL(r.url());
      networkErrors.push(
        url.origin + url.pathname + " " + r.failure()?.errorText,
      );
    });
    page.on("response", (r) => {
      if (r.status() >= 400) {
        const url = new URL(r.url());
        networkErrors.push(url.origin + url.pathname + " HTTP " + r.status());
      }
    });
    const signaling = [];
    const recordSignaling = (url) => {
      if (
        url.hostname === "signaling.p2party.com" ||
        url.pathname.startsWith("/rpc/")
      )
        signaling.push(url.origin);
    };
    page.on("websocket", (socket) => recordSignaling(new URL(socket.url())));
    page.on("request", (r) => {
      const url = new URL(r.url());
      recordSignaling(url);
      if ([a, b].includes(url.origin))
        requests.push({
          origin: url.origin,
          path: url.pathname,
          method: r.method(),
          search: url.search,
        });
    });
    return {
      page,
      requests,
      signaling,
      networkErrors,
      view: page.locator("#blind-chat"),
    };
  }
  const host = await visitor(1120, engineName),
    guest = await visitor(390, guestEngine);
  await host.page.goto(app);
  await host.page
    .getByRole("button", { name: "Create a room", exact: true })
    .click();
  const dialog = host.page.getByRole("dialog");
  assert.match(
    await dialog.getByLabel("Two-word room name").inputValue(),
    /\S+ \S+/u,
  );
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await host.page
    .getByRole("link", { name: /How browsers find each other/ })
    .click();
  await host.page
    .getByRole("link", { name: "Open blind chat", exact: true })
    .click();
  await host.view.waitFor();
  assert.equal(new URL(host.page.url()).pathname, "/blind-chat/");
  assert.equal(await host.view.getByRole("combobox").count(), 0);
  await host.view.getByText("Use your own servers", { exact: true }).click();
  await host.view.getByLabel("First store").fill(a);
  await host.view.getByLabel("Second store").fill(b);
  assert.deepEqual(host.requests, []);
  await host.view
    .getByRole("button", { name: "Verify servers and create link" })
    .click();
  function checkDiscoveryRequests() {
    assert.deepEqual(host.requests.map((r) => r.origin).sort(), [a, b].sort());
    for (const r of host.requests) {
      assert.equal(r.path, "/.well-known/p2party-store/prototype-v2");
      assert.equal(r.method, "GET");
      assert.equal(r.search, "");
    }
  }
  if (fixture !== "compatible") {
    await host.view
      .getByRole("status")
      .filter({ hasText: "cannot work together" })
      .waitFor();
    assert.equal(await host.view.getByLabel("Private invitation").count(), 0);
    checkDiscoveryRequests();
    console.log(JSON.stringify({ fixture, incompatiblePairRejected: true }));
  } else {
    const invitationInput = host.view.getByLabel("Private invitation");
    try {
      await invitationInput.waitFor({ timeout: 12000 });
    } catch (error) {
      throw new Error(
        "Invitation setup: " +
          (await host.view.getByRole("status").last().innerText()) +
          ". " +
          JSON.stringify(host.networkErrors) +
          "; store methods: " +
          host.requests.map((r) => r.method).join(", "),
        { cause: error },
      );
    }
    const link = await invitationInput.inputValue();
    const invitation = new URL(link);
    assert.equal(invitation.pathname, "/blind-chat/");
    assert.equal(invitation.search, "");
    assert(invitation.hash.startsWith("#blind-v4&"));
    checkDiscoveryRequests();
    await guest.page.goto(
      app + "/session-lab/" + invitation.hash.replace("#blind-v4", "#blind-v1"),
    );
    await guest.view
      .getByRole("status")
      .filter({ hasText: "retired store format" })
      .waitFor();
    assert.equal(new URL(guest.page.url()).pathname, "/blind-chat/");
    assert.equal(new URL(guest.page.url()).hash, "");
    assert.deepEqual(guest.requests, []);
    await guest.page.goto(link);
    await guest.view.getByRole("button", { name: "Connect to peer" }).waitFor();
    assert.equal(new URL(guest.page.url()).hash, "");
    assert.equal(await guest.view.getByLabel("First store").count(), 0);
    assert.equal(await guest.view.getByLabel("Private invitation").count(), 0);
    for (const visitor of [host, guest]) {
      const mb = Math.round(
        (2 * storeProfiles.compact.scanBytesPerStore * 60000) / windowMs / 1e6,
      );
      assert.match(
        await visitor.view.locator(".blind-endpoints").innerText(),
        new RegExp(mb + " MB per minute"),
      );
    }
    assert.deepEqual(
      guest.requests,
      [],
      "Opening a private link contacted a store",
    );
    const start = performance.now();
    const [early, late] =
      process.env.BLIND_GUEST_FIRST === "1" ? [guest, host] : [host, guest];
    const connect = (v) =>
      v.view.getByRole("button", { name: "Connect to peer" }).click();
    await Promise.all([
      connect(early),
      sleep(joinDelay).then(() => connect(late)),
    ]);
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
          (await host.view.getByRole("status").last().innerText()) +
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
    const bothMessagesMs = Math.round(performance.now() - start);
    for (const visitor of [host, guest]) {
      assert.deepEqual(
        visitor.signaling,
        [],
        "Blind chat contacted named signaling or the ledger",
      );
      assert(
        [a, b].every((origin) =>
          visitor.requests.some(
            (r) => r.origin === origin && r.method === "POST",
          ),
        ),
      );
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
        hostEngine: engineName,
        guestEngine,
        joinDelay,
        guestFirst: process.env.BLIND_GUEST_FIRST === "1",
        authenticatedMs,
        bothMessagesMs,
        stores: 2,
        peers: 2,
        storeProfile: "compact",
        windowMs,
        applicationOrigin: app,
        storeRttMs,
      }),
    );
  }
} finally {
  await Promise.all([...browsers.values()].map((browser) => browser.close()));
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
