import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { chromium, firefox, webkit } from "playwright";

const button = (page, name) => page.getByRole("button", { name, exact: true });
const textbox = (page, name) =>
  page.getByRole("textbox", { name, exact: true });
const publicStun = "stun:stun.p2party.com:3478";

function staticRequest(request, origin) {
  const url = new URL(request.url());
  return (
    url.origin === origin &&
    request.method() === "GET" &&
    !url.search &&
    (url.pathname === "/" ||
      /\.(?:css|m?js|wasm|woff2?|ttf|svg|png|ico|webp|jpe?g|webmanifest|json)$/i.test(
        url.pathname,
      )) &&
    !/\/(ws|rpc|service|turn)(\/|$)/.test(url.pathname)
  );
}

async function participant(browser, origin, signaling, role, publicSmoke) {
  const context = await browser.newContext({
    serviceWorkers: "block",
    viewport: { width: 1110, height: 850 },
  });
  const evidence = {
    webSockets: 0,
    httpRequests: 0,
    offOriginHttp: 0,
    preventedWebSockets: 0,
    signals: [],
    httpToSignaling: 0,
    unexpectedHttp: 0,
    nonSignalingSocket: 0,
  };
  await context.route(
    (url) => ["http:", "https:"].includes(url.protocol),
    (route) => {
      const request = route.request();
      if (
        new URL(request.url()).origin !== origin ||
        (publicSmoke && !staticRequest(request, origin))
      )
        return route.abort();
      return route.continue();
    },
  );
  if (publicSmoke)
    await context.routeWebSocket(/.*/, (ws) => {
      evidence.preventedWebSockets++;
      ws.close({ code: 1000, reason: "Static-client smoke" });
    });
  context.on("request", (r) => {
    const url = new URL(r.url());
    if (!["http:", "https:"].includes(url.protocol)) return;
    evidence.httpRequests++;
    if (url.origin !== origin) evidence.offOriginHttp++;
    if (url.host === new URL(signaling).host) evidence.httpToSignaling++;
    // The guest reviews a URL fragment and downloads the static web client.
    // Do not save URLs, contact codes, SDP, raw request headers or messages.
    if ((role !== "namedHost" || publicSmoke) && !staticRequest(r, origin))
      evidence.unexpectedHttp++;
  });
  await context.addInitScript(
    ({ signaling, publicSmoke, publicStun }) => {
      if (!publicSmoke) {
        localStorage.setItem("signalingServerUrl", JSON.stringify(signaling));
        localStorage.setItem("stunServerUrls", JSON.stringify([]));
      }
      window.__groupClipboard = "";
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (text) => {
            window.__groupClipboard = text;
          },
        },
      });
      const observed = [];
      const sentRecords = new WeakMap();
      const observeChannel = (lanes, channel) => {
        lanes.push(channel);
        sentRecords.set(channel, 0);
        const send = channel.send.bind(channel);
        channel.send = (...args) => {
          send(...args);
          sentRecords.set(channel, sentRecords.get(channel) + 1);
        };
      };
      window.__groupConnectionCount = () => observed.length;
      const fingerprint = (description) =>
        description?.sdp
          ?.match(/^a=fingerprint:sha-256 ([0-9A-F:]+)\s*$/im)?.[1]
          ?.toLowerCase();
      window.__groupIceUrls = () =>
        observed.flatMap(({ pc }) =>
          (pc.getConfiguration().iceServers ?? []).flatMap((s) => s.urls),
        );
      const activeConnections = (label) =>
        observed.filter(
          ({ pc, lanes }) =>
            pc.connectionState === "connected" &&
            lanes.some((l) => l.label === label && l.readyState === "open"),
        );
      window.__groupLinkCount = (label) => activeConnections(label).length;
      window.__groupEdges = (label) =>
        activeConnections(label).map(({ pc }) => ({
          local: fingerprint(pc.localDescription),
          remote: fingerprint(pc.remoteDescription),
          sctp: pc.sctp?.state,
        }));
      window.__groupWrites = (label) =>
        activeConnections(label).map(({ pc, lanes }) => ({
          remote: fingerprint(pc.remoteDescription),
          records: lanes
            .filter((lane) => lane.label === label)
            .reduce((sum, lane) => sum + sentRecords.get(lane), 0),
        }));
      window.__groupTransport = async (label) =>
        Promise.all(
          activeConnections(label).map(async ({ pc }) => {
            const stats = await pc.getStats();
            const transport = [...stats.values()].find(
              (s) => s.type === "transport" && s.selectedCandidatePairId,
            );
            const pair =
              transport && stats.get(transport.selectedCandidatePairId);
            return {
              iceUrls: (pc.getConfiguration().iceServers ?? []).flatMap(
                (s) => s.urls,
              ),
              gatheredCandidateTypes: [
                ...new Set(
                  [...stats.values()]
                    .filter((s) => s.type === "local-candidate")
                    .map((s) => s.candidateType),
                ),
              ],
              sctp: pc.sctp?.state,
              local: fingerprint(pc.localDescription),
              remote: fingerprint(pc.remoteDescription),
              localCandidateType:
                pair && stats.get(pair.localCandidateId)?.candidateType,
              remoteCandidateType:
                pair && stats.get(pair.remoteCandidateId)?.candidateType,
            };
          }),
        );
      window.RTCPeerConnection = new Proxy(window.RTCPeerConnection, {
        construct(target, args) {
          if (
            publicSmoke &&
            (args[0]?.iceServers ?? [])
              .flatMap((s) => s.urls)
              .some((url) => url !== publicStun)
          )
            throw Error("Unexpected ICE service in public group smoke");
          const pc = Reflect.construct(target, args);
          const lanes = [];
          observed.push({ pc, lanes });
          pc.addEventListener("datachannel", (event) =>
            observeChannel(lanes, event.channel),
          );
          const create = pc.createDataChannel.bind(pc);
          pc.createDataChannel = (...args) => {
            const channel = create(...args);
            observeChannel(lanes, channel);
            return channel;
          };
          return pc;
        },
      });
    },
    { signaling, publicSmoke, publicStun },
  );
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on("websocket", (ws) => {
    evidence.webSockets++;
    if (ws.url() !== signaling) {
      evidence.nonSignalingSocket++;
      return;
    }
    ws.on("framesent", ({ payload }) => {
      try {
        evidence.signals.push(JSON.parse(String(payload)));
      } catch {
        evidence.signals.push({ type: "unrecognized" });
      }
    });
  });
  return { context, page, evidence };
}

/** The room page's transcript, and its rows: one per message. */
export const transcript = (page) => page.getByRole("log");
export const messageRows = (page) => transcript(page).locator(".message-row");

export async function downloadHash(page, name) {
  // A file's card opens its menu. A file still on its way has no Download
  // yet, so look again until it has arrived.
  const card = transcript(page)
    .getByRole("button", { name: new RegExp(RegExp.escape(name), "u") })
    .last();
  const action = page.getByRole("menuitem", {
    name: "Download file",
    exact: true,
  });
  const deadline = Date.now() + 90_000;
  for (;;) {
    await card.waitFor({ timeout: Math.max(1, deadline - Date.now()) });
    await card.click();
    if (
      await action.waitFor({ timeout: 1500 }).then(
        () => true,
        () => false,
      )
    )
      break;
    await page.keyboard.press("Escape");
    assert.ok(Date.now() < deadline, name + " did not arrive");
  }
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    action.click(),
  ]);
  assert.equal(download.suggestedFilename(), name);
  const hash = createHash("sha512");
  for await (const chunk of await download.createReadStream())
    hash.update(chunk);
  return hash.digest("hex");
}

/** The connection report, from the Server section of the room's menu. */
export async function copyConnectionReport(page) {
  const menu = page.getByRole("button", { name: "Open room menu" });
  const drawer = await menu.isVisible();
  if (drawer) await menu.click();
  await page
    .locator("summary")
    .filter({ hasText: /^Server$/ })
    .filter({ visible: true })
    .first()
    .click();
  const report = await copy(page, "Copy connection report");
  if (drawer)
    await page.getByRole("button", { name: "Close room menu" }).first().click();
  return report;
}

async function copy(page, name) {
  await page.evaluate(() => {
    window.__groupClipboard = "";
  });
  await button(page, name).click();
  await page.waitForFunction(() => window.__groupClipboard.length > 10);
  return page.evaluate(() => window.__groupClipboard);
}

function assertNamedFrames(frames, host) {
  const keys = {
    challenge: [
      "type",
      "publicKey",
      "challenge",
      "signature",
      "protocolVersion",
    ],
    room: [
      "type",
      "fromPeerId",
      "roomLocator",
      "roomRequestId",
      "protocolVersion",
    ],
    peers: [
      "type",
      "fromPeerId",
      "roomId",
      "rosterRequestId",
      "targetPeerIds",
      "protocolVersion",
    ],
    pong: ["type", "fromPeerId", "protocolVersion"],
  };
  const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
  for (const f of frames) {
    assert.ok(
      Object.hasOwn(keys, f.type),
      "Host sent a frame outside normal sole-member v7 activity",
    );
    assert.ok(
      Object.keys(f).every((k) => keys[f.type].includes(k)),
      "Host sent unexpected signaling fields",
    );
    if (f.type !== "pong" || "protocolVersion" in f)
      assert.equal(f.protocolVersion, 7);
    if (f.type === "challenge") {
      assert.ok(
        f.publicKey === host.key &&
          /^[0-9a-f]{64}$/i.test(f.challenge) &&
          /^[0-9a-f]{128}$/i.test(f.signature),
        "Signaling proof must bind only the authenticated named host",
      );
    } else {
      assert.ok(
        f.fromPeerId === host.peer,
        "Unexpected sender in host signaling frame",
      );
    }
    if (f.type === "room")
      assert.ok(
        f.roomLocator === host.locator &&
          /^[0-9a-f]{128}$/.test(f.roomLocator) &&
          uuid.test(f.roomRequestId),
        "The host may only register its named room locator",
      );
    if (f.type === "peers")
      assert.ok(
        f.roomId === host.room &&
          (!f.rosterRequestId || uuid.test(f.rosterRequestId)) &&
          (f.targetPeerIds === undefined ||
            (Array.isArray(f.targetPeerIds) && f.targetPeerIds.length === 0)),
        "The host may only request its named room roster",
      );
  }
  assert.ok(
    frames.some((f) => f.type === "challenge") &&
      frames.some((f) => f.type === "room"),
    "Missing genuine v7 login or room frame",
  );
  return Object.fromEntries(
    [...new Set(frames.map((f) => f.type))].map((k) => [
      k,
      frames.filter((f) => f.type === k).length,
    ]),
  );
}

function groupBrowser(
  origin,
  signaling,
  publicSmoke,
  stockIce = publicSmoke,
  engine = "chromium",
) {
  if (publicSmoke) {
    assert.equal(origin, "https://p2party.com");
    assert.equal(signaling, "wss://signaling.p2party.com/ws");
  } else {
    assert.ok(["localhost", "127.0.0.1"].includes(new URL(origin).hostname));
    assert.ok(["localhost", "127.0.0.1"].includes(new URL(signaling).hostname));
  }
  const engines = { chromium, firefox, webkit };
  assert.ok(Object.hasOwn(engines, engine));
  assert.ok(
    engine === "chromium" || stockIce,
    "Mixed-engine runs use standard ICE settings",
  );
  return engines[engine].launch(
    stockIce
      ? {}
      : {
          args: [
            "--disable-features=WebRtcHideLocalIpsWithMdns",
            "--allow-loopback-in-peer-connection",
            "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1",
          ],
        },
  );
}

// Read at the displayed size so a test catches codes too dense or obscured to scan.
export async function scanInviteQr(page, label) {
  const { decodeQR } = await import("qr/decode.js");
  const image = page.getByRole("img", { name: label, exact: true });
  await image.waitFor();
  await page.waitForFunction(
    (name) =>
      [...document.querySelectorAll("canvas")].some(
        (canvas) =>
          canvas.getAttribute("aria-label") === name && canvas.width > 1,
      ),
    label,
  );
  const { size, pixels } = await image.evaluate((canvas) => {
    const size = Math.floor(canvas.getBoundingClientRect().width);
    const display = document.createElement("canvas");
    display.width = display.height = size;
    const context = display.getContext("2d");
    context.drawImage(canvas, 0, 0, size, size);
    const { data } = context.getImageData(0, 0, size, size);
    return { size, pixels: new Uint8Array(data.buffer).toBase64() };
  });
  return decodeQR({
    width: size,
    height: size,
    data: Buffer.from(pixels, "base64"),
  });
}

async function openGroup(host, { origin, entry, fileUrl, checkpoint }) {
  const offline = entry === "offline";
  if (offline) assert.equal(new URL(fileUrl).protocol, "file:");
  await host.page.goto(offline ? fileUrl : origin + "/");
  // Only the saved client opens a group's setup before starting it. On the
  // website, Create a room starts a member-kept room at once.
  assert.ok(offline, "Open the setup from the saved client");
  await button(host.page, "Host a room").click();
  await checkpoint();
}

async function openInvitation(guest, invitation, { origin, entry, fileUrl }) {
  const offline = entry === "offline";
  if (offline) {
    await guest.page.goto(fileUrl);
    await button(guest.page, "Open an invitation").click();
    await textbox(guest.page, "Invitation").fill(invitation.href);
    await button(guest.page, "Read invitation").click();
  } else {
    await guest.page.goto(origin + "/" + invitation.hash);
  }
}

async function chooseStun(page, useStun) {
  if (!useStun) return;
  const checkbox = page.getByRole("checkbox", {
    name: "Help this device connect across different networks",
    exact: true,
  });
  assert.equal(
    await checkbox.isChecked(),
    false,
    "External STUN must require opt-in for each fresh participant",
  );
  await checkbox.check();
}
async function readLinks(
  person,
  expectedDegree,
  privateChannel,
  useStun,
  maxDegree = expectedDegree,
) {
  await person.page.waitForFunction(
    ({ label, expectedDegree, maxDegree }) => {
      const count = window.__groupLinkCount(label);
      return count >= expectedDegree && count <= maxDegree;
    },
    { label: privateChannel, expectedDegree, maxDegree },
    { timeout: 30000, polling: 150 },
  );
  const links = await person.page.evaluate(
    (label) => window.__groupTransport(label),
    privateChannel,
  );
  assert.ok(links.length >= expectedDegree && links.length <= maxDegree);
  assert.ok(
    links.every(
      (link) =>
        (useStun
          ? link.iceUrls.length === 1 && link.iceUrls[0] === publicStun
          : link.iceUrls.length === 0) &&
        link.sctp === "connected" &&
        link.local &&
        link.remote &&
        link.local !== link.remote,
    ),
    "Established physical SCTP link must use exactly the selected ICE configuration",
  );
  return links;
}
function reciprocal(left, right) {
  return left.some((a) =>
    right.some((b) => a.local === b.remote && a.remote === b.local),
  );
}
async function deliver(sender, name, recipients) {
  const text = randomUUID();
  await textbox(sender.page, "Message").fill(text);
  await button(sender.page, "Send message").click();
  const row = (page) => messageRows(page).filter({ hasText: text });
  // A row off screen is not laid out, so read its words, not its rendering.
  const from = (page) => row(page).locator("bdi").first().textContent();
  await Promise.all(
    recipients.map(async ({ page }) => {
      await row(page).waitFor();
      assert.equal(await from(page), name, "Wrong authenticated group sender");
    }),
  );
  // The sending UI commits its own row only after every intended peer
  // returns a matching authenticated acknowledgment.
  await row(sender.page).waitFor();
  assert.equal(await from(sender.page), name);
  // The sender's own messages sit on the right.
  assert.match(await row(sender.page).getAttribute("class"), /\bjustify-end\b/);
  return recipients.length;
}
function assertGroupNetwork(participants, entry) {
  for (const [i, { evidence }] of participants.entries()) {
    assert.equal(
      evidence.webSockets,
      i === 0 && entry === "named" ? 1 : 0,
      "Unexpected browser WebSocket",
    );
    assert.equal(
      evidence.httpToSignaling,
      0,
      "Unexpected signaling HTTP endpoint access",
    );
    if (entry === "offline")
      assert.equal(
        evidence.httpRequests,
        0,
        "Downloaded client attempted an HTTP(S) request",
      );
    assert.equal(evidence.nonSignalingSocket, 0);
    assert.equal(
      evidence.preventedWebSockets,
      0,
      "The public static client attempted a WebSocket",
    );
    assert.equal(
      evidence.unexpectedHttp,
      0,
      "Private guest attempted a non-static network request",
    );
  }
}

export {
  button,
  textbox,
  groupBrowser,
  openGroup,
  openInvitation,
  participant,
  chooseStun,
  copy,
  readLinks,
  reciprocal,
  deliver,
  assertNamedFrames,
  assertGroupNetwork,
  publicStun,
};
