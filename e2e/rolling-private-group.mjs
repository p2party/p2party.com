import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  assertGroupNetwork,
  assertNamedFrames,
  button,
  copy,
  downloadHash,
  deliver,
  groupBrowser,
  openGroup,
  openInvitation,
  participant,
  publicStun,
  reciprocal,
  textbox,
  transcript,
} from "./private-group-browser.mjs";

const names = [
  "River",
  "Oak",
  "Fern",
  "Ash",
  "Reed",
  "Elm",
  "Pine",
  "Bay",
  "Cedar",
];
const channel = "p2party-incremental-group-v5";

async function enterGroup(person, founder, offline) {
  const { page } = person;
  await textbox(page, "Your display name (optional)").fill(person.name);
  assert.equal(await page.evaluate(() => window.__groupConnectionCount()), 0);
  const privacy = page.getByRole("group", { name: "Connection" });
  assert.equal(await privacy.isVisible(), true);
  const lookup = privacy.getByRole("checkbox", {
    name: /Use an address lookup/,
    includeHidden: true,
  });
  assert.equal(await lookup.isChecked(), !offline);
  const explicitLookup =
    person.lookup !== undefined && person.lookup !== !offline;
  if (explicitLookup || person.inviterOnly) {
    if (explicitLookup) await lookup.setChecked(person.lookup);
    if (person.inviterOnly)
      await privacy
        .getByRole("checkbox", {
          name: /Connect only to my inviter/,
        })
        .check();
  }
  if (!founder) {
    assert.equal(
      await page.getByRole("button", { name: /^Join (through|with)/ }).count(),
      0,
    );
    assert.equal(await button(page, "Join").count(), 1);
  }
  await button(page, founder ? "Create room" : "Join").click();
}

async function checkMembers(group, coordinator, paused = []) {
  const expected = [...group, ...paused].map((p) => p.name).sort();
  await Promise.all(
    group.map(({ page }) =>
      page.waitForFunction(
        ({ expected, coordinator }) => {
          const roster = document.querySelector(
            'ul[aria-label="Room members"]',
          );
          const names = Array.from(
            roster?.children ?? [],
            (el) => el.textContent.split(" · ")[0],
          ).sort();
          // The roster marks the member who hosts.
          const host = Array.from(
            roster?.children ?? [],
            (el) => el.textContent,
          ).find((text) => text.endsWith(" · Host"));
          return (
            JSON.stringify(names) === JSON.stringify(expected) &&
            host?.split(" · ")[0] === coordinator
          );
        },
        { expected, coordinator: coordinator.name },
        { timeout: 45000 },
      ),
    ),
  );
}

// Only reciprocal native DTLS links with open SCTP channels count. Fingerprints
// remain in process. Summaries contain counts and no connection addresses.
async function physicalGraph(group) {
  const rows = await Promise.all(
    group.map(({ page }) =>
      page.evaluate((label) => window.__groupEdges(label), channel),
    ),
  );
  for (const row of rows)
    assert.ok(
      row.every(
        (edge) =>
          edge.sctp === "connected" &&
          edge.local &&
          edge.remote &&
          edge.local !== edge.remote,
      ),
    );
  return rows.map((row, i) =>
    rows.flatMap((other, j) => (i !== j && reciprocal(row, other) ? [j] : [])),
  );
}

function connected(graph, excluded = []) {
  const remaining = graph.map((_, i) => i).filter((i) => !excluded.includes(i));
  if (!remaining.length) return true;
  const seen = new Set([remaining[0]]);
  for (const i of seen)
    for (const j of graph[i]) if (!excluded.includes(j)) seen.add(j);
  return seen.size === remaining.length;
}

async function checkPaths(
  group,
  coordinator,
  inviterOnly,
  requireTwoLosses = false,
) {
  const host = group.indexOf(coordinator);
  const until = Date.now() + 45000;
  let graph;
  do {
    graph = await physicalGraph(group);
    if (
      graph[host].length === group.length - 1 &&
      (inviterOnly
        ? graph.every((edges, i) => i === host || edges.length === 1)
        : connected(graph, [host]) &&
          (!requireTwoLosses ||
            graph.every((_, i) => i === host || connected(graph, [host, i]))))
    )
      break;
    await delay(120);
  } while (Date.now() < until);
  assert.equal(
    graph[host].length,
    group.length - 1,
    "Coordinator cannot reach every member",
  );
  if (inviterOnly)
    assert.ok(
      graph.every((e, i) => i === host || e.length === 1),
      "Strict privacy allowed an extra address exchange",
    );
  else {
    assert.ok(
      connected(graph, [host]),
      "Removing the host physically isolates surviving members",
    );
    if (requireTwoLosses)
      assert.ok(
        graph.every((_, i) => connected(graph, [host, i])),
        "The room depends on a single standby",
      );
  }
  for (const p of group) {
    const urls = await p.page.evaluate(() => window.__groupIceUrls());
    assert.ok(
      urls.every((url) => p.permitsLookup && url === publicStun),
      "Unexpected address lookup service",
    );
  }
  return graph;
}

async function standbyPair(group) {
  if (group.length !== 2) return;
  await Promise.all(
    group.map((p) =>
      p.page
        .locator('ul[aria-label="Room members"][data-standby-ready]')
        .waitFor({ state: "attached", timeout: 20000 }),
    ),
  );
}

async function everyoneSends(group) {
  let total = 0;
  if (group.length > 1)
    for (const p of group)
      total += await deliver(
        p,
        p.name,
        group.filter((q) => q !== p),
      );
  return total;
}

async function checkMobileConversation(page) {
  const original = page.viewportSize();
  const draft = textbox(page, "Message");
  const messages = transcript(page);
  const afterLayout = () =>
    page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
  for (const [width, height] of [
    [320, 568],
    [390, 360],
    [667, 220],
  ]) {
    await page.setViewportSize({ width, height });
    await afterLayout();
    await messages.evaluate((node) => {
      node.scrollTop = node.scrollHeight;
    });
    await afterLayout();
    await draft.fill("One line\nTwo lines\nThree lines");
    await afterLayout();
    const layout = await messages.evaluate((node) => {
      const last = node.lastElementChild.getBoundingClientRect();
      const box = node.getBoundingClientRect();
      return {
        height: box.height,
        latest: last.bottom <= box.bottom + 1 && last.bottom > box.top,
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
    assert.ok(layout.height >= 55 && layout.latest, JSON.stringify(layout));
    assert.ok(layout.overflow <= 1, JSON.stringify({ width, height, layout }));
    for (const name of [
      "Attach files",
      "Record a voice message",
      "Send message",
    ]) {
      assert.ok(
        await button(page, name).evaluate((node) => {
          const { x, y, width, height } = node.getBoundingClientRect();
          return (
            width >= 44 &&
            height >= 44 &&
            node.contains(
              document.elementFromPoint(x + width / 2, y + height / 2),
            )
          );
        }),
        name,
      );
    }
    await draft.fill("");
  }
  // Someone reading older messages keeps their place when the draft grows.
  // A reader scrolls with the wheel; a scroll nobody made is taken for the
  // browser correcting its layout and the room returns to the newest.
  await messages.hover();
  await page.mouse.wheel(0, -100000);
  await page.waitForFunction(
    (node) => node.scrollTop <= 1,
    await messages.elementHandle(),
  );
  await afterLayout();
  assert.ok(
    await messages.evaluate(
      (node) => node.scrollHeight - node.clientHeight > 24,
    ),
  );
  await draft.fill("First line\nSecond line\nThird line");
  await afterLayout();
  assert.ok(await messages.evaluate((node) => node.scrollTop <= 1));
  await draft.fill("");
  await page.setViewportSize(original);
}

// Use the UI and the downloaded bytes at each peer. In inviter-only mode a
// guest can only reach the other guest through the coordinator.
async function attachments(group) {
  const [, sender] = group;
  const recipients = group.filter((person) => person !== sender);
  const bytes = randomBytes(2 * 1024 * 1024 + 519);
  const filename = "group-transfer.bin";
  const picture = await readFile(
    new URL("../public/icon-192.png", import.meta.url),
  );

  const guest = recipients.at(-1).page;
  await guest.evaluate(() => {
    if (typeof window.showSaveFilePicker !== "function") return;
    window.showSaveFilePicker = async ({ suggestedName }) => ({
      async createWritable() {
        const parts = [];
        return new WritableStream({
          write(bytes) {
            parts.push(bytes);
          },
          async close() {
            const digest = await crypto.subtle.digest(
              "SHA-512",
              await new Blob(parts).arrayBuffer(),
            );
            window.__savedGroupFile = {
              suggestedName,
              hash: new Uint8Array(digest).toHex(),
            };
          },
        });
      },
    });
  });
  await sender.page.locator(".chat-composer input[type=file]").setInputFiles([
    {
      name: filename,
      mimeType: "application/octet-stream",
      buffer: bytes,
    },
    { name: "group-picture.png", mimeType: "image/png", buffer: picture },
  ]);
  const expected = createHash("sha512").update(bytes).digest("hex");
  for (const digest of await Promise.all(
    group.map((person) => downloadHash(person.page, filename)),
  ))
    assert.equal(digest, expected);

  // A file's card opens its menu: open it, download it, save it elsewhere.
  const card = transcript(guest)
    .getByRole("button", { name: /group-picture\.png/u })
    .last();
  const action = (name) => guest.getByRole("menuitem", { name, exact: true });
  await card.click();
  const [viewer] = await Promise.all([
    guest.waitForEvent("popup"),
    action("Open file").click(),
  ]);
  try {
    await viewer.waitForFunction(
      () =>
        location.protocol === "blob:" &&
        document.images[0]?.naturalWidth === 192 &&
        !window.opener,
    );
  } finally {
    await viewer.close();
  }
  await card.click();
  await action("Download file").waitFor();
  if (await action("Save as…").count()) {
    await action("Save as…").click();
    await guest.waitForFunction(() => window.__savedGroupFile);
    assert.deepEqual(await guest.evaluate(() => window.__savedGroupFile), {
      suggestedName: "group-picture.png",
      hash: createHash("sha512").update(picture).digest("hex"),
    });
  } else await guest.keyboard.press("Escape");

  const dropped = "An attachment dropped into the group conversation.";
  await sender.page.waitForFunction(() =>
    document.querySelector('button[aria-label="Attach files"]:enabled'),
  );
  // Anywhere over the room takes the drop.
  const target = transcript(sender.page);
  const drag = (type) =>
    target.evaluate(
      (element, { type, text }) => {
        const data = new DataTransfer();
        data.items.add(
          new File([text], "group-drop.txt", { type: "text/plain" }),
        );
        return element.dispatchEvent(
          new DragEvent(type, {
            bubbles: true,
            cancelable: true,
            dataTransfer: data,
          }),
        );
      },
      { type, text: dropped },
    );
  assert.equal(await drag("dragenter"), false);
  await sender.page.getByText("Drop to send", { exact: true }).waitFor();
  assert.equal(await drag("drop"), false);
  for (const hash of await Promise.all(
    recipients.map((person) => downloadHash(person.page, "group-drop.txt")),
  ))
    assert.equal(hash, createHash("sha512").update(dropped).digest("hex"));

  // The recorder and encoder run unchanged. Supply a synthetic microphone
  // inside the browser so this smoke never asks to use a physical device.
  await sender.page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext();
      await context.resume();
      const tone = context.createOscillator(),
        output = context.createMediaStreamDestination();
      tone.connect(output);
      tone.start();
      return output.stream;
    };
  });
  const mic = button(sender.page, "Record a voice message");
  await mic.click();
  await sender.page.waitForFunction(
    () =>
      document
        .querySelector('[aria-label="Record a voice message"]')
        ?.getAttribute("aria-pressed") === "true",
  );
  await delay(350);
  await mic.click();
  const voice = sender.page.locator('audio[aria-label^="Play recording-"]');
  await voice.waitFor({ timeout: 45_000 });
  const voiceName = (await voice.getAttribute("aria-label")).slice(5);
  const hashes = await Promise.all(
    group.map((person) => downloadHash(person.page, voiceName)),
  );
  assert.equal(new Set(hashes).size, 1);
  for (const { page } of recipients) {
    await page.locator('audio[aria-label^="Play recording-"]').evaluate(
      (player) =>
        new Promise((resolve, reject) => {
          player.onloadeddata = resolve;
          player.onerror = () =>
            reject(Error("Received recording did not decode"));
          player.load();
        }),
    );
  }
  return {
    bytes: bytes.length,
    recipients: recipients.length,
    recordingDecoded: true,
  };
}

// Only the host's menu offers Invite to room.
const invitesFrom = (page) => button(page, "Invite to room");

/** Open the host's invitation from the menu and start one for a guest. */
async function startInvitation(page) {
  await invitesFrom(page).click();
  await button(page, "Invite someone").click();
  // The invitation stays on the page until its reply is admitted.
  await button(page.getByRole("dialog"), "Close").click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
}

async function currentCoordinator(group, paused) {
  const coordinator = await Promise.any(
    group.map(async (p) => {
      await invitesFrom(p.page).waitFor({ timeout: 60000 });
      return p;
    }),
  );
  await checkMembers(group, coordinator, paused);
  assert.deepEqual(
    await Promise.all(group.map((p) => invitesFrom(p.page).isVisible())),
    group.map((p) => p === coordinator),
  );
  return coordinator;
}

async function checkHostedInvitation(visitor, origin, invitation) {
  const { page } = visitor;
  await page.setViewportSize({ width: 390, height: 700 });
  const open = async (fragment, heading) => {
    await page.goto("about:blank");
    await page.goto(origin + "/" + fragment);
    await page.getByRole("heading", { name: heading, exact: true }).waitFor();
    assert.equal(new URL(page.url()).hash, "");
    assert.equal(await page.evaluate(() => window.__groupConnectionCount()), 0);
    assert.equal(await button(page, "Copy reply").count(), 0);
    assert.equal(await button(page, "Join").count(), 0);
  };
  await open(invitation.hash, "This invitation opens in the offline app");
  const download = page.getByRole("link", {
    name: "Download the offline app",
  });
  assert.equal(
    await download.getAttribute("href"),
    "/downloads/private-group.html",
  );
  assert.equal(await download.getAttribute("download"), "private-group.html");
  for (const control of [button(page, "Copy invitation"), download]) {
    assert.ok(
      await control.evaluate((node) => {
        const r = node.getBoundingClientRect();
        return (
          r.width > 0 &&
          r.height > 0 &&
          node.contains(
            document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
          )
        );
      }),
    );
  }
  const copied = await copy(page, "Copy invitation");
  assert.ok(
    copied === invitation.href,
    "The offline reader needs the complete original invitation",
  );
  const [prefix, payload] = invitation.hash.split(".");
  const fields = JSON.parse(
    Buffer.from(payload, "base64url").toString("ascii"),
  );
  fields[5] = Date.now() - 1000;
  await open(
    prefix + "." + Buffer.from(JSON.stringify(fields)).toString("base64url"),
    "This invitation has expired",
  );
  for (const retired of [
    "#p2party-private-group-v3.retired",
    "#p2party-private-group-v4.retired",
    "#p2party-group-blind-v2.retired",
  ])
    await open(retired, "This invitation uses an older room format");
  assertGroupNetwork([visitor], "standalone");
  return new URL(copied);
}

export async function exerciseRollingGroup({
  origin,
  signaling,
  entry,
  fileUrl = new URL("../dist/downloads/private-group.html", import.meta.url)
    .href,
  checkpoint,
  publicSmoke = false,
  participantCount = 4,
  stun = "default",
  stockIce = publicSmoke,
  engines = ["chromium"],
  inviterOnly = false,
  departure = "abrupt",
  churn = 0,
}) {
  assert.ok(Number.isSafeInteger(participantCount) && participantCount >= 2);
  assert.ok(Number.isSafeInteger(churn) && churn >= 0);
  assert.ok(["default", "none", "all", "founder"].includes(stun));
  assert.ok(["abrupt", "planned", "two-losses"].includes(departure));
  if (departure === "two-losses")
    assert.ok(participantCount >= 5 && !inviterOnly);
  if (publicSmoke) assert.equal(entry, "standalone");
  assert.ok(engines.length > 0);
  const browsers = new Map();
  const people = [];
  assert.ok(["offline", "named", "standalone"].includes(entry));
  try {
    const profileFor = async (engine, role) => {
      if (!browsers.has(engine))
        browsers.set(
          engine,
          await groupBrowser(origin, signaling, publicSmoke, stockIce, engine),
        );
      return participant(
        browsers.get(engine),
        origin,
        signaling,
        role,
        publicSmoke,
      );
    };
    let webHost,
      hostedGuest,
      hostFrameCounts = {};
    // The website no longer opens a group setup without starting it, and a
    // named room no longer starts a member-kept one: Create a room starts the
    // room at once. The saved client hosts this group; the website still
    // checks how it answers the client's invitations.
    assert.notEqual(entry, "named", "Start member-kept rooms from Create");
    if (entry !== "offline")
      hostedGuest = await profileFor(engines[0], "guest");
    const makeMember = async () => {
      const i = people.length;
      const profile = await profileFor(
        engines[i % engines.length],
        i ? "guest" : "host",
      );
      const lookup =
        stun === "default"
          ? undefined
          : stun === "all" || (i === 0 && stun === "founder");
      const person = {
        ...profile,
        name: names[i] ?? "Member " + (i + 1),
        lookup,
        permitsLookup: lookup ?? false,
        inviterOnly: inviterOnly && i > 0,
      };
      people.push(person);
      return person;
    };
    const founder = await makeMember();
    const live = [founder];
    const paused = [];
    await openGroup(founder, { origin, entry: "offline", fileUrl, checkpoint });
    await enterGroup(founder, true, true);
    await checkMembers(live, founder);
    let firstInvitation = true;
    async function invite(coordinator) {
      const guest = await makeMember();
      if (!firstInvitation) await startInvitation(coordinator.page);
      let card = new URL(await copy(coordinator.page, "Copy invitation"));
      assert.ok(
        card.origin === "https://p2party.com" &&
          card.pathname === "/" &&
          !card.search &&
          card.hash.length > 100,
      );
      if (firstInvitation && hostedGuest)
        card = await checkHostedInvitation(hostedGuest, origin, card);
      firstInvitation = false;
      await openInvitation(guest, card, { origin, entry: "offline", fileUrl });
      await enterGroup(guest, false, true);
      const reply = await copy(guest.page, "Copy reply");
      await textbox(coordinator.page, "Guest reply").fill(reply);
      await button(coordinator.page, "Admit guest").click();
      live.push(guest);
      await checkMembers(live, coordinator, paused);
      return guest;
    }
    while (live.length < participantCount) {
      if (live.length !== 2 || entry !== "standalone") {
        await invite(founder);
        continue;
      }
      const page = live[1].page;
      const draft = page.getByRole("textbox", { name: "Message", exact: true });
      await draft.fill("Keep this draft through the join");
      const sample = await draft.evaluateHandle((input) => {
        const bottom = input.getBoundingClientRect().bottom;
        const state = { maxShift: 0, blurred: false, disabled: false };
        let frame;
        const inspect = () => {
          state.maxShift = Math.max(
            state.maxShift,
            Math.abs(input.getBoundingClientRect().bottom - bottom),
          );
          state.blurred ||= document.activeElement !== input;
          state.disabled ||= input.disabled;
          frame = requestAnimationFrame(inspect);
        };
        inspect();
        return () => {
          cancelAnimationFrame(frame);
          return state;
        };
      });
      await invite(founder);
      const duringJoin = await sample.evaluate((finish) => finish());
      await sample.dispose();
      assert.equal(duringJoin.blurred, false);
      assert.equal(duringJoin.disabled, false);
      assert.ok(duringJoin.maxShift <= 1, JSON.stringify(duringJoin));
      assert.equal(
        await draft.inputValue(),
        "Keep this draft through the join",
      );
      await draft.fill("");
    }
    const graph = await checkPaths(
      live,
      founder,
      inviterOnly,
      departure === "two-losses",
    );
    const directLinks = graph.reduce((n, e) => n + e.length, 0) / 2;
    if (participantCount >= 10)
      assert.ok(
        directLinks < (participantCount * (participantCount - 1)) / 2,
        "A large room should not need a connection for every pair",
      );
    await standbyPair(live);
    const before = await everyoneSends(live);
    const fileDelivery =
      participantCount === 3 ? await attachments(live) : undefined;
    if (entry === "standalone" && !publicSmoke && participantCount === 3) {
      await checkMobileConversation(founder.page);
      await checkMobileConversation(live[1].page);
    }
    if (participantCount === 2) {
      const { verifyPrivateGroupChatHistory } =
        await import("./private-group-chat-history.mjs");
      await verifyPrivateGroupChatHistory(live[0].page, live[1].page);
    }
    const registered = await checkpoint();
    if (webHost) {
      if (entry === "named")
        hostFrameCounts = assertNamedFrames(
          webHost.evidence.signals,
          registered,
        );
      assertGroupNetwork([webHost], entry);
    }
    for (let i = 0; i < churn; i++) {
      const temporary = await invite(founder);
      await button(temporary.page, "Leave room").click();
      live.pop();
      await checkMembers(live, founder);
      await temporary.context.close();
    }
    if (churn) {
      const late = await invite(founder);
      await deliver(
        late,
        late.name,
        live.filter((p) => p !== late),
      );
      await checkPaths(live, founder, false);
    }
    // A real tab close removes its ephemeral key, transport and all edges. The
    // test never picks the replacement or supplies a ballot on a browser's behalf.
    const start = performance.now();
    const lost = [founder];
    if (departure === "two-losses") {
      // Backup hubs have links to every survivor. Let the room itself advertise
      // its ranked primary so this exercises losing the first choice as well.
      const id = await founder.page
        .locator('ul[aria-label="Room members"]')
        .getAttribute("data-successor");
      const standby = live.find((p) => p.name === id);
      assert.ok(standby && standby !== founder);
      lost.push(standby);
    }
    if (departure === "planned")
      await button(founder.page, "Leave room").click();
    if (departure !== "planned")
      await Promise.all(lost.map((p) => p.context.close()));
    for (const p of lost) live.splice(live.indexOf(p), 1);
    // The named host keeps its original registration while the saved client chats.
    await webHost?.context.close();
    const common = {
      fileDelivery,
      entry,
      manualExchangeClient: "offline",
      hostedGuidanceChecked: Boolean(hostedGuest),
      simultaneousMembers: participantCount,
      engines,
      directLinks,
      confirmedDeliveriesBeforeExit: before,
      departure,
      hostFrameCounts,
      lookupPolicy: stun,
      inviterOnly,
    };
    if (inviterOnly && live.length > 1) {
      await Promise.all(
        live.map(async (p) => {
          await textbox(p.page, "Message").fill("Keep this draft offline");
          await p.page.waitForFunction(
            (label) =>
              window.__groupLinkCount(label) === 0 &&
              document.querySelector('button[aria-label="Send message"]')
                ?.disabled,
            channel,
            { timeout: 50000 },
          );
        }),
      );
      assert.ok(
        (
          await Promise.all(live.map((p) => invitesFrom(p.page).isVisible()))
        ).every((v) => !v),
      );
      assertGroupNetwork(people, "offline");
      await checkpoint({ hostClosed: true });
      return { ...common, isolatedStar: true };
    }
    if (departure !== "planned") paused.push(...lost);
    const next = await currentCoordinator(live, paused);
    const coordinatorChangeMs = Math.round(performance.now() - start);
    if (departure === "planned") await founder.context.close();
    await checkpoint({ hostClosed: true });
    const after = await everyoneSends(live);
    await invite(next);
    const restoredGraph = await checkPaths(live, next, inviterOnly);
    await standbyPair(live);
    const withReplacement = await everyoneSends(live);
    let ordinaryMemberDegree;
    let afterOrdinaryExit;
    if (participantCount >= 3 && !inviterOnly) {
      // In a larger room choose a peripheral participant on purpose. Fewer
      // neighbors than a quorum must not freeze everybody's text and invites.
      const departingIndex = restoredGraph
        .map((neighbors, i) => ({ degree: neighbors.length, i }))
        .filter(({ i }) => live[i] !== next)
        .sort((a, b) => a.degree - b.degree)[0].i;
      ordinaryMemberDegree = restoredGraph[departingIndex].length;
      if (participantCount >= 10)
        assert.ok(ordinaryMemberDegree < Math.floor(live.length / 2) + 1);
      const departing = live[departingIndex];
      await departing.context.close();
      live.splice(live.indexOf(departing), 1);
      paused.push(departing);
      await checkMembers(live, next, paused);
      afterOrdinaryExit = await everyoneSends(live);
      // The room can invite again.
      await invitesFrom(next.page).click();
      await button(next.page, "Invite someone").waitFor();
      await button(next.page.getByRole("dialog"), "Close").click();
    }
    await checkpoint({ hostClosed: true });
    assertGroupNetwork(people, "offline");
    const epochs = await Promise.all(
      live.map((p) =>
        p.page
          .locator('ul[aria-label="Room members"]')
          .getAttribute("data-membership-epoch"),
      ),
    );
    assert.ok(
      epochs.every((epoch) => epoch === epochs[0] && /^\d+$/.test(epoch ?? "")),
    );
    const certifiedChangesObserved = Number(epochs[0]);
    if (churn)
      assert.ok(certifiedChangesObserved >= participantCount + churn * 2);
    return {
      ...common,
      coordinatorChangeMs,
      confirmedDeliveriesAfterExit: after,
      confirmedDeliveriesIncludingReplacement: withReplacement,
      ordinaryMemberDegree,
      confirmedDeliveriesAfterOrdinaryExit: afterOrdinaryExit,
      certifiedChangesObserved,
      totalParticipants: people.length,
      guestSignalingWebSockets: 0,
      guestSignalingHttpRequests: 0,
      httpRequestsByBrowser: people.map((p) => p.evidence.httpRequests),
    };
  } finally {
    await Promise.all([...browsers.values()].map((browser) => browser.close()));
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const publicSmoke = process.env.P2PARTY_PUBLIC_PRIVATE_GROUP_SMOKE === "1";
  const file = process.env.P2PARTY_PRIVATE_GROUP_FILE;
  const localSite =
    !file && !publicSmoke && process.env.APP_URL
      ? new URL(process.env.APP_URL)
      : undefined;
  assert.equal(
    Number(publicSmoke) + Number(Boolean(file)) + Number(Boolean(localSite)),
    1,
    "Choose the loopback preview, the static public smoke, or the downloaded client",
  );
  if (localSite)
    assert(localSite.hostname === "127.0.0.1" && Number(localSite.port) > 5000);
  const result = await exerciseRollingGroup({
    origin: publicSmoke
      ? "https://p2party.com"
      : (localSite?.origin ?? "http://127.0.0.1"),
    signaling: publicSmoke
      ? "wss://signaling.p2party.com/ws"
      : (process.env.SIGNALING_URL ?? "ws://127.0.0.1:53101/ws"),
    entry: file ? "offline" : "standalone",
    fileUrl: file && pathToFileURL(resolve(file)).href,
    publicSmoke,
    participantCount: Number(process.env.P2PARTY_GROUP_SIZE ?? 4),
    stun: process.env.P2PARTY_GROUP_STUN ?? "default",
    stockIce: publicSmoke || process.env.P2PARTY_STOCK_ICE === "1",
    engines: process.env.P2PARTY_GROUP_ENGINES?.split(",") ?? ["chromium"],
    inviterOnly: process.env.P2PARTY_INVITER_ONLY === "1",
    departure: process.env.P2PARTY_GROUP_DEPARTURE ?? "abrupt",
    churn: Number(process.env.P2PARTY_GROUP_CHURN ?? 0),
    checkpoint: async () => undefined,
  });
  console.log("ROLLING_GROUP " + JSON.stringify(result));
}
