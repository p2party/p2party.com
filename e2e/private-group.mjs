import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";

const button = (page, name) => page.getByRole("button", { name, exact: true });
const textbox = (page, name) =>
  page.getByRole("textbox", { name, exact: true });
const privateChannel = "p2party-private-group-v1";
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
    if ((role !== "host" || publicSmoke) && !staticRequest(r, origin))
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
      const fingerprint = (description) =>
        description?.sdp
          ?.match(/^a=fingerprint:sha-256 ([0-9A-F:]+)\s*$/im)?.[1]
          ?.toLowerCase();
      window.__groupTransport = async (label) =>
        Promise.all(
          observed
            .filter(
              ({ pc, lanes }) =>
                pc.connectionState === "connected" &&
                lanes.some((l) => l.label === label && l.readyState === "open"),
            )
            .map(async ({ pc }) => {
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
            lanes.push(event.channel),
          );
          const create = pc.createDataChannel.bind(pc);
          pc.createDataChannel = (...args) => {
            const channel = create(...args);
            lanes.push(channel);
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

async function copy(page, name) {
  await page.evaluate(() => {
    window.__groupClipboard = "";
  });
  await button(page, name).click();
  await page.waitForFunction(() => window.__groupClipboard.length > 10);
  return page.evaluate(() => window.__groupClipboard);
}

function assertV5Frames(frames, host) {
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
      "Host sent a frame outside normal sole-member v5 activity",
    );
    assert.ok(
      Object.keys(f).every((k) => keys[f.type].includes(k)),
      "Host sent unexpected signaling fields",
    );
    if (f.type !== "pong" || "protocolVersion" in f)
      assert.equal(f.protocolVersion, 5);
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
    "Missing genuine v5 login or room frame",
  );
  return Object.fromEntries(
    [...new Set(frames.map((f) => f.type))].map((k) => [
      k,
      frames.filter((f) => f.type === k).length,
    ]),
  );
}

/** Drive the website itself. The server harness supplies a live SQL checkpoint. */
export async function exercisePrivateGroup({
  origin,
  signaling,
  checkpoint,
  entry = "named",
  fileUrl,
  directGuests = true,
  useStun = false,
  publicSmoke = false,
}) {
  if (publicSmoke) {
    assert.ok(
      origin === "https://p2party.com" &&
        entry === "standalone" &&
        directGuests &&
        useStun,
    );
    assert.equal(signaling, "wss://signaling.p2party.com/ws");
  } else {
    assert.ok(["localhost", "127.0.0.1"].includes(new URL(origin).hostname));
    assert.ok(["localhost", "127.0.0.1"].includes(new URL(signaling).hostname));
  }
  const browser = await chromium.launch(
    publicSmoke
      ? {}
      : {
          args: [
            "--disable-features=WebRtcHideLocalIpsWithMdns",
            "--allow-loopback-in-peer-connection",
            "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1",
          ],
        },
  );
  try {
    const roles = ["host", "guest1", "guest2"];
    const participants = await Promise.all(
      roles.map((role) =>
        participant(browser, origin, signaling, role, publicSmoke),
      ),
    );
    const [host, ...guests] = participants;
    const offline = entry === "offline";
    if (offline) assert.equal(new URL(fileUrl).protocol, "file:");
    await host.page.goto(offline ? fileUrl : origin + "/");
    if (!offline) await button(host.page, "Create a room").click();
    if (entry === "named") {
      await button(host.page, "Create room").click();
      await host.page.locator("[data-room-invite-name]").waitFor();
      assertV5Frames(host.evidence.signals, await checkpoint());
      const connection = host.page.locator("details.room-connection");
      if (!(await connection.evaluate((d) => d.open)))
        await connection.locator("summary").click();
      await button(connection, "Host a private group").click();
    } else {
      if (!offline)
        await host.page
          .getByText("Other ways to connect", { exact: true })
          .click();
      await button(host.page, "Host a private group").click();
      await checkpoint();
    }
    async function chooseStun(page) {
      if (!useStun) return;
      await page
        .getByText("Connecting from different networks?", { exact: true })
        .click();
      const checkbox = page.getByRole("checkbox", {
        name: "Ask p2party’s STUN service for my public address",
        exact: true,
      });
      assert.equal(
        await checkbox.isChecked(),
        false,
        "External STUN must require opt-in for each fresh participant",
      );
      await checkbox.check();
    }
    await chooseStun(host.page);
    await button(host.page, "Create two invitations").click();
    const contacts = [];
    for (const [i, guest] of guests.entries()) {
      const seat = i + 1;
      const invitation = new URL(
        await copy(host.page, "Copy invitation for guest " + seat),
      );
      assert.ok(
        invitation.origin === "https://p2party.com" &&
          invitation.pathname === "/" &&
          !invitation.search &&
          invitation.hash.length > 100,
        "Expect a private homepage invitation carried only in the fragment",
      );
      if (offline) {
        await guest.page.goto(fileUrl);
        await button(guest.page, "Read a private invitation").click();
        await textbox(guest.page, "Private group invitation").fill(
          invitation.href,
        );
        await button(guest.page, "Read invitation").click();
      } else {
        await guest.page.goto(origin + "/" + invitation.hash);
      }
      const direct = guest.page.getByRole("checkbox", {
        name: "Allow a direct connection to the other guest",
        exact: true,
      });
      if (directGuests) await direct.check();
      else await direct.uncheck();
      await chooseStun(guest.page);
      await button(guest.page, "Join private group").click();
      contacts.push(await copy(guest.page, "Copy my contact"));
    }
    // Pass each public card independently to its verifier. Only the Playwright
    // controller simulates the private out-of-band exchanges between people.
    for (const [i, guest] of guests.entries()) {
      const seat = i + 1,
        other = 2 - i;
      await textbox(host.page, "Guest " + seat + " contact code").fill(
        contacts[i],
      );
      await button(host.page, "Verify guest " + seat).click();
      await textbox(guest.page, "Guest " + other + " contact code").fill(
        contacts[1 - i],
      );
      await button(guest.page, "Verify guest " + other).click();
    }
    for (const [i, guest] of guests.entries()) {
      const seat = i + 1;
      const reply = await copy(guest.page, "Copy reply to host");
      await textbox(host.page, "Guest " + seat + " reply code").fill(reply);
      await button(host.page, "Accept guest " + seat + " reply").click();
    }
    await Promise.all(
      participants.map(({ page }) =>
        page
          .getByRole("heading", {
            name: "All three people are connected",
            exact: true,
          })
          .waitFor({ timeout: 45000 }),
      ),
    );
    const modeMessage = directGuests
      ? "Guests are connected directly."
      : "Guest messages pass through the host.";
    await Promise.all(
      participants.map(({ page }) =>
        page
          .getByText(modeMessage, { exact: true })
          .waitFor({ timeout: 45000 }),
      ),
    );
    async function readLinks(person, expectedDegree) {
      await person.page.waitForFunction(
        async ({ label, expectedDegree }) =>
          (await window.__groupTransport(label)).length === expectedDegree,
        { label: privateChannel, expectedDegree },
        { timeout: 30000, polling: 150 },
      );
      const links = await person.page.evaluate(
        (label) => window.__groupTransport(label),
        privateChannel,
      );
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
    const topology = await Promise.all(
      participants.map((person, i) =>
        readLinks(person, i === 0 || directGuests ? 2 : 1),
      ),
    );
    assert.ok(
      reciprocal(topology[0], topology[1]) &&
        reciprocal(topology[0], topology[2]),
      "Each guest must have a physical host link",
    );
    assert.equal(
      reciprocal(topology[1], topology[2]),
      directGuests,
      "Guest-to-guest link differs from their permissions",
    );
    const selectedIceLinks = [];
    for (const [left, right] of [
      [0, 1],
      [0, 2],
      [1, 2],
    ]) {
      const link = topology[left].find((a) =>
        topology[right].some(
          (b) => a.local === b.remote && a.remote === b.local,
        ),
      );
      if (link)
        selectedIceLinks.push({
          from: roles[left],
          to: roles[right],
          local: link.localCandidateType ?? "unreported",
          remote: link.remoteCandidateType ?? "unreported",
        });
    }
    async function deliver(sender, name, recipients) {
      const text = randomUUID();
      const conversation = sender.page.getByRole("region", {
        name: "Group conversation",
      });
      await textbox(conversation, "Message").fill(text);
      await button(conversation, "Send").click();
      await Promise.all(
        recipients.map(async ({ page }) => {
          const item = page
            .getByRole("list", { name: "Group messages" })
            .getByRole("listitem")
            .filter({ hasText: text });
          await item.waitFor();
          assert.equal(
            await item.locator("strong").innerText(),
            name,
            "Wrong authenticated group sender",
          );
        }),
      );
      // The sending UI commits its own row only after every intended peer
      // returns a matching authenticated acknowledgment.
      const sent = conversation
        .getByRole("list", { name: "Group messages" })
        .getByRole("listitem")
        .filter({ hasText: text });
      await sent.waitFor();
      assert.equal(await sent.locator("strong").innerText(), name + " · You");
      return recipients.length;
    }
    let confirmedDeliveries = 0;
    for (const [i, sender] of participants.entries())
      confirmedDeliveries += await deliver(
        sender,
        ["Host", "Guest 1", "Guest 2"][i],
        participants.filter((_, n) => n !== i),
      );
    const registered = await checkpoint();
    let survivingGuestDeliveries = 0;
    if (directGuests) {
      await host.context.close();
      await checkpoint({ hostClosed: true });
      await Promise.all(
        guests.map(({ page }) =>
          page
            .getByRole("heading", {
              name: "The two guests are still connected",
              exact: true,
            })
            .waitFor(),
        ),
      );
      const surviving = await Promise.all(guests.map((g) => readLinks(g, 1)));
      assert.ok(
        reciprocal(...surviving),
        "Only the two guests should remain connected",
      );
      for (const [i, guest] of guests.entries())
        survivingGuestDeliveries += await deliver(guest, "Guest " + (i + 1), [
          guests[1 - i],
        ]);
    }
    const hostFrameCounts =
      entry === "named"
        ? assertV5Frames(host.evidence.signals, registered)
        : {};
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
      if (offline)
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
    return {
      entry,
      browsers: 3,
      physicalWebRtcNeighbors: topology.map((links) => links.length),
      selectedIceLinks,
      confirmedRecipientDeliveries: confirmedDeliveries,
      survivingGuestDeliveries,
      directGuests,
      httpRequestsByBrowser: participants.map((p) => p.evidence.httpRequests),
      offOriginHttpRequestsByBrowser: participants.map(
        (p) => p.evidence.offOriginHttp,
      ),
      gatheredLocalCandidateTypes: [
        ...new Set(topology.flat().flatMap((l) => l.gatheredCandidateTypes)),
      ],
      selectedIceCandidateTypes: [
        ...new Set(
          topology
            .flat()
            .flatMap((l) => [l.localCandidateType, l.remoteCandidateType]),
        ),
      ],
      guestSignalingWebSockets: 0,
      guestSignalingHttpRequests: 0,
      configuredStun: useStun ? publicStun : null,
      hostFrameCounts,
    };
  } finally {
    await browser.close();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const publicSmoke = process.env.P2PARTY_PUBLIC_PRIVATE_GROUP_SMOKE === "1";
  const file = process.env.P2PARTY_PRIVATE_GROUP_FILE;
  assert.ok(
    publicSmoke !== Boolean(file),
    "Set P2PARTY_PUBLIC_PRIVATE_GROUP_SMOKE=1 for the public website or P2PARTY_PRIVATE_GROUP_FILE to test a downloaded client",
  );
  const result = await exercisePrivateGroup({
    entry: publicSmoke ? "standalone" : "offline",
    origin: publicSmoke ? "https://p2party.com" : "http://127.0.0.1",
    signaling: publicSmoke
      ? "wss://signaling.p2party.com/ws"
      : "ws://127.0.0.1:53101/ws",
    fileUrl: file && pathToFileURL(resolve(file)).href,
    directGuests: true,
    useStun: publicSmoke,
    publicSmoke,
    checkpoint: async () => undefined,
  });
  console.log("PRIVATE_GROUP_BROWSER " + JSON.stringify(result));
}
