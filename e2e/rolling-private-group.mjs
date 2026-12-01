import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  assertGroupNetwork,
  assertV5Frames,
  button,
  chooseStun,
  copy,
  deliver,
  groupBrowser,
  openGroup,
  openInvitation,
  participant,
  publicStun,
  readLinks,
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
const channel = "p2party-incremental-group-v2";

async function enterGroup(person, founder = false) {
  await textbox(person.page, "Your display name").fill(person.name);
  if (!founder)
    assert.equal(
      await person.page.evaluate(() => window.__groupConnectionCount()),
      0,
      "Reading a private invitation must not open a peer connection",
    );
  await chooseStun(person.page, person.stun);
  const action = founder
    ? "Start group"
    : person.allowExtraLinks
      ? "Join with direct connections"
      : "Join through coordinator only";
  await button(person.page, action).click();
}

async function checkMembers(group, coordinator) {
  const expected = group.map((p) => p.name).sort();
  await Promise.all(
    group.map(async ({ page }) => {
      const list = page.locator('ul[aria-label="Group members"]');
      await page.waitForFunction(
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
            document.querySelector('[aria-label="Group coordinator"]')
              ?.textContent ===
              "Coordinator: " + coordinator
          );
        },
        { expected, coordinator: coordinator.name },
        { timeout: 35000 },
      );
      assert.equal(await list.locator("li").count(), expected.length);
    }),
  );
}

async function checkLinks(
  group,
  topologyChoice = "mesh",
  coordinator = group[0],
) {
  const topology = await Promise.all(
    group.map(async (p) => {
      const requireAll = topologyChoice === "mesh" || p === coordinator;
      const minimum = requireAll ? group.length - 1 : 1;
      const maximum =
        !requireAll && topologyChoice === "star" ? 1 : group.length - 1;
      const links = await readLinks(p, minimum, channel, p.stun, maximum);
      const allConfigured = await p.page.evaluate(() =>
        window.__groupIceUrls(),
      );
      assert.ok(
        allConfigured.every((url) => p.stun && url === publicStun),
        "A browser configured an ICE service it never opted into",
      );
      return links;
    }),
  );
  for (let i = 0; i < topology.length; i++) {
    for (let j = 0; j < i; j++) {
      const mustExist =
        topologyChoice === "mesh" ||
        group[i] === coordinator ||
        group[j] === coordinator;
      if (mustExist && !reciprocal(topology[i], topology[j])) {
        const ids = [
          ...new Set(
            topology.flat().flatMap((link) => [link.local, link.remote]),
          ),
        ];
        const matrix = topology.map((row) =>
          row.map((link) => [
            ids.indexOf(link.local),
            ids.indexOf(link.remote),
          ]),
        );
        assert.fail(
          "Missing reciprocal DTLS link between browser " +
            i +
            " and " +
            j +
            "; anonymous edges " +
            JSON.stringify(matrix),
        );
      }
    }
  }
  return topology.reduce(
    (count, row, i) =>
      count +
      topology.slice(0, i).filter((other) => reciprocal(row, other)).length,
    0,
  );
}

async function everyoneSends(group) {
  let count = 0;
  for (const sender of group)
    count += await deliver(
      sender,
      sender.name,
      group.filter((p) => p !== sender),
    );
  return count;
}

// For one guest's broadcast the coordinator is an intended recipient and must
// return its own receipt. Count only sends from it to OTHER guests.
async function observeForwarding(group, topologyChoice) {
  const [coordinator, sender] = group;
  const senderKey = await sender.page.evaluate(
    async (label) => (await window.__groupTransport(label))[0].local,
    channel,
  );
  const outgoing = () =>
    coordinator.page.evaluate(
      ({ label, senderKey }) =>
        window
          .__groupWrites(label)
          .filter((link) => link.remote !== senderKey)
          .reduce((sum, link) => sum + link.records, 0),
      { label: channel, senderKey },
    );
  let before = await outgoing();
  for (let i = 0; i < 10; i++) {
    await new Promise((resolve) => setTimeout(resolve, 150));
    const now = await outgoing();
    if (now === before) break;
    before = now;
  }
  const delivered = await deliver(
    sender,
    sender.name,
    group.filter((p) => p !== sender),
  );
  const forwardedRecords = (await outgoing()) - before;
  if (topologyChoice === "mesh")
    assert.equal(
      forwardedRecords,
      0,
      "Coordinator forwarded a guest broadcast despite direct authenticated links",
    );
  if (topologyChoice === "star")
    assert.ok(
      forwardedRecords >= group.length - 2,
      "Coordinator never carried the broadcast to the other guests",
    );
  return {
    acknowledgedRecipients: delivered,
    coordinatorRecordsToOtherGuests: forwardedRecords,
  };
}

export async function exerciseRollingGroup({
  origin,
  signaling,
  entry,
  fileUrl,
  checkpoint,
  publicSmoke = false,
  participantCount = 4,
  stun = "none",
  stockIce = publicSmoke || stun !== "none",
  topologyChoice = "mesh",
}) {
  assert.ok(
    Number.isInteger(participantCount) &&
      participantCount >= 3 &&
      participantCount <= 8,
  );
  assert.ok(["none", "founder", "all"].includes(stun));
  assert.ok(["mesh", "star", "available"].includes(topologyChoice));
  if (publicSmoke) assert.equal(entry, "standalone");
  const browser = await groupBrowser(origin, signaling, publicSmoke, stockIce);
  const people = [];
  try {
    const makeMember = async () => {
      const i = people.length;
      const profile = await participant(
        browser,
        origin,
        signaling,
        i ? "guest" : entry === "named" ? "namedHost" : "host",
        publicSmoke,
      );
      const person = {
        ...profile,
        name: names[i],
        stun: stun === "all" || (i === 0 && stun === "founder"),
        allowExtraLinks: i === 0 || topologyChoice !== "star",
      };
      people.push(person);
      return person;
    };
    const founder = await makeMember();
    const live = [founder];
    await openGroup(founder, { origin, entry, fileUrl, checkpoint });
    await enterGroup(founder, true);
    await checkMembers(live, founder);
    const invite = async (coordinator) => {
      const guest = await makeMember();
      await button(coordinator.page, "Invite someone").click();
      const invitation = new URL(
        await copy(coordinator.page, "Copy invitation"),
      );
      assert.ok(
        invitation.origin === "https://p2party.com" &&
          invitation.pathname === "/" &&
          !invitation.search &&
          invitation.hash.length > 100,
      );
      await openInvitation(guest, invitation, { origin, entry, fileUrl });
      await enterGroup(guest);
      const reply = await copy(guest.page, "Copy reply");
      await textbox(coordinator.page, "Guest reply").fill(reply);
      await button(coordinator.page, "Admit guest").click();
      live.push(guest);
      await checkMembers(live, coordinator);
      await checkLinks(live, topologyChoice, coordinator);
    };
    while (live.length < participantCount) await invite(founder);
    if (participantCount === 8) {
      const inviteButton = button(founder.page, "Invite someone");
      assert.ok(
        !(await inviteButton.isVisible()) || (await inviteButton.isDisabled()),
      );
    }
    const first = await everyoneSends(live);
    const links = await checkLinks(live, topologyChoice, founder);
    const routingProbe = await observeForwarding(live, topologyChoice);
    const registered = await checkpoint();
    const hostFrameCounts = () =>
      entry === "named"
        ? assertV5Frames(founder.evidence.signals, registered)
        : {};
    const initial = {
      mode: "peer-coordinated",
      entry,
      simultaneousMembers: participantCount,
      topologyChoice,
      directLinksAtCapacity: links,
      confirmedDeliveriesBeforeExit: first,
      routingProbe,
      stun,
      stockIce,
      guestSignalingWebSockets: 0,
      guestSignalingHttpRequests: 0,
    };
    if (topologyChoice !== "mesh") {
      if (topologyChoice === "star") {
        assert.equal(links, participantCount - 1);
        const guests = live.filter((p) => p !== founder);
        for (const guest of guests) {
          const via = guest.page
            .locator('ul[aria-label="Group members"] li')
            .filter({ hasText: /Via coordinator/i });
          assert.equal(await via.count(), participantCount - 2);
        }
        await founder.context.close();
        await Promise.all(
          guests.map(async (p) => {
            await p.page.waitForFunction(
              (label) => window.__groupLinkCount(label) === 0,
              channel,
              { timeout: 45000 },
            );
            await p.page.waitForFunction(
              () =>
                document.querySelector(
                  'section[aria-label="Group conversation"] textarea',
                )?.disabled,
              undefined,
              { timeout: 10000 },
            );
            assert.equal(
              await button(p.page, "Invite someone").isVisible(),
              false,
            );
          }),
        );
        await checkpoint({ hostClosed: true });
      }
      assertGroupNetwork(people, entry);
      return {
        ...initial,
        hostFrameCounts: hostFrameCounts(),
        soleCoordinatorLossVerified: topologyChoice === "star",
        totalParticipants: people.length,
        httpRequestsByBrowser: people.map((p) => p.evidence.httpRequests),
      };
    }

    // Close the original browser, including its sockets and in-memory identity.
    // The test conveys no election message and never assigns a replacement.
    const started = performance.now();
    await founder.context.close();
    live.shift();
    const survivor = await Promise.race(
      live.map(async (p) => {
        await button(p.page, "Invite someone").waitFor({ timeout: 45000 });
        return p;
      }),
    );
    await checkMembers(live, survivor);
    const elapsed = Math.round(performance.now() - started);
    assert.deepEqual(
      await Promise.all(
        live.map((p) => button(p.page, "Invite someone").isVisible()),
      ),
      live.map((p) => p === survivor),
      "Exactly one surviving browser may issue invitations",
    );
    await checkLinks(live);
    const afterExit = await everyoneSends(live);
    await checkpoint({ hostClosed: true });
    await invite(survivor);
    const final = await everyoneSends(live);
    // Losing an ordinary guest must not permanently stop the remaining group
    // from sending whole-group messages. The same coordinator stays in office.
    const departingGuest = live.find((p) => p !== survivor);
    await departingGuest.context.close();
    live.splice(live.indexOf(departingGuest), 1);
    await checkMembers(live, survivor);
    await checkLinks(live);
    const afterGuestExit = await everyoneSends(live);
    await checkpoint({ hostClosed: true });
    assertGroupNetwork(people, entry);
    return {
      ...initial,
      hostFrameCounts: hostFrameCounts(),
      totalParticipants: people.length,
      confirmedDeliveriesAfterExit: afterExit,
      confirmedDeliveriesIncludingReplacement: final,
      confirmedDeliveriesAfterOrdinaryExit: afterGuestExit,
      coordinatorChangeMs: elapsed,
      httpRequestsByBrowser: people.map((p) => p.evidence.httpRequests),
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
    "Select the public website or a downloaded client.",
  );
  const result = await exerciseRollingGroup({
    entry: publicSmoke ? "standalone" : "offline",
    origin: publicSmoke ? "https://p2party.com" : "http://127.0.0.1",
    signaling: publicSmoke
      ? "wss://signaling.p2party.com/ws"
      : "ws://127.0.0.1:53101/ws",
    fileUrl: file && pathToFileURL(resolve(file)).href,
    publicSmoke,
    participantCount: Number(process.env.P2PARTY_GROUP_SIZE ?? 4),
    stockIce: process.env.P2PARTY_STOCK_ICE === "1" ? true : undefined,
    stun: process.env.P2PARTY_GROUP_STUN ?? (publicSmoke ? "all" : "none"),
    topologyChoice: process.env.P2PARTY_GROUP_TOPOLOGY ?? "mesh",
    checkpoint: async () => undefined,
  });
  console.log("ROLLING_GROUP " + JSON.stringify(result));
}
