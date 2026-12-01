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
  const readLink = async (source) => {
    const groupLink = source
      .locator("details:not([open]) > summary")
      .filter({ hasText: /^Group link$/ });
    await button(source, "Copy invitation").or(groupLink).first().waitFor();
    if (await groupLink.isVisible()) await groupLink.click();
    return new URL(await copy(source, "Copy invitation"));
  };
  const original = await readLink(host);
  const openLink = async (url) => {
    const guest = await visitor();
    await guest.goto(origin + "/" + url.hash);
    return guest;
  };
  const waitRoster = async (count, timeout = 85000) => {
    for (const p of pages)
      await p.waitForFunction(
        (n) =>
          document.querySelectorAll('ul[aria-label="Group members"] li')
            .length === n,
        count,
        { timeout },
      );
  };
  const enterLink = async (count, url) => {
    const guest = await openLink(url);
    await waitRoster(count);
    return guest;
  };
  const join = async (count) => enterLink(count, original);
  const handoff = process.env.GROUP_HOST_DEPARTURE;
  const startingMembers =
    handoff && process.env.GROUP_HANDOFF_PAIR === "1" ? 2 : 3;
  let guest;
  const simultaneous =
    process.env.GROUP_SIMULTANEOUS === "1" && startingMembers === 3;
  if (simultaneous) {
    const arrivals = await Promise.all([
      openLink(original),
      openLink(original),
    ]);
    [guest] = arrivals;
    if (process.env.GROUP_WAIT_FOR_RESET === "1") {
      for (const page of arrivals)
        await page
          .getByRole("status")
          .filter({ hasText: "today’s free introductions have been claimed" })
          .waitFor();
      console.log(
        JSON.stringify({ guestsWaitingForDailyReset: arrivals.length }),
      );
      const now = new Date();
      const reset = new Date(now).setUTCHours(24, 0, 0, 0);
      await waitRoster(3, reset - now.getTime() + 85000);
    } else await waitRoster(3);
  } else {
    guest = await join(2);
    if (startingMembers === 3) await join(3);
  }
  const say = async (text) => {
    await guest.getByPlaceholder("Write a message…").fill(text);
    await button(guest, "Send message").click();
    for (const p of pages)
      await p
        .getByRole("list", { name: "Group messages" })
        .getByText(text, { exact: false })
        .waitFor();
  };
  await say(
    startingMembers === 3
      ? "All three joined by visiting a link."
      : "Both members joined by visiting a link.",
  );
  if (handoff) {
    assert.ok(["abrupt", "graceful", "navigate"].includes(handoff));
    let earlier = await readLink(host);
    assert.ok(
      earlier.hash === original.hash,
      "The original group link must survive every prior admission",
    );
    const cancelFirst = process.env.GROUP_CANCEL_INVITATION === "1";
    let revokedVisitor;
    if (cancelFirst) {
      const issued = Number(
        await host
          .getByLabel("Group members")
          .getAttribute("data-membership-epoch"),
      );
      await button(host, "Revoke group link").click();
      await Promise.all(
        pages.map((page) =>
          page.waitForFunction(
            (epoch) =>
              Number(
                document
                  .querySelector('[aria-label="Group members"]')
                  ?.getAttribute("data-membership-epoch"),
              ) > epoch,
            issued,
          ),
        ),
      );
      await button(host, "Create new group link").click();
      const replacement = await readLink(host);
      assert.ok(
        replacement.hash !== earlier.hash,
        "Cancellation must retire the original invitation",
      );
      earlier = replacement;
      revokedVisitor = await visitor();
      pages.pop();
      const attempted = revokedVisitor.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/service/reserve" &&
          response.status() === 200,
      );
      await revokedVisitor.goto(origin + "/" + original.hash);
      await attempted;
    }
    const survivors = pages.slice(1);
    await Promise.all(
      survivors.map((page) =>
        page.evaluate(() => {
          const timeline = (window.__handoffTiming = {});
          const stamp = (phase) => {
            timeline[phase] ??= Date.now();
          };
          for (const pc of window.__groupConnections.filter(
            (pc) => pc.connectionState === "connected",
          )) {
            pc.addEventListener("connectionstatechange", () => {
              if (
                ["disconnected", "failed", "closed"].includes(
                  pc.connectionState,
                )
              )
                stamp("transportLoss");
            });
            pc.addEventListener("iceconnectionstatechange", () => {
              if (
                ["disconnected", "failed", "closed"].includes(
                  pc.iceConnectionState,
                )
              )
                stamp("iceLoss");
            });
          }
          const status = document.querySelector(
            '[aria-label="Group coordinator"]',
          );
          const observer = new MutationObserver(() => {
            if (status.textContent.includes("Choosing the next host"))
              stamp("electing");
            if (
              status.textContent.includes("Hosting transferred automatically")
            ) {
              stamp("certified");
              observer.disconnect();
            }
          });
          observer.observe(status, {
            childList: true,
            subtree: true,
            characterData: true,
          });
        }),
      ),
    );
    const before = Date.now();
    if (handoff === "graceful") await button(host, "Leave group").click();
    else if (handoff === "navigate") await host.goto("about:blank");
    else await host.context().close();
    pages.shift();
    const elected = Promise.all(
      pages.map((survivor) =>
        survivor
          .getByLabel("Group coordinator")
          .filter({ hasText: "Hosting transferred automatically" })
          .waitFor(),
      ),
    ).then(() => Date.now() - before);
    const duringElection = process.env.GROUP_JOIN_DURING_ELECTION === "1";
    const [electionMs] = await Promise.all([
      elected,
      duringElection
        ? enterLink(startingMembers, earlier)
        : elected.then(() => enterLink(startingMembers, earlier)),
    ]);
    const arrivalMs = Date.now() - before;
    await say("A new guest arrived using the original host’s invitation.");
    if (revokedVisitor) {
      assert.equal(
        await revokedVisitor.getByLabel("Group members").count(),
        0,
        "An old link must not admit a visitor during handoff",
      );
      assert.equal(
        await revokedVisitor.getByLabel("Group messages").count(),
        0,
      );
      await revokedVisitor.context().close();
    }
    console.log(
      JSON.stringify({
        handoff,
        electionMs,
        phasesMs: await Promise.all(
          survivors.map((page) =>
            page.evaluate(
              (start) =>
                Object.fromEntries(
                  Object.entries(window.__handoffTiming).map(
                    ([event, time]) => [event, time - start],
                  ),
                ),
              before,
            ),
          ),
        ),
        arrivalMs,
        startingMembers,
        duringElection,
        reusedAfterEarlierAdmissions: !cancelFirst,
        simultaneous,
        joinedWithOriginalLink: true,
        cancelledBeforeHandoff: cancelFirst,
      }),
    );
  } else if (transferCase) {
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
    const returning = process.env.GROUP_HOST_REFRESH === "1" ? host : guest;
    const originalHost = await guest
      .getByLabel("Group coordinator")
      .innerText();
    await returning.reload();
    await say("The same member is back after refresh.");
    assert.ok(
      (await guest.getByLabel("Group coordinator").innerText()) ===
        originalHost,
      "A prompt refresh must keep the original coordinator and roster",
    );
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
        .then((s) =>
          s
            .replace(/https?:\S+|#p2party[^\s]+/g, "[link]")
            .replace(/Member [0-9a-f]{8}/g, "Member")
            .slice(0, 1200),
        )
        .catch(() => "No group dialog"),
    );
  throw error;
} finally {
  await browser.close();
}
