import { hostedFixture } from "./hosted-loopback.mjs";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { randomBytes, createHash } from "node:crypto";
import pilot from "../vendor/rendezvous-pilot.json" with { type: "json" };
import {
  button,
  copy,
  downloadHash,
  messageRows,
  transcript,
} from "./private-group-browser.mjs";

const origin = new URL(process.env.APP_URL ?? "http://127.0.0.1:5379").origin;
const { proxy: port, stun: testStunPort } = hostedFixture(origin);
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
    // Recovery through the introduction servers is a Settings default for
    // the rooms this browser creates; Create itself offers no choice.
    await host.goto(origin + "/r/");
    await button(host, "Settings").first().click();
    await host
      .locator("summary")
      .filter({ hasText: /^Advanced$/ })
      .click();
    const reconnect = host.getByRole("switch", {
      name: "Reconnect through introduction servers",
    });
    if ((await reconnect.getAttribute("aria-checked")) !== String(recovery))
      await reconnect.click();
    assert.equal(
      await reconnect.getAttribute("aria-checked"),
      String(recovery),
    );
    await button(host, "Done").click();
  }
  await host.getByRole("link", { name: "Open rooms", exact: true }).click();
  await button(host, "Create room").click();
  // Create opens the room's page. Its invitation is on the page while the
  // host is alone, and behind Invite to room in the menu afterwards.
  await host.waitForURL(origin + "/r/");
  const inviting = async (source, act) => {
    const onPage = source
      .getByRole("main")
      .getByRole("region", { name: "Invite someone", exact: true });
    await onPage.or(button(source, "Invite to room")).first().waitFor();
    if (await onPage.isVisible()) return act();
    await button(source, "Invite to room").click();
    try {
      return await act();
    } finally {
      await button(source.getByRole("dialog"), "Close").click();
    }
  };
  const readLink = (source) =>
    inviting(source, async () => new URL(await copy(source, "Copy link")));
  const original = await readLink(host);
  assert.equal(original.pathname, "/r/");
  let opened = 0;
  const openLink = async (url) => {
    const guest = await visitor();
    // The first guest opens the link as links were made before the room
    // page: on the home page. It must still reach the room.
    await guest.goto(origin + (opened++ ? "/r/" : "/") + url.hash);
    await button(guest, "Join").click();
    await guest.waitForURL(origin + "/r/");
    return guest;
  };
  const waitRoster = async (count, timeout = 85000) => {
    for (const p of pages)
      await p.waitForFunction(
        (n) =>
          document.querySelectorAll('ul[aria-label="Room members"] li')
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
      await transcript(p).getByText(text, { exact: false }).waitFor();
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
          .getByLabel("Room members")
          .getAttribute("data-membership-epoch"),
      );
      await button(host, "Invite to room").click();
      await button(host, "Revoke link").click();
      await Promise.all(
        pages.map((page) =>
          page.waitForFunction(
            (epoch) =>
              Number(
                document
                  .querySelector('[aria-label="Room members"]')
                  ?.getAttribute("data-membership-epoch"),
              ) > epoch,
            issued,
          ),
        ),
      );
      await button(host, "Create a new link").click();
      const replacement = new URL(await copy(host, "Copy link"));
      await button(host.getByRole("dialog"), "Close").click();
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
      await revokedVisitor.goto(origin + "/r/" + original.hash);
      await button(revokedVisitor, "Join").click();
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
          // The host-change banner appears only when hosting changes.
          const observer = new MutationObserver(() => {
            const status = document.querySelector(
              '[aria-label="Room host"]',
            )?.textContent;
            if (status?.includes("Choosing the next host")) stamp("electing");
            if (status?.includes("Hosting transferred automatically")) {
              stamp("certified");
              observer.disconnect();
            }
          });
          observer.observe(document.body, {
            childList: true,
            subtree: true,
            characterData: true,
          });
        }),
      ),
    );
    const before = Date.now();
    if (handoff === "graceful") {
      await button(host, "Leave room").click();
      await button(host, "Leave and clear").click();
    } else if (handoff === "navigate") await host.goto("about:blank");
    else await host.context().close();
    pages.shift();
    const elected = Promise.all(
      pages.map((survivor) =>
        survivor
          .getByLabel("Room host")
          .filter({ hasText: "Hosting transferred automatically" })
          .waitFor(),
      ),
    ).then(() => Date.now() - before);
    const duringElection = process.env.GROUP_JOIN_DURING_ELECTION === "1";
    const seatsAfterJoin = startingMembers + Number(handoff !== "graceful");
    const [electionMs] = await Promise.all([
      elected,
      duringElection
        ? enterLink(seatsAfterJoin, earlier)
        : elected.then(() => enterLink(seatsAfterJoin, earlier)),
    ]);
    const arrivalMs = Date.now() - before;
    await say("A new guest arrived using the original host’s invitation.");
    if (revokedVisitor) {
      assert.equal(
        await revokedVisitor.getByLabel("Room members").count(),
        0,
        "An old link must not admit a visitor during handoff",
      );
      assert.equal(await messageRows(revokedVisitor).count(), 0);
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
    await guest.locator(".chat-composer input[type=file]").setInputFiles({
      name,
      buffer: bytes,
      mimeType: "application/octet-stream",
    });
    await held.waitForFunction(() => window.__heldReceipt === true);
    if (transferCase === "admission") await join(4);
    else await (transferCase === "sender-refresh" ? guest : held).reload();
    if (transferCase !== "receiver-refresh")
      await held.evaluate(() => window.__releaseReceipt());
    const hash = createHash("sha512").update(bytes).digest("hex");
    for (const digest of await Promise.all(
      intended.map((p) => downloadHash(p, name)),
    ))
      assert.equal(digest, hash);
    if (transferCase === "admission")
      assert.equal(await transcript(pages[3]).getByText(name).count(), 0);
  } else if (recovery) {
    const returning = process.env.GROUP_HOST_REFRESH === "1" ? host : guest;
    // The roster marks the member who hosts.
    const hostEntry = (page) =>
      page.evaluate(() =>
        [...document.querySelectorAll('ul[aria-label="Room members"] li')]
          .map((item) => item.textContent)
          .find((text) => text.endsWith(" · Host")),
      );
    const originalHost = await hostEntry(guest);
    assert.ok(originalHost, "The roster names its host");
    // A tab that has just reloaded has lost nothing yet: until a link is
    // live it says only that it is reconnecting.
    await returning.addInitScript(() => {
      const lost =
        /lost your (only )?connection to the room|Waiting to reconnect with the room/;
      new MutationObserver(() => {
        if (lost.test(document.body?.textContent ?? ""))
          window.__lostShown = true;
      }).observe(document, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    });
    await returning.reload();
    await say("The same member is back after refresh.");
    assert.ok(
      !(await returning.evaluate(() => window.__lostShown)),
      "A reloaded member is told only that it is reconnecting",
    );
    assert.ok(
      (await hostEntry(guest)) === originalHost,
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
        .getByRole("main")
        .innerText({ timeout: 1500 })
        .then((s) =>
          s
            .replace(/https?:\S+|#p2party[^\s]+/g, "[link]")
            .replace(/Member [0-9a-f]{8}/g, "Member")
            .slice(0, 1200),
        )
        .catch(() => "No room page"),
    );
  throw error;
} finally {
  await browser.close();
}
