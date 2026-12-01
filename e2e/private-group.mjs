import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  button,
  textbox,
  groupBrowser,
  openInvitation,
  participant,
  chooseStun,
  copy,
  readLinks,
  reciprocal,
  deliver,
  assertGroupNetwork,
  publicStun,
} from "./private-group-browser.mjs";

const privateChannel = "p2party-private-group-v1";
/** Drive the website itself. The server harness supplies a live SQL checkpoint. */
export async function exercisePrivateGroup({
  origin,
  signaling,
  checkpoint,
  entry = "standalone",
  fileUrl,
  directGuests = true,
  useStun = false,
  publicSmoke = false,
}) {
  if (publicSmoke) assert.ok(entry === "standalone" && directGuests && useStun);
  assert.ok(entry === "offline" || entry === "standalone");
  const browser = await groupBrowser(origin, signaling, publicSmoke);
  let downloaded;
  try {
    const roles = ["host", "guest1", "guest2"];
    const participants = await Promise.all(
      roles.map((role) =>
        participant(browser, origin, signaling, role, publicSmoke),
      ),
    );
    const [host, ...guests] = participants;
    // New groups use the current protocol. This archived host issues genuine
    // independent-contact invitations to guests opening the current client.
    const oldClient = new URL(
      entry === "offline"
        ? "./private-group-v2.html"
        : "/downloads/private-group-v2.html",
      entry === "offline" ? fileUrl : origin,
    );
    if (publicSmoke) {
      // The public server delivers saved clients as attachments. Open the
      // downloaded HTML just as someone following the compatibility prompt does.
      downloaded = await mkdtemp(resolve(tmpdir(), "p2party-group-client-"));
      const attachment = host.page.waitForEvent("download");
      await host.page.goto(oldClient.href).catch((error) => {
        if (!/Download is starting|net::ERR_ABORTED/.test(String(error)))
          throw error;
      });
      const file = resolve(downloaded, "private-group-v2.html");
      await (await attachment).saveAs(file);
      await host.page.goto(pathToFileURL(file).href);
    } else await host.page.goto(oldClient.href);
    await button(host.page, "Host a private group").click();
    await checkpoint();
    await host.page
      .getByText("Verify contacts separately (3 people)", { exact: true })
      .click();
    await button(host.page, "Start a three-person group").click();
    await chooseStun(host.page, useStun);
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
      await openInvitation(guest, invitation, { origin, entry, fileUrl });
      const direct = guest.page.getByRole("checkbox", {
        name: "Allow a direct connection to the other guest",
        exact: true,
      });
      if (directGuests) await direct.check();
      else await direct.uncheck();
      await chooseStun(guest.page, useStun);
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
    const topology = await Promise.all(
      participants.map((person, i) =>
        readLinks(
          person,
          i === 0 || directGuests ? 2 : 1,
          privateChannel,
          useStun,
        ),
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
    let confirmedDeliveries = 0;
    for (const [i, sender] of participants.entries())
      confirmedDeliveries += await deliver(
        sender,
        ["Host", "Guest 1", "Guest 2"][i],
        participants.filter((_, n) => n !== i),
      );
    await checkpoint();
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
      const surviving = await Promise.all(
        guests.map((g) => readLinks(g, 1, privateChannel, useStun)),
      );
      assert.ok(
        reciprocal(...surviving),
        "Only the two guests should remain connected",
      );
      for (const [i, guest] of guests.entries())
        survivingGuestDeliveries += await deliver(guest, "Guest " + (i + 1), [
          guests[1 - i],
        ]);
    }
    assertGroupNetwork(participants, entry);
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
    };
  } finally {
    await browser.close();
    if (downloaded) await rm(downloaded, { recursive: true, force: true });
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
