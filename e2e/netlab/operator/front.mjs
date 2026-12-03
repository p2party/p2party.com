import { createHash, randomBytes } from "node:crypto";
import { operatorLabel as rekey } from "../operator-view.mjs";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve, extname, sep } from "node:path";

const [work, dist] = process.argv.slice(2);
const members = new Map([
  ["198.18.1.1", "A"],
  ["198.18.2.1", "B"],
  ["198.18.3.1", "C"],
]);
const stores = new Set(["validator-1.p2party.com", "validator-2.p2party.com"]);
const observations = [],
  relations = new Map(),
  unknown = { A: 0, B: 0, C: 0 };
const applicationSentinels = new Set();
const withReceipt = process.env.NETLAB_RECEIPTS === "1";
const historical = new Map(),
  rowState = new Map(),
  receipts = new Map();
const scope = "p2party";
const key = randomBytes(32);
const operatorLabel = (bytes) => rekey(key, scope, bytes);
let start = 0,
  finished = false,
  readFailures = 0,
  unknownMembers = 0;
const traceStart = () => {
  if (!start && existsSync(work + "/started"))
    start = Number(readFileSync(work + "/started", "utf8"));
  return start;
};
async function snapshot() {
  const proc = Bun.spawn(
    [
      "psql",
      "-XAt",
      "--no-psqlrc",
      "--field-separator=|",
      process.env.DATABASE_URL,
      "-c",
      "SELECT encode(b.id,'hex'),encode(s.id,'hex'),encode(t.id,'hex'),t.store,b.group_done,(b.group_claim IS NOT NULL),(b.admitted_at IS NOT NULL) FROM p2party_rendezvous.bookings b LEFT JOIN p2party_rendezvous.seats s ON s.booking=b.id LEFT JOIN p2party_rendezvous.tickets t ON t.seat=s.id",
    ],
    { stdout: "pipe", stderr: "ignore" },
  );
  const [rows, code] = await Promise.all([
    new Response(proc.stdout).text(),
    proc.exited,
  ]);
  if (code) {
    readFailures++;
    return;
  }
  for (const row of rows.trim().split("\n").filter(Boolean)) {
    const [booking, seat, ticket, store, done, claimed, admitted] =
      row.split("|");
    const encode = (id) => operatorLabel(Buffer.from(id, "hex"));
    if (!/^([0-9a-f]{64}|[0-9a-f]{128})$/.test(booking)) {
      readFailures++;
      continue;
    }
    const b = encode(booking);
    if (!relations.has(b)) relations.set(b, new Set());
    for (const id of [booking, seat, ticket])
      if (id) relations.get(b).add(encode(id));
    if (withReceipt) {
      rowState.set(b, {
        finished: done === "t",
        claimed: claimed === "t",
        admitted: admitted === "t",
      });
      historical.set(b, { booking: b, kind: "checkout" });
      if (seat)
        historical.set(encode(seat), {
          booking: b,
          kind: "seat",
          seat: encode(seat),
        });
      if (seat && ticket)
        historical.set(encode(ticket), {
          booking: b,
          kind: "ticket",
          seat: encode(seat),
          store: Number(store),
        });
    }
  }
}
const timers = new Set();
function snap() {
  const promise = snapshot().catch(() => {
    readFailures++;
  });
  timers.add(promise);
  promise.finally(() => timers.delete(promise));
  return promise;
}
function operation(path) {
  const service =
    /^\/service\/(group-pending|group-finish|reserve|meet|activate|pending|terms|relay-grant)$/.exec(
      path,
    );
  if (service) return service[1];
  if (path === "/.well-known/p2party-store/prototype-v1")
    return "store-descriptor";
  const sub =
    /^\/p2party\/prototype-v1\/(allocation-token|allocation|append|window|checkpoint|chunk|witness)(?:\/|$)/.exec(
      path,
    );
  return sub ? "store-" + sub[1] : undefined;
}
const mime = {
  ".html": "text/html",
  ".js": "application/javascript",
  ".mjs": "application/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".txt": "text/plain",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".webp": "image/webp",
  ".webmanifest": "application/manifest+json",
};
const fixture = Bun.serve({
  port: 58443,
  hostname: "0.0.0.0",
  tls: { key: Bun.file(work + "/tls.key"), cert: Bun.file(work + "/tls.crt") },
  async fetch(req, server) {
    const url = new URL(req.url),
      host = url.hostname,
      path = url.pathname;
    const client = server.requestIP(req)?.address?.replace(/^::ffff:/, "");
    const member = members.get(client),
      started = traceStart(),
      active = !!started && !finished && !existsSync(work + "/stop-capture");
    if (
      !started &&
      member &&
      host === "p2party.com" &&
      path === "/robots.txt" &&
      req.method === "GET" &&
      existsSync(work + "/sentinel-start")
    )
      applicationSentinels.add(member);
    let role;
    if (host === "p2party.com") role = "web";
    else if (stores.has(host)) {
      if (path === "/.well-known/p2party-server.json") role = "directory";
      else if (path.startsWith("/service/"))
        role = path === "/service/relay-grant" ? "relay" : "gateway";
      else if (
        path === "/.well-known/p2party-store/prototype-v1" ||
        path.startsWith("/p2party/prototype-v1/")
      )
        role = "store";
    }
    if (active && !member && client !== "127.0.0.1") unknownMembers++;
    let event;
    if (active && member) {
      if (!role) unknown[member]++;
      else {
        event = {
          member,
          operator: scope,
          host,
          role,
          atMs: Date.now() - started,
          kind: "request",
          bytes: Number(req.headers.get("content-length")) || 0,
        };
        const bearer = req.headers
          .get("authorization")
          ?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
        if (bearer)
          event.label = operatorLabel(
            createHash("sha512")
              .update(Buffer.from(bearer, "base64url"))
              .digest(),
          );
        observations.push(event);
      }
    }
    if (!role) return new Response(null, { status: 404 });
    if (role === "web") {
      const file = resolve(
        dist,
        "." +
          decodeURIComponent(path) +
          (path.endsWith("/") ? "index.html" : ""),
      );
      if (!file.startsWith(resolve(dist) + sep))
        return new Response(null, { status: 404 });
      const body = Bun.file(file);
      if (!(await body.exists())) return new Response(null, { status: 404 });
      return new Response(body, {
        headers: {
          "content-type": mime[extname(file)] || "application/octet-stream",
        },
      });
    }
    const handoff = active && member && path === "/service/group-finish";
    const op = withReceipt && event ? operation(path) : undefined;
    if (handoff || (op === "reserve" && req.method === "POST")) await snap();
    const before =
      op === "reserve" && event?.label ? rowState.get(event.label) : undefined;
    try {
      const r = await fetch("http://127.0.0.1:58490" + path + url.search, {
        method: req.method,
        headers: req.headers,
        body:
          req.method === "GET" || req.method === "HEAD" ? undefined : req.body,
        redirect: "error",
        signal: req.signal,
      });
      if (op && event.label && req.method !== "OPTIONS") {
        const k = JSON.stringify([
          event.member,
          op,
          event.label,
          req.method,
          r.status,
          before,
        ]);
        const previous = receipts.get(k);
        if (previous) {
          previous.count++;
          previous.lastMs = event.atMs;
        } else
          receipts.set(k, {
            member,
            op,
            method: req.method,
            status: r.status,
            label: event.label,
            count: 1,
            firstMs: event.atMs,
            lastMs: event.atMs,
            ...(before && { before }),
          });
      }
      if (
        active &&
        member &&
        r.ok &&
        req.method !== "OPTIONS" &&
        ["/service/reserve", "/service/meet", "/service/activate"].includes(
          path,
        )
      )
        await snap();
      return r;
    } catch {
      return new Response(null, { status: 502 });
    }
  },
});
const timer = setInterval(async () => {
  if (finished || !existsSync(work + "/stop-capture")) return;
  finished = true;
  await Promise.all([...timers]);
  await snap();
  writeFileSync(
    work + "/application.json",
    JSON.stringify({
      observations,
      unknown,
      unknownMembers,
      readFailures,
      preflight: [...applicationSentinels],
      bookingRelations: [...relations].map(([booking, labels]) => ({
        operator: scope,
        booking,
        labels: [...labels],
      })),
    }),
  );
  if (withReceipt)
    writeFileSync(
      work + "/receipts.json",
      JSON.stringify({
        endpoints: [...receipts.values()].sort((a, b) => a.firstMs - b.firstMs),
        credentials: [...historical].map(([label, info]) => ({
          label,
          ...info,
        })),
      }),
    );
  key.fill(0);
  clearInterval(timer);
}, 100);
process.on("SIGTERM", () => {
  key.fill(0);
  fixture.stop(true);
  process.exit(0);
});
