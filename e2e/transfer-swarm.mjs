// Run with Bun. The fixture starts the real p2party-server executable and the site's /transfer route.
// SWARM_BYTES=10000000000 exercises the full three-day profile. No public hosts are contacted.
import { mkdtemp, mkdir, open, rm, symlink, writeFile } from "node:fs/promises";
import { createReadStream, rmSync } from "node:fs";
import { createHash, randomBytes, randomFillSync } from "node:crypto";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Database } from "bun:sqlite";
import { chromium } from "playwright";
import {
  CLEAR_BYTES,
  PIECE_BYTES,
  SWARM_PATH,
  decode,
  readFragment,
} from "@p2party/transfers/wire";
import assert from "node:assert/strict";
const site = resolve(dirname(fileURLToPath(import.meta.url)), ".."),
  server = process.env.SWARM_SERVER ?? resolve(site, "../p2party-server");
const dir = await mkdtemp(join(tmpdir(), "p2party-swarm-"));
const interactive = process.argv[2] === "--serve";
const bytes = Number(
  interactive
    ? 41940481
    : (process.argv[2] ?? process.env.SWARM_BYTES ?? 41940481),
);
const base = Number(process.argv[4] ?? process.env.SWARM_PORT ?? 17340);
const origin = (i) => "http://127.0.0.1:" + (base + i),
  publicSite = origin(0),
  admission = () => randomBytes(32).toString("base64url");
const children = [],
  contexts = [],
  settings = [],
  caps = [admission(), admission()],
  relayCap = admission(),
  ticketCap = admission();
const logs = new Map();
if (interactive) {
  // npm may forward the terminal's signal a second time, even during startup.
  const stop = () => {
    for (const child of children)
      if (child.exitCode === null) child.kill("SIGTERM");
    rmSync(dir, { recursive: true, force: true });
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}
const report = {
  bytes,
  fixture: "separate local processes and persistent Chromium profiles",
  phases: {},
  requests: {},
  validatorRequests: 0,
  externalRequests: 0,
};
const t = performance.now();
function phase(name) {
  report.phases[name] = Math.round(performance.now() - t);
  console.log(name, report.phases[name] + " ms");
}
function spawn(args, cwd, env = {}) {
  const proc = Bun.spawn(args, {
    cwd,
    env: { ...process.env, ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  children.push(proc);
  const buffer = [];
  for (const stream of [proc.stdout, proc.stderr])
    void (async () => {
      for await (const chunk of stream) {
        buffer.push(Buffer.from(chunk).toString());
        if (buffer.length > 15) buffer.shift();
      }
    })();
  logs.set(proc, buffer);
  return proc;
}
async function waitHttp(url, proc, valid) {
  for (let i = 0; i < 300; i++) {
    if (proc.exitCode !== null)
      throw Error("Server failed: " + logs.get(proc).join("").slice(-1100));
    try {
      const res = await fetch(url);
      if (valid(res)) return res;
      await res.body?.cancel();
    } catch {}
    await Bun.sleep(100);
  }
  throw Error("Listener failed to start " + url);
}
async function node(i, cfg) {
  const d = join(dir, "s" + i);
  await mkdir(d, { recursive: true });
  const config = {
      directory: d,
      origin: origin(i),
      clients: [publicSite],
      metricsToken: admission(),
      ...cfg,
    },
    file = join(d, "config.json");
  await writeFile(file, JSON.stringify(config), { mode: 0o600 });
  settings[i] = config;
  const proc = spawn(
    [process.execPath, "--no-env-file", "src/index.ts"],
    server,
    {
      P2PARTY_ROLES: "swarm",
      PORT: String(base + i),
      SIGNALING_BIND_HOST: "127.0.0.1",
      P2PARTY_SWARM_CONFIG: file,
    },
  );
  await waitHttp(origin(i) + "/absent", proc, (r) => r.status === 404);
  return proc;
}
async function descriptor(i, path) {
  const r = await fetch(origin(i) + SWARM_PATH + path);
  assert.equal(r.status, 200);
  return r.json();
}
async function watchPage(name) {
  const context = await chromium.launchPersistentContext(
    join(dir, "profile-" + name),
    {
      headless: true,
      args: [
        "--allow-loopback-in-peer-connection",
        "--disable-features=WebRtcHideLocalIpsWithMdns",
        "--no-default-browser-check",
        "--disk-cache-size=1000000",
      ],
    },
  );
  contexts.push(context);
  const page = context.pages()[0];
  page.setDefaultTimeout(45000);
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (!["localhost", "127.0.0.1"].includes(url.hostname)) {
      report.externalRequests++;
      return route.abort();
    }
    if (url.pathname.startsWith(SWARM_PATH)) {
      const k =
        name +
        " " +
        url.port +
        " " +
        url.pathname.slice(SWARM_PATH.length + 1).split("/")[0];
      report.requests[k] = (report.requests[k] ?? 0) + 1;
    }
    if (url.pathname.startsWith("/rpc")) report.validatorRequests++;
    return route.continue();
  });
  await context.addInitScript(() => {
    const Original = window.RTCPeerConnection;
    window.swarmTrace = [];
    window.RTCPeerConnection = class extends Original {
      constructor(opts) {
        super(opts);
        const count = (s) => s?.match(/^a=candidate:/gm)?.length ?? 0;
        for (const event of [
          "iceconnectionstatechange",
          "signalingstatechange",
          "connectionstatechange",
        ])
          this.addEventListener(event, () =>
            window.swarmTrace.push([
              event,
              this.iceConnectionState,
              this.signalingState,
              count(this.localDescription?.sdp),
              count(this.remoteDescription?.sdp),
            ]),
          );
        this.addEventListener("datachannel", ({ channel }) => {
          channel.addEventListener("open", () =>
            window.swarmTrace.push(["remote-open"]),
          );
        });
      }
    };
  });
  page.on("pageerror", (error) =>
    console.warn(name, "page error", error.message.slice(0, 200)),
  );
  return { context, page };
}
let pilot;
function status(page) {
  return page.locator("main [role=status]");
}
async function waitStatus(page, target, timeout = 180000) {
  await page.waitForFunction(
    (target) => {
      const text =
        document.querySelector("main [role=status]")?.textContent ?? "";
      if (text === target) return true;
      if (
        /failed|invalid|unavailable|incorrect|quota|expired|mismatch|memory|error|unable|exceed|requires|disallowed|unsupported|undefined|null|not a|can't|couldn't|out of bounds|no verified|load failed/i.test(
          text,
        )
      )
        throw Error(text);
      return false;
    },
    target,
    { timeout },
  );
}
async function limits(page) {
  const details = page.locator("main details");
  await details.locator("summary").click();
  for (const label of ["Upload MiB/s", "Download MiB/s"])
    await page.getByLabel(label).fill("512");
  await page.getByLabel("Concurrent pieces").fill("3");
}
async function scalar(page, label) {
  return Number(
    await page
      .getByLabel(label, { exact: true })
      .textContent()
      .catch(() => 0),
  );
}
function state(i, sql, ...args) {
  const db = new Database(join(dir, "s" + i, "swarm.sqlite"), {
    readonly: true,
  });
  try {
    return db.query(sql).all(...args);
  } finally {
    db.close();
  }
}
try {
  assert(
    Number.isSafeInteger(bytes) && bytes >= 10 * CLEAR_BYTES && bytes <= 1e10,
  );
  const input = join(dir, "private-fixture.bin");
  if (!interactive) {
    const fd = await open(input, "wx");
    const hash = createHash("sha512");
    const buffer = Buffer.alloc(4 * 1024 * 1024);
    for (let n = 0; n < bytes;) {
      const v = buffer.subarray(0, Math.min(buffer.length, bytes - n));
      randomFillSync(v);
      hash.update(v);
      await fd.writeFile(v);
      n += v.length;
    }
    await fd.close();
    report.expectedSHA512 = hash.digest("hex");
    phase("sourceGenerated");
  }
  await Promise.all(
    [1, 2].map((i) =>
      node(i, {
        storage: {
          admission: caps[i - 1],
          storageBytes: 12e9,
          slots: 32,
          uploadBytesPerSecond: 1024 ** 3,
          downloadBytesPerSecond: 1024 ** 3,
        },
      }),
    ),
  );
  await node(3, {
    issuer: { admission: ticketCap, ticketsPerHour: 10000 },
  });
  const policy = {
    issuer: origin(3),
    origin: origin(4),
    key: (await descriptor(3, "/issuer-key")).key,
  };
  await node(4, { mailbox: policy });
  await node(5, { gateway: { targets: [1, 2, 4].map(origin) } });
  const gateway = {
    gateway: origin(5),
    key: (await descriptor(5, "/gateway-key")).key,
  };
  await node(8, { gateway: { targets: [origin(5)] } });
  const middle = {
    gateway: origin(8),
    key: (await descriptor(8, "/gateway-key")).key,
  };
  const forwardCfg = {
    admission: relayCap,
    targets: { route: origin(8) },
    grantBytes: 96 * 1024 * 1024,
    hourlyBytes: 300e9,
    grantSeconds: 45,
    slots: 64,
    bytesPerSecond: 1024 ** 3,
  };
  const forwarders = await Promise.all(
    [6, 7].map((i) => node(i, { forward: forwardCfg })),
  );
  pilot = {
    operators: await Promise.all(
      [1, 2].map(async (i) => ({
        origin: origin(i),
        key: (await descriptor(i, "/operator")).key,
      })),
    ),
    routes: [6, 7].map((i) => ({
      forwarder: { origin: origin(i), admission: relayCap, alias: "route" },
      hops: [middle, gateway],
    })),
    introductions: { policy, admission: ticketCap },
  };
  // Serve the product build from an isolated directory. Closing or reloading a peer
  // must not replace its dependencies, including when another lab runs in parallel.
  const webDir = join(dir, "web"),
    ssrDir = join(dir, "ssr");
  await symlink(join(site, "node_modules"), join(dir, "node_modules"), "dir");
  async function build(args) {
    const job = spawn(args, site);
    if ((await job.exited) !== 0)
      throw Error("Site build failed: " + logs.get(job).join("").slice(-2200));
  }
  await Promise.all([
    build([
      process.execPath,
      "run",
      "vite",
      "build",
      "--bypass-lock",
      "--outDir",
      webDir,
    ]),
    build([
      process.execPath,
      "run",
      "vite",
      "build",
      "--bypass-lock",
      "--ssr",
      "src/entry-server.tsx",
      "--outDir",
      ssrDir,
    ]),
  ]);
  await build([
    "node",
    "scripts/prerender.mjs",
    "--dist",
    webDir,
    "--ssr",
    ssrDir,
  ]);
  await writeFile(join(webDir, "swarm-config.json"), JSON.stringify(pilot), {
    mode: 0o600,
  });
  const web = spawn(
    [
      "python3",
      "-m",
      "http.server",
      String(base),
      "--bind",
      "127.0.0.1",
      "--directory",
      webDir,
    ],
    site,
  );
  await waitHttp(publicSite + "/transfer/", web, (r) => r.ok);
  phase("servicesReady");
  if (interactive) {
    const capabilities = join(dir, "upload-capabilities.json");
    await writeFile(capabilities, JSON.stringify(caps), { mode: 0o600 });
    console.log(
      "Open " +
        publicSite +
        "/transfer/ · local upload capabilities in " +
        capabilities,
    );
    const exit = await web.exited;
    if (exit !== 0)
      throw Error("The demo web server exited with status " + exit);
  } else {
    const sender = await watchPage("sender");
    await sender.page.goto(publicSite + "/transfer/");
    await limits(sender.page);
    await sender.page.getByLabel("File", { exact: true }).setInputFiles(input);
    assert.equal(
      await sender.page
        .getByRole("button", { name: "Create transfer" })
        .isEnabled(),
      false,
    );
    await sender.page.getByLabel("Expected recipients").fill("3");
    report.expectedRecipients = 3;
    for (let i = 0; i < 2; i++)
      await sender.page
        .getByLabel("Operator " + (i + 1) + " upload capability")
        .fill(caps[i]);
    await sender.page.getByRole("button", { name: "Create transfer" }).click();
    await waitStatus(
      sender.page,
      "Two signed custody receipts verified",
      2400000,
    );
    const link = await sender.page
        .getByLabel("Pickup link", { exact: true })
        .inputValue(),
      help = await sender.page.getByLabel("Blind helper link").inputValue();
    const inv = readFragment(new URL(link).hash),
      helperInv = readFragment(new URL(help).hash);
    assert(!("key" in helperInv));
    assert(!help.includes(inv.key));
    assert(!help.includes("private-fixture.bin"));
    report.receipts = inv.receipts.map(({ slot, bytes, start, expires }) => ({
      slot,
      bytes,
      retentionHours: (expires - start) / 3600000,
    }));
    report.helperPieceBudget = JSON.parse(
      state(1, "SELECT json FROM manifests")[0].json,
    ).helperPlan.pieces;
    const custody = [1, 2].map((i) =>
      state(i, "SELECT n,label FROM pieces ORDER BY n"),
    );
    assert.equal(custody[0].length, Math.ceil(bytes / CLEAR_BYTES));
    assert(
      custody[0].every(
        ({ n, label }, i) =>
          custody[1][i].n === n && custody[1][i].label !== label,
      ),
    );
    for (const i of [1, 2]) {
      const data = JSON.stringify(
        state(i, "SELECT json,receipt FROM manifests"),
      );
      assert(!data.includes(inv.key));
      assert(!data.includes("private-fixture.bin"));
    }
    await sender.context.close();
    phase("senderClosed");
    const helper = await watchPage("helper");
    await helper.page.goto(help);
    await limits(helper.page);
    await helper.page.getByLabel("Cache MiB").fill("32");
    await helper.page
      .getByRole("button", { name: "Volunteer while this tab is open" })
      .click();
    await waitStatus(helper.page, "Serving verified pieces");
    report.helperAssignedPieces = [1, 2].map(
      (i) => state(i, "SELECT COUNT(*) AS n FROM helper_pieces")[0].n,
    );
    assert(
      report.helperAssignedPieces.reduce((a, b) => a + b, 0) <=
        report.helperPieceBudget,
    );
    phase("blindHelperReady");
    const recipient = await watchPage("recipient");
    await recipient.page.goto(link);
    await limits(recipient.page);
    await recipient.page
      .getByRole("button", { name: "Download or resume" })
      .click();
    await recipient.page.waitForFunction(
      () =>
        Number(
          document.querySelector('output[aria-label="browser bytes"]')
            ?.textContent,
        ) > 0,
      null,
      { timeout: 45000 },
    );
    const firstBrowser = await scalar(recipient.page, "browser bytes");
    report.preCutBrowserBytes = firstBrowser;
    const metrics = async (i) =>
      (
        await fetch(origin(i) + SWARM_PATH + "/metrics", {
          headers: { authorization: "Bearer " + settings[i].metricsToken },
        })
      ).json();
    report.primaryRelay = (await metrics(6)).forwarded;
    forwarders[0].kill("SIGTERM");
    await forwarders[0].exited;
    phase("firstRelayStopped");
    await recipient.page.reload();
    await limits(recipient.page);
    await recipient.page
      .getByRole("button", { name: "Download or resume" })
      .click();
    await waitStatus(recipient.page, "File verified", 2400000);
    report.completionBytes = await scalar(recipient.page, "Verified bytes");
    for (const label of ["browser", "operator-0", "operator-1"]) {
      const el = recipient.page.getByLabel(label + " bytes", { exact: true });
      report[label] = (await el.count()) ? Number(await el.textContent()) : 0;
    }
    report.resumedFromDiskBytes = await scalar(recipient.page, "resumed bytes");
    assert(report.resumedFromDiskBytes > 0);
    report.storageOperators = await Promise.all(
      [1, 2].map(async (i) => (await metrics(i)).storage),
    );
    report.secondaryRelay = (await metrics(7)).forwarded;
    // The helper publishes its RTC byte count twice a second. Wait for the
    // last measured delivery to reach its UI before recording its total.
    report.recipientVerifiedBrowserBytes =
      report.preCutBrowserBytes + report.browser;
    await helper.page.waitForFunction(
      (minimum) =>
        Number(
          document.querySelector('output[aria-label="browser bytes"]')
            ?.textContent,
        ) >= minimum,
      report.recipientVerifiedBrowserBytes,
      { timeout: 10000 },
    );
    report.helperSentBytes = await scalar(helper.page, "browser bytes");
    assert.equal(report.completionBytes, bytes);
    assert(report.helperSentBytes > 0);
    phase("pickupComplete");
    // Exercise the product's Save action, writing to an actual OPFS File through its normal streaming sink.
    await recipient.page.evaluate(() => {
      window.showSaveFilePicker = async () =>
        (await navigator.storage.getDirectory()).getFileHandle("test-export", {
          create: true,
        });
    });
    await recipient.page
      .getByRole("button", { name: "Save private-fixture.bin" })
      .click();
    await waitStatus(recipient.page, "File saved", 900000);
    report.resumeCacheRemoved = await recipient.page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      for await (const name of root.keys())
        if (name.startsWith("p2party-pickup-")) return false;
      return true;
    });
    assert(report.resumeCacheRemoved);
    const exportSize = await recipient.page.evaluate(async () => {
      const handle = await (
        await navigator.storage.getDirectory()
      ).getFileHandle("test-export");
      return (await handle.getFile()).size;
    });
    assert.equal(exportSize, bytes);
    const downloaded = recipient.page.waitForEvent("download", {
      timeout: 300000,
    });
    await recipient.page.evaluate(async () => {
      const entry = await (
        await navigator.storage.getDirectory()
      ).getFileHandle("test-export");
      const file = await entry.getFile(),
        link = document.createElement("a");
      link.href = URL.createObjectURL(file);
      link.download = "verified-result.bin";
      document.body.append(link);
      link.click();
      link.remove();
    });
    const result = await downloaded;
    const file = await result.path();
    assert(file, await result.failure());
    const outputHash = createHash("sha512");
    let exportBytes = 0;
    for await (const data of createReadStream(file)) {
      outputHash.update(data);
      exportBytes += data.length;
    }
    const verified = outputHash.digest("hex");
    assert.equal(exportBytes, bytes);
    assert.equal(verified, report.expectedSHA512);
    report.outputSHA512 = verified;
    report.grantsIssued = [6, 7].map(
      (i) =>
        state(i, "SELECT sum(total) n FROM budgets WHERE kind='grants'")[0].n /
        forwardCfg.grantBytes,
    );
    report.blindRedemptions = state(4, "SELECT COUNT(*) n FROM spent")[0].n;
    assert(report.grantsIssued.every((n) => n > 0));
    assert(report.blindRedemptions >= 3);
    assert.equal(report.validatorRequests, 0);
    phase("independentDigestVerified");
    console.log(JSON.stringify(report, null, 2));
    if (process.argv[3] || process.env.SWARM_REPORT)
      await writeFile(
        process.argv[3] ?? process.env.SWARM_REPORT,
        JSON.stringify(report, null, 2) + "\n",
      );
  }
} catch (e) {
  for (const context of contexts)
    for (const page of context.pages()) {
      try {
        console.error(
          "Page status",
          await status(page).textContent({ timeout: 800 }),
          JSON.stringify(await page.evaluate(() => window.swarmTrace)),
        );
      } catch {}
    }
  throw e;
} finally {
  await Promise.allSettled(contexts.map((c) => c.close()));
  for (const child of children) child.kill("SIGTERM");
  await Promise.allSettled(children.map((c) => c.exited));
  await rm(dir, { recursive: true, force: true });
}
