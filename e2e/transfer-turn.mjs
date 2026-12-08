// Two real, loopback-only coturn instances. Lab issuers make the same browser-facing
// RelayIssuer offer with pre-provisioned disposable long-term TURN credentials.
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes, createHash } from "node:crypto";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { build } from "esbuild";
import { SWARM_PATH, PIECE_BYTES } from "@p2party/transfers/wire";
const site = resolve(dirname(fileURLToPath(import.meta.url)), ".."),
  server = process.env.SWARM_SERVER ?? resolve(site, "../p2party-server");
const { openSwarm } = await import(join(server, "src/swarm/role.ts"));
const dir = await mkdtemp(join(tmpdir(), "p2party-turn-swarm-")),
  origin = (i) => "http://127.0.0.1:" + (18100 + i),
  cap = () => randomBytes(32).toString("base64url");
const children = [],
  services = [],
  contexts = [],
  roles = [],
  admission = cap(),
  start = Date.now();
const operatorPorts = [18111, 18112],
  seconds = 18;
const usernames = operatorPorts.map((_, operator) =>
  Array.from({ length: 12 }, (_, i) => ({
    username: "seed" + operator + "-" + i,
    credential: cap(),
  })),
);
const offered = operatorPorts.map(() => 0),
  returned = [];
const report = {
  topology:
    "two loopback coturn processes, synthetic admission and separate Chromium profiles",
  grantSeconds: seconds,
};
try {
  for (const [i, port] of operatorPorts.entries()) {
    const config = join(dir, "turn-" + i + ".conf");
    await writeFile(
      config,
      [
        "listening-ip=127.0.0.1",
        "relay-ip=127.0.0.1",
        "listening-port=" + port,
        "min-port=" + (18300 + 100 * i),
        "max-port=" + (18331 + 100 * i),
        "realm=swarm" + i + ".test",
        "fingerprint",
        "lt-cred-mech",
        "no-tls",
        "no-dtls",
        "no-cli",
        "no-multicast-peers",
        "allow-loopback-peers",
        "denied-peer-ip=0.0.0.0-255.255.255.255",
        "allowed-peer-ip=127.0.0.1",
        "user-quota=4",
        "total-quota=48",
        "max-bps=8000000",
        "no-stdout-log",
        "log-file=/dev/null",
        "pidfile=" + join(dir, "turn" + i + ".pid"),
        ...usernames[i].map((u) => "user=" + u.username + ":" + u.credential),
      ].join("\n"),
    );
    children.push(
      Bun.spawn([process.env.COTURN_BINARY ?? "turnserver", "-c", config], {
        stdout: "ignore",
        stderr: "pipe",
      }),
    );
  }
  async function role(i, cfg) {
    const r = await openSwarm({
      origin: origin(i),
      directory: join(dir, "s" + i),
      clients: [origin(0)],
      ...cfg,
    });
    roles.push(r);
    services.push(
      Bun.serve({
        hostname: "127.0.0.1",
        port: 18100 + i,
        fetch: (req) => r.fetch(req),
      }),
    );
  }
  await role(1, { issuer: { admission, ticketsPerHour: 100 } });
  const policy = {
    issuer: origin(1),
    origin: origin(2),
    key: (await (await fetch(origin(1) + SWARM_PATH + "/issuer-key")).json())
      .key,
  };
  await role(2, { mailbox: policy });
  const script = (
    await build({
      stdin: {
        resolveDir: site,
        contents: `export {swarmIntroductions,direct,digest,encode} from '@p2party/transfers';export {relayLeasePool,selectedIcePair} from '@p2party/net';export {setWasmSourceUrl} from '@p2party/crypto';`,
      },
      write: false,
      bundle: true,
      format: "iife",
      globalName: "swarmLab",
      minify: true,
      logLevel: "silent",
    })
  ).outputFiles[0].text;
  services.push(
    Bun.serve({
      hostname: "127.0.0.1",
      port: 18100,
      fetch(req) {
        const path = new URL(req.url).pathname;
        if (path === "/lab.js")
          return new Response(script, {
            headers: { "content-type": "application/javascript" },
          });
        if (path === "/wasm")
          return new Response(
            Bun.file(join(site, "public/vendor/p2party-0.1.4/libcrypto.wasm")),
            { headers: { "content-type": "application/wasm" } },
          );
        if (path.startsWith("/offer/")) {
          const i = Number(path.slice(-1));
          if (!Number.isInteger(i) || i < 0 || i > 1)
            return new Response(null, { status: 404 });
          const n = offered[i]++;
          if (n >= usernames[i].length)
            return new Response(null, { status: 429 });
          return Response.json({
            ...usernames[i][n],
            urls: ["turn:127.0.0.1:" + operatorPorts[i] + "?transport=udp"],
            expiresAtUnixSeconds: Math.floor(Date.now() / 1000) + seconds,
          });
        }
        if (path.startsWith("/return/")) {
          returned.push(Number(path.slice(-1)));
          return new Response(null, { status: 204 });
        }
        return new Response(
          "<!doctype html><title>Bulk TURN test</title><script src='/lab.js'></script>",
          { headers: { "content-type": "text/html" } },
        );
      },
    }),
  );
  const rendezvous = cap();
  async function peer(helper) {
    const ctx = await chromium.launchPersistentContext(
      join(dir, helper ? "helper" : "reader"),
      {
        headless: true,
        args: [
          "--allow-loopback-in-peer-connection",
          "--disable-features=WebRtcHideLocalIpsWithMdns",
        ],
      },
    );
    contexts.push(ctx);
    const page = ctx.pages()[0];
    await page.goto(origin(0));
    await page.evaluate(
      ({ helper, seconds, policy, admission, rendezvous }) => {
        swarmLab.setWasmSourceUrl(new URL("/wasm", location.origin));
        const pool = swarmLab.relayLeasePool(
          [0, 1].map((i) => ({
            seconds,
            issuer: {
              async requestRelay() {
                const r = await fetch("/offer/" + i, { method: "POST" });
                if (!r.ok) throw Error("busy");
                return r.json();
              },
              async returnRelay() {
                await fetch("/return/" + i, { method: "POST" });
              },
            },
          })),
        );
        const cache = helper
          ? {
              count: 2,
              name: "browser",
              inventory: Uint8Array.of(1, 1),
              async read(stripe) {
                return new Uint8Array(2097152).fill(73 + stripe);
              },
              async close() {},
            }
          : undefined;
        window.swarm = swarmLab.swarmIntroductions(
          { rendezvous },
          2,
          {
            send: swarmLab.direct,
            admission,
            policy,
            turn: pool,
            relayOnly: true,
            pollMs: 200,
            signal: new AbortController().signal,
          },
          cache,
        );
      },
      { helper, seconds, policy, admission, rendezvous },
    );
    return page;
  }
  await peer(true);
  const reader = await peer(false);
  async function measure(stripe) {
    return reader.evaluate(async (stripe) => {
      const peer = swarm.peers[0],
        stats = await peer.link.pc.getStats(),
        pair = swarmLab.selectedIcePair(stats);
      if (!pair) throw Error("Missing selected ICE pair");
      const config = peer.link.pc.getConfiguration();
      const data = await swarm.source.get(
        stripe,
        0,
        AbortSignal.timeout(15000),
      );
      return {
        selected: [pair.localType, pair.remoteType],
        port: Number(
          new URL(config.iceServers[0].urls[0].replace("turn:", "http://"))
            .port,
        ),
        bytes: data.length,
        digest: new Uint8Array(
          await crypto.subtle.digest("SHA-512", data),
        ).toHex(),
      };
    }, stripe);
  }
  await reader.waitForFunction(() => window.swarm.peers.length > 0, null, {
    timeout: 50000,
  });
  const first = await measure(0);
  assert.equal(first.port, operatorPorts[0]);
  assert.deepEqual(first.selected, ["relay", "relay"]);
  assert.equal(
    first.digest,
    createHash("sha512").update(Buffer.alloc(PIECE_BYTES, 73)).digest("hex"),
  );
  await reader.waitForFunction(
    (port) =>
      window.swarm.peers.some((p) =>
        String(p.link.pc.getConfiguration().iceServers[0].urls).includes(
          ":" + port,
        ),
      ),
    operatorPorts[1],
    { timeout: 45000 },
  );
  children[0].kill("SIGTERM");
  await children[0].exited;
  await Bun.sleep(4000);
  const second = await measure(1);
  assert.equal(second.port, operatorPorts[1]);
  assert.deepEqual(second.selected, ["relay", "relay"]);
  assert.equal(
    second.digest,
    createHash("sha512").update(Buffer.alloc(PIECE_BYTES, 74)).digest("hex"),
  );
  Object.assign(report, {
    first,
    second,
    offered,
    returnedBeforeClose: [...returned],
    elapsedMs: Date.now() - start,
  });
  assert(returned.includes(0));
  console.log(JSON.stringify(report));
  if (process.argv[2])
    await writeFile(process.argv[2], JSON.stringify(report, null, 2) + "\n");
} finally {
  for (const c of contexts) {
    await c
      .pages()[0]
      ?.evaluate(() => window.swarm?.close())
      .catch(() => {});
    await c.close();
  }
  for (const s of services) s.stop(true);
  for (const r of roles) r.close();
  for (const c of children) c.kill("SIGTERM");
  await Promise.allSettled(children.map((c) => c.exited));
  await rm(dir, { recursive: true, force: true });
}
