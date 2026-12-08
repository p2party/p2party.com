// Physical Safari as an opted-in, keyless piece holder. Storage bootstrap and SDP travel over
// the USB test driver. The selected WebRTC connection carries the measured 2 MiB response.
import { build } from "esbuild";
import { chromium } from "playwright";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import {
  upload,
  SWARM_PATH,
  CLEAR_BYTES,
  PIECE_BYTES,
  encode,
  countFor,
} from "@p2party/transfers";
const site = resolve(dirname(fileURLToPath(import.meta.url)), ".."),
  server = process.env.SWARM_SERVER ?? resolve(site, "../p2party-server");
const { openSwarm } = await import(join(server, "src/swarm/role.ts"));
const { base, session } = JSON.parse(
  await readFile(
    process.env.SWARM_SAFARI_SESSION ??
      "/private/tmp/p2party-swarm-iphone-session",
    "utf8",
  ),
);
async function wd(method, path, value) {
  const res = await fetch(base + "/session/" + session + path, {
    method,
    headers: { "content-type": "application/json" },
    body: value === undefined ? undefined : JSON.stringify(value),
  });
  const msg = await res.json();
  if (!res.ok) throw Error(msg.value.message);
  return msg.value;
}
const execute = (script, ...args) =>
  wd("POST", "/execute/sync", { script, args });
const wait = async (test, ms = 20000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const result = await test();
    if (result) return result;
    await Bun.sleep(200);
  }
  throw Error("Physical Safari timed out");
};
const t = performance.now(),
  dir = await mkdtemp(join(tmpdir(), "p2party-swarm-phone-")),
  roles = [],
  web = [],
  origin = (i) => "http://127.0.0.1:" + (17860 + i),
  cap = () => randomBytes(32).toString("base64url");
const report = {
  device: "physical iPhone",
  browser: "Safari",
  bootstrap: "USB WebDriver supplied the scoped operator responses and the SDP",
  data: "WebRTC",
  senderOffline: true,
};
let context;
// The phone chooses its own claim capability. Forward only its scoped transfer requests over USB.
async function pumpHelperRequests() {
  const queue = await execute("return window.helperRequests?.splice(0) ?? [];");
  for (const { id, url, method, authorization, body } of queue) {
    const target = new URL(url);
    const slot = [origin(1), origin(2)].indexOf(target.origin);
    assert(slot >= 0);
    assert(target.pathname.startsWith(SWARM_PATH + "/"));
    const response = await roles[slot].fetch(
      new Request(url, {
        method,
        headers: { authorization },
        body: method === "PUT" ? body : undefined,
      }),
    );
    const payload = encode(new Uint8Array(await response.arrayBuffer()));
    await execute(
      "window.replyToHelper(...arguments);return true;",
      id,
      response.status,
      payload,
    );
  }
}
try {
  const bundle = (
    await build({
      stdin: {
        contents: `export {swarmPeer,cachePieces,pickup} from '@p2party/transfers';export {setWasmSourceUrl} from '@p2party/crypto';export {encode,decode} from '@p2party/transfers/wire';export {selectedIcePair} from '@p2party/net';`,
        resolveDir: site,
      },
      bundle: true,
      format: "iife",
      globalName: "swarmLab",
      write: false,
      minify: true,
      logLevel: "silent",
    })
  ).outputFiles[0].text;
  const hosts = [];
  for (const i of [1, 2]) {
    const admission = cap(),
      role = await openSwarm({
        origin: origin(i),
        directory: join(dir, "s" + i),
        clients: [origin(0)],
        storage: {
          admission,
          storageBytes: 8 * PIECE_BYTES,
          slots: 8,
          uploadBytesPerSecond: 1e9,
          downloadBytesPerSecond: 1e9,
        },
      });
    roles.push(role);
    web.push(
      Bun.serve({
        hostname: "127.0.0.1",
        port: 17860 + i,
        maxRequestBodySize: role.maxBodyBytes,
        fetch: (r) => role.fetch(r),
      }),
    );
    hosts.push({
      origin: origin(i),
      admission,
      key: (await (await fetch(origin(i) + SWARM_PATH + "/operator")).json())
        .key,
    });
  }
  const bytes = randomBytes(CLEAR_BYTES + 17),
    expected = createHash("sha512").update(bytes).digest("hex");
  const inv = await upload(new File([bytes], "synthetic.bin"), hosts, 24, {
    expectedRecipients: 2,
    helperStride: 2,
  });
  const count = countFor(bytes.length);
  bytes.fill(0);
  assert(!("key" in inv.helper));
  const wasmPath = "/vendor/p2party-0.1.4/libcrypto.wasm";
  web.push(
    Bun.serve({
      hostname: "127.0.0.1",
      port: 17860,
      fetch: (req) =>
        new URL(req.url).pathname === wasmPath
          ? new Response(Bun.file(join(site, "public", wasmPath)), {
              headers: { "content-type": "application/wasm" },
            })
          : new Response("<!doctype html><title>Local swarm peer</title>", {
              headers: { "content-type": "text/html" },
            }),
    }),
  );
  // A static first-party document supplies a secure browser origin and its existing pinned WASM.
  // No pilot file, pickup capability, or test message is sent to the public site.
  await wd("POST", "/url", { url: "https://p2party.com/robots.txt" });
  await execute(bundle + "\nwindow.swarmLab=swarmLab;");
  report.safariVersion = await execute(
    'return navigator.userAgent.match(/Version\\/([^ ]+)/)?.[1]??"unknown";',
  );
  await execute(
    `const [inv,wasm]=arguments;
    swarmLab.setWasmSourceUrl(new URL(wasm,location.origin));window.stage="fill";
    let serial=0;const pending=new Map();window.helperRequests=[];
    window.replyToHelper=(id,status,raw)=>{const done=pending.get(id);pending.delete(id);
      done(new Response(raw?swarmLab.decode(raw):null,{status}));};
    swarmLab.cachePieces(inv,{storageBytes:2097152,slots:2,uploadBytesPerSecond:100000000,downloadBytesPerSecond:100000000},{send:async r=>{
      const body=r.body?await r.text():null;
      return new Promise(resolve=>{const id=++serial;pending.set(id,resolve);
        window.helperRequests.push({id,url:r.url,method:r.method,authorization:r.headers.get("authorization"),body});});
    }}).then(c=>{window.cache=c;window.stage="cached";},e=>{window.stage="error "+e.message});return true;`,
    inv.helper,
    wasmPath,
  );
  await wait(async () => {
    await pumpHelperRequests();
    const state = await execute("return window.stage");
    if (state.startsWith("error")) throw Error(state);
    return state === "cached";
  }, 60000);
  assert.equal(
    await execute("return cache.inventory.filter(Boolean).length;"),
    1,
  );
  report.cachedBytes = PIECE_BYTES;
  console.log("Physical Safari verified and cached a blind piece");
  context = await chromium.launchPersistentContext(join(dir, "desktop"), {
    headless: true,
    args: [
      "--allow-loopback-in-peer-connection",
      "--disable-features=WebRtcHideLocalIpsWithMdns",
    ],
  });
  const page = context.pages()[0];
  await page.goto(origin(0));
  await page.addScriptTag({ content: bundle });
  await page.evaluate(
    ({ count, wasm }) => {
      swarmLab.setWasmSourceUrl(new URL(wasm, location.origin));
      window.peer = swarmLab.swarmPeer(count, undefined, {
        useStun: true,
        lookupUrls: ["stun:stun.p2party.com:3478"],
      });
    },
    { count, wasm: wasmPath },
  );
  const offer = await page.evaluate(() =>
    peer.link.local("offer", AbortSignal.timeout(20000), 8000),
  );
  await execute(
    `const [count,offer]=arguments;window.peer=swarmLab.swarmPeer(count,cache,{useStun:true,lookupUrls:["stun:stun.p2party.com:3478"]});
    peer.link.remote(offer,"offer",AbortSignal.timeout(20000)).then(()=>peer.link.local("answer",AbortSignal.timeout(20000),8000)).then(v=>window.answer=v,e=>window.stage="error "+e.message);return true;`,
    count,
    offer,
  );
  const answer = await wait(async () => {
    const v = await execute("return {answer:window.answer,state:window.stage}");
    if (v.state.startsWith("error")) throw Error(v.state);
    return v.answer;
  }, 30000);
  await page.evaluate(async (answer) => {
    await peer.link.remote(answer, "answer", AbortSignal.timeout(20000));
    await Promise.race([
      peer.ready,
      new Promise((_, reject) =>
        setTimeout(
          () => reject(Error("Phone-to-desktop ICE did not connect")),
          35000,
        ),
      ),
    ]);
  }, answer);
  const output = await page.evaluate(async (inv) => {
    const parts = [];
    const result = await swarmLab.pickup(
      inv,
      {
        write: async (n, _, v) => {
          parts[n] = v;
        },
      },
      { helpers: [peer.source] },
    );
    return {
      sources: result.sourceBytes,
      size: result.size,
      digest: new Uint8Array(
        await crypto.subtle.digest(
          "SHA-512",
          await new Blob(parts).arrayBuffer(),
        ),
      ).toHex(),
    };
  }, inv.pickup);
  assert.equal(output.digest, expected);
  assert.equal(output.sources.browser, PIECE_BYTES);
  Object.assign(report, output, {
    servedByPhone: await execute("return peer.servedBytes()"),
    elapsedMs: Math.round(performance.now() - t),
    expectedSHA512: expected,
  });
  assert.equal(report.servedByPhone, PIECE_BYTES);
  report.ice = await page.evaluate(async () => {
    const p = swarmLab.selectedIcePair(await peer.link.pc.getStats());
    return [p.localType, p.remoteType];
  });
  await page.evaluate(async (inv) => {
    window.recoveryParts = [];
    const cut = new AbortController();
    try {
      await swarmLab.pickup(
        inv,
        {
          write: async (n, _, v) => {
            recoveryParts[n] = v;
            cut.abort();
          },
        },
        { helpers: [peer.source], slots: 1, signal: cut.signal },
      );
    } catch (e) {
      if (!cut.signal.aborted) throw e;
    }
  }, inv.pickup);
  await execute("peer.close();return true;");
  const recovery = await page.evaluate(async (inv) => {
    const { size, sourceBytes, resumedBytes } = await swarmLab.pickup(
      inv,
      {
        read: async (i) => recoveryParts[i],
        write: async (i, _, b) => {
          recoveryParts[i] = b;
        },
      },
      { helpers: [peer.source], slots: 1 },
    );
    return {
      size,
      resumedBytes,
      sourceBytes,
      digest: new Uint8Array(
        await crypto.subtle.digest(
          "SHA-512",
          await new Blob(recoveryParts).arrayBuffer(),
        ),
      ).toHex(),
    };
  }, inv.pickup);
  assert.equal(recovery.resumedBytes, CLEAR_BYTES);
  assert.equal(recovery.digest, expected);
  report.phonePathClosed = recovery;
  console.log(JSON.stringify(report));
  if (process.argv[2])
    await writeFile(process.argv[2], JSON.stringify(report, null, 2) + "\n");
} finally {
  await execute(
    "if(window.peer)peer.close();window.cacheCleaned=!window.cache;if(window.cache)void cache.close().finally(()=>window.cacheCleaned=true);return true;",
  ).catch(() => {});
  await wait(async () => {
    await pumpHelperRequests();
    return await execute("return window.cacheCleaned;");
  }, 8000).catch(() => {});
  await context?.close();
  for (const n of web) n.stop(true);
  for (const r of roles) r.close();
  await rm(dir, { recursive: true, force: true });
}
