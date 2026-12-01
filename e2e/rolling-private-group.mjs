import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  assertGroupNetwork,
  assertV5Frames,
  button,
  copy,
  deliver,
  groupBrowser,
  openGroup,
  openInvitation,
  participant,
  publicStun,
  reciprocal,
  textbox,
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
const channel = "p2party-incremental-group-v3";
const prepared =
  "This browser is prepared for the person managing invitations to leave.";

async function enterGroup(person, founder, offline) {
  const { page } = person;
  await textbox(page, "Your display name").fill(person.name);
  assert.equal(await page.evaluate(() => window.__groupConnectionCount()), 0);
  const privacy = page
    .locator("details")
    .filter({ has: page.getByText("Privacy settings", { exact: true }) });
  assert.equal(await privacy.evaluate((element) => element.open), false);
  const lookup = privacy.getByRole("checkbox", {
    name: "Allow an internet address lookup if needed",
    includeHidden: true,
  });
  assert.equal(await lookup.isChecked(), !offline);
  const explicitLookup =
    person.lookup !== undefined && person.lookup !== !offline;
  if (explicitLookup || person.inviterOnly) {
    await privacy.locator("summary").click();
    if (explicitLookup) await lookup.setChecked(person.lookup);
    if (person.inviterOnly)
      await privacy
        .getByRole("checkbox", {
          name: "Share my network address only with the person who invited me",
        })
        .check();
  }
  if (!founder) {
    assert.equal(
      await page.getByRole("button", { name: /^Join (through|with)/ }).count(),
      0,
    );
    assert.equal(await button(page, "Join group").count(), 1);
  }
  await button(page, founder ? "Start group" : "Join group").click();
}

async function checkMembers(group, coordinator) {
  const expected = group.map((p) => p.name).sort();
  await Promise.all(
    group.map(({ page }) =>
      page.waitForFunction(
        ({ expected, coordinator }) => {
          const roster = document.querySelector(
            'ul[aria-label="Group members"]',
          );
          const names = Array.from(
            roster?.children ?? [],
            (el) => el.textContent.split(" · ")[0],
          ).sort();
          return (
            JSON.stringify(names) === JSON.stringify(expected) &&
            document.querySelector('[aria-label="Group coordinator"] strong')
              ?.textContent === coordinator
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
        .getByText(prepared, { exact: true })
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

async function currentCoordinator(group) {
  const coordinator = await Promise.any(
    group.map(async (p) => {
      await button(p.page, "Invite someone").waitFor({ timeout: 60000 });
      return p;
    }),
  );
  await checkMembers(group, coordinator);
  assert.deepEqual(
    await Promise.all(
      group.map((p) => button(p.page, "Invite someone").isVisible()),
    ),
    group.map((p) => p === coordinator),
  );
  return coordinator;
}

export async function exerciseRollingGroup({
  origin,
  signaling,
  entry,
  fileUrl,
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
  const offline = entry === "offline";
  try {
    const makeMember = async () => {
      const i = people.length;
      const engine = engines[i % engines.length];
      if (!browsers.has(engine))
        browsers.set(
          engine,
          await groupBrowser(origin, signaling, publicSmoke, stockIce, engine),
        );
      const browser = browsers.get(engine);
      const profile = await participant(
        browser,
        origin,
        signaling,
        i ? "guest" : entry === "named" ? "namedHost" : "host",
        publicSmoke,
      );
      const lookup =
        stun === "default"
          ? undefined
          : stun === "all" || (i === 0 && stun === "founder");
      const person = {
        ...profile,
        name: names[i] ?? "Member " + (i + 1),
        lookup,
        permitsLookup: lookup ?? !offline,
        inviterOnly: inviterOnly && i > 0,
      };
      people.push(person);
      return person;
    };
    const founder = await makeMember();
    const live = [founder];
    await openGroup(founder, { origin, entry, fileUrl, checkpoint });
    await enterGroup(founder, true, offline);
    await checkMembers(live, founder);
    let firstInvitation = true;
    async function invite(coordinator) {
      const guest = await makeMember();
      if (!firstInvitation)
        await button(coordinator.page, "Invite someone").click();
      firstInvitation = false;
      const card = new URL(await copy(coordinator.page, "Copy invitation"));
      assert.ok(
        card.origin === "https://p2party.com" &&
          card.pathname === "/" &&
          !card.search &&
          card.hash.length > 100,
      );
      await openInvitation(guest, card, { origin, entry, fileUrl });
      await enterGroup(guest, false, offline);
      const reply = await copy(guest.page, "Copy reply");
      await textbox(coordinator.page, "Guest reply").fill(reply);
      await button(coordinator.page, "Admit guest").click();
      live.push(guest);
      await checkMembers(live, coordinator);
      return guest;
    }
    while (live.length < participantCount) await invite(founder);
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
    if (offline && participantCount === 2) {
      const { verifyPrivateGroupChatHistory } =
        await import("./private-group-chat-history.mjs");
      await verifyPrivateGroupChatHistory(live[0].page, live[1].page);
    }
    const registered = await checkpoint();
    const hostFrameCounts =
      entry === "named"
        ? assertV5Frames(founder.evidence.signals, registered)
        : {};
    for (let i = 0; i < churn; i++) {
      const temporary = await invite(founder);
      await button(temporary.page, "Leave group").click();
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
        .locator('[aria-label="Prepared successor"]')
        .textContent();
      const standby = live.find((p) => p.name === id);
      assert.ok(standby && standby !== founder);
      lost.push(standby);
    }
    if (departure === "planned")
      await button(founder.page, "Leave group").click();
    if (departure !== "planned")
      await Promise.all(lost.map((p) => p.context.close()));
    for (const p of lost) live.splice(live.indexOf(p), 1);
    const common = {
      entry,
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
        live.map((p) =>
          p.page.waitForFunction(
            (label) =>
              window.__groupLinkCount(label) === 0 &&
              !!document.querySelector(
                'section[aria-label="Group conversation"] textarea',
              )?.disabled,
            channel,
            { timeout: 50000 },
          ),
        ),
      );
      assert.ok(
        (
          await Promise.all(
            live.map((p) => button(p.page, "Invite someone").isVisible()),
          )
        ).every((v) => !v),
      );
      assertGroupNetwork(people, entry);
      await checkpoint({ hostClosed: true });
      return { ...common, isolatedStar: true };
    }
    const next = await currentCoordinator(live);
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
      await checkMembers(live, next);
      afterOrdinaryExit = await everyoneSends(live);
      await button(next.page, "Invite someone").waitFor();
    }
    await checkpoint({ hostClosed: true });
    assertGroupNetwork(people, entry);
    const epochs = await Promise.all(
      live.map((p) =>
        p.page
          .locator('ul[aria-label="Group members"]')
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
  assert.ok(
    publicSmoke !== Boolean(file),
    "Choose the public website or the downloaded client",
  );
  const result = await exerciseRollingGroup({
    origin: publicSmoke ? "https://p2party.com" : "http://127.0.0.1",
    signaling: publicSmoke
      ? "wss://signaling.p2party.com/ws"
      : "ws://127.0.0.1:53101/ws",
    entry: publicSmoke ? "standalone" : "offline",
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
