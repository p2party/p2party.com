import assert from "node:assert/strict";
import { chromium } from "playwright";
import { randomBytes, createHash } from "node:crypto";
import pilot from "../vendor/rendezvous-pilot.json" with { type: "json" };
import { button, copy, downloadHash } from "./private-group-browser.mjs";

const origin = new URL(process.env.APP_URL ?? "http://127.0.0.1:5379").origin;
const port = process.env.BLIND_HOSTED_LOOPBACK_PORT;
if (
  port &&
  (!/^\d{4,5}$/.test(port) || new URL(origin).hostname !== "127.0.0.1")
)
  throw Error("Use a local website and TLS gateway for the fixture.");
const rules = pilot.stores
  .map((s) => "MAP " + new URL(s).hostname + ":443 127.0.0.1:" + port)
  .join(",");
const browser = await chromium.launch({
  args: port
    ? [
        "--host-resolver-rules=" + rules,
        "--no-proxy-server",
        "--allow-loopback-in-peer-connection",
        "--disable-features=WebRtcHideLocalIpsWithMdns",
      ]
    : [],
});
const pages = [];
let namedRequests = 0;
const testStunPort = port && process.env.BLIND_HOSTED_LOOPBACK_STUN_PORT;
if (testStunPort && !/^\d{4,5}$/.test(testStunPort))
  throw Error("Invalid loopback STUN port.");
const visitor = async () => {
  const context = await browser.newContext({ ignoreHTTPSErrors: !!port });
  if (port)
    await context.grantPermissions(["local-network-access"], { origin });
  await context.addInitScript(
    ({ stunPort }) => {
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (t) => {
            window.__groupClipboard = t;
          },
        },
        configurable: true,
      });
      window.__groupConnections = [];
      const RTC = window.RTCPeerConnection;
      window.RTCPeerConnection = class extends RTC {
        constructor(config) {
          if (stunPort && config?.iceServers)
            config = {
              ...config,
              iceServers: config.iceServers.map((server) => ({
                ...server,
                urls: [server.urls]
                  .flat()
                  .map((url) =>
                    url.replace(
                      "stun:stun.p2party.com:3478",
                      "stun:127.0.0.1:" + stunPort,
                    ),
                  ),
              })),
            };
          if (
            config?.iceTransportPolicy === "relay" ||
            config?.iceServers?.some(({ urls }) =>
              [urls].flat().some((u) => !/^stuns?:/i.test(u)),
            )
          )
            throw Error("A browser requested a data relay.");
          super(config);
          window.__groupConnections.push(this);
        }
      };
    },
    { stunPort: testStunPort },
  );
  const page = await context.newPage();
  page.on("pageerror", (e) =>
    console.error("Page error", e.message.replace(/https?:\S+/g, "[url]")),
  );
  page.setDefaultTimeout(85000);
  page.on("websocket", (ws) => {
    if (new URL(ws.url()).hostname === "signaling.p2party.com") namedRequests++;
  });
  page.on("request", (r) => {
    if (new URL(r.url()).hostname === "signaling.p2party.com") namedRequests++;
  });
  pages.push(page);
  return page;
};
const useSettings = process.env.GROUP_RECOVERY === "1";
const recovery = process.env.GROUP_RECOVERY !== "0";
const transferCase = process.env.GROUP_TRANSFER_CASE;
try {
  const host = await visitor();
  await host.goto(origin);
  if (useSettings || !recovery) {
    await button(host, "Create a room").click();
    await host.getByText("Other ways to connect", { exact: true }).click();
    await button(host, "Private group settings").click();
    await host.getByText("Privacy settings", { exact: true }).click();
    await host
      .getByRole("checkbox", { name: /Reconnect automatically/ })
      .setChecked(recovery);
    await button(host, "Start group").click();
  } else await button(host, "Host a private group").click();
  const join = async (count) => {
    if (count > 2) await button(host, "Invite someone").click();
    const url = new URL(await copy(host, "Copy invitation"));
    const guest = await visitor();
    await guest.goto(origin + "/" + url.hash);
    for (const p of pages)
      await p.waitForFunction(
        (n) =>
          document.querySelectorAll('ul[aria-label="Group members"] li')
            .length === n,
        count,
        { timeout: 85000 },
      );
    return guest;
  };
  const guest = await join(2);
  await join(3);
  const say = async (text) => {
    await guest.getByPlaceholder("Write a message…").fill(text);
    await button(guest, "Send message").click();
    for (const p of pages)
      await p
        .getByRole("list", { name: "Group messages" })
        .getByText(text, { exact: false })
        .waitFor();
  };
  await say("All three joined by visiting a link.");
  if (transferCase) {
    assert.ok(
      ["admission", "sender-refresh", "receiver-refresh"].includes(
        transferCase,
      ),
    );
    const intended = [...pages],
      held = pages[2];
    await held.evaluate(() => {
      const sign = crypto.subtle.sign.bind(crypto.subtle);
      crypto.subtle.sign = async (...args) => {
        if (new TextDecoder().decode(args[2]).includes('"recipient-receipt"')) {
          if (!window.__receiptGate)
            window.__receiptGate = new Promise((resolve) => {
              window.__heldReceipt = true;
              window.__releaseReceipt = resolve;
            });
          await window.__receiptGate;
        }
        return sign(...args);
      };
    });
    const bytes = randomBytes(2 * 1024 * 1024 + 519),
      name = "returning-transfer.bin";
    await guest
      .locator('section[aria-label="Group conversation"] input[type="file"]')
      .setInputFiles({
        name,
        buffer: bytes,
        mimeType: "application/octet-stream",
      });
    await held.waitForFunction(() => window.__heldReceipt === true);
    if (transferCase === "admission") await join(4);
    else await (transferCase === "sender-refresh" ? guest : held).reload();
    if (transferCase !== "receiver-refresh")
      await held.evaluate(() => window.__releaseReceipt());
    const hash = createHash("sha256").update(bytes).digest("hex");
    for (const digest of await Promise.all(
      intended.map((p) => downloadHash(p, name)),
    ))
      assert.equal(digest, hash);
    if (transferCase === "admission")
      assert.equal(await button(pages[3], "Download " + name).count(), 0);
  } else if (recovery) {
    await guest.reload();
    await say("The same member is back after refresh.");
    await guest
      .getByText("All three joined by visiting a link.", { exact: false })
      .last()
      .waitFor();
  }
  {
    for (const page of pages) {
      const pairs = await page.evaluate(async () => {
        const result = [];
        for (const pc of window.__groupConnections.filter(
          (pc) => pc.connectionState === "connected",
        )) {
          const stats = await pc.getStats();
          for (const s of stats.values())
            if (s.type === "transport" && s.selectedCandidatePairId) {
              const pair = stats.get(s.selectedCandidatePairId);
              result.push(
                stats.get(pair.localCandidateId)?.candidateType,
                stats.get(pair.remoteCandidateId)?.candidateType,
              );
            }
        }
        return result;
      });
      assert.ok(
        pairs.length &&
          pairs.every((type) => ["host", "srflx", "prflx"].includes(type)),
        "Every connected group path must select direct local and remote candidates",
      );
    }
  }
  assert.equal(namedRequests, 0);
  console.log(
    JSON.stringify({
      members: pages.length,
      manualReplies: 0,
      guestJoinClicks: 0,
      namedRequests,
      recovery,
      transferCase,
      directPathsVerified: true,
    }),
  );
} catch (error) {
  for (const p of pages)
    console.error(
      await p
        .locator("dialog")
        .innerText({ timeout: 1500 })
        .then((s) => s.replace(/Member [0-9a-f]{8}/g, "Member").slice(0, 1200))
        .catch(() => "No group dialog"),
    );
  throw error;
} finally {
  await browser.close();
}
