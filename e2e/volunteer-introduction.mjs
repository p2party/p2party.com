// Three real browser contexts. Invitations and contact codes are passed in memory.
// APP_URL may be a loopback preview or the public HTTPS site. No public reservation or payment.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const origin = new URL(process.env.APP_URL ?? "http://127.0.0.1:5379").origin;
const testLoopback = process.env.VOLUNTEER_TEST_LOOPBACK === "1";
const explicitStun = process.env.VOLUNTEER_TEST_STUN === "1";
const browser = await chromium.launch({
  args: testLoopback
    ? [
        "--disable-features=WebRtcHideLocalIpsWithMdns",
        "--allow-loopback-in-peer-connection",
      ]
    : [],
});
const badRequests = [];
let sockets = 0;
async function visitor(width) {
  const context = await browser.newContext({
    viewport: { width, height: 844 },
    serviceWorkers: "block",
  });
  await context.addInitScript(() => {
    window.__copied = "";
    window.__rtc = [];
    window.__links = [];
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (value) => {
          window.__copied = value;
        },
      },
      configurable: true,
    });
    const Real = window.RTCPeerConnection;
    window.RTCPeerConnection = new Proxy(Real, {
      construct(target, args) {
        window.__rtc.push((args[0]?.iceServers ?? []).length);
        const connection = Reflect.construct(target, args);
        window.__links.push(connection);
        return connection;
      },
    });
  });
  const paths = new Set();
  context.on("request", (r) => {
    const url = new URL(r.url());
    if (!["http:", "https:"].includes(url.protocol)) return;
    paths.add(url.pathname);
    if (
      url.origin !== origin ||
      r.method() !== "GET" ||
      url.search ||
      /\/service\/|\/rpc\b|\/ws\b|p2party-volunteer-(offer|answer|contact)-v1/.test(
        url.pathname + JSON.stringify(r.headers()),
      )
    ) {
      // Only record the category. A failed test must not print credentials, fragments or SDP.
      badRequests.push(
        r.method() +
          " " +
          (url.origin === origin ? "same-origin" : "off-origin"),
      );
    }
  });
  const page = await context.newPage();
  page.on("websocket", () => {
    sockets++;
  });
  page.setDefaultTimeout(20000);
  return { context, page, paths };
}
async function copy(page, button) {
  await page.evaluate(() => {
    window.__copied = "";
  });
  await button.click();
  const result = await page.evaluate(() => window.__copied);
  assert.ok(result.length > 30, "The copy action did not produce a code.");
  return result;
}
async function openLink(visitor, invitation) {
  const url = new URL(invitation);
  assert.equal(url.origin, "https://p2party.com");
  assert.equal(url.pathname, "/");
  assert.ok(url.hash.length > 100 && !url.search);
  await visitor.page.goto(origin + url.pathname + url.hash);
  await visitor.page
    .getByRole("heading", { name: "Someone offered to introduce you" })
    .waitFor();
  assert.equal(await visitor.page.evaluate(() => location.hash), "");
  assert.deepEqual(await visitor.page.evaluate(() => window.__rtc), []);
  assert.equal(
    await visitor.page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
}
async function chooseNetwork(page) {
  if (!explicitStun) return;
  await page
    .getByText("Connecting from different networks?", { exact: true })
    .click();
  await page
    .getByRole("checkbox", { name: /Ask p2party’s STUN service/ })
    .check();
}
try {
  const host = await visitor(1100),
    left = await visitor(390),
    right = await visitor(760);
  await host.page.goto(origin + "/roadmap/");
  await host.page.getByRole("button", { name: /^Account/ }).click();
  await host.page
    .getByRole("button", { name: "Volunteer introductions" })
    .click();
  const preference = host.page.getByRole("switch", {
    name: "Allow volunteer introductions on this device",
  });
  assert.equal(new URL(host.page.url()).pathname, "/roadmap/");
  assert.equal(await preference.isChecked(), false);
  assert.deepEqual(await host.page.evaluate(() => window.__rtc), []);
  await preference.check();
  await chooseNetwork(host.page);
  assert.deepEqual(await host.page.evaluate(() => window.__rtc), []);
  await host.page
    .getByRole("button", { name: "Create two private invitations" })
    .click();
  const people = [left, right];
  const codes = [];
  for (const [index, person] of people.entries()) {
    const region = host.page.getByRole("region", {
      name: "Person " + (index + 1),
    });
    const invitation = await copy(
      host.page,
      region.getByRole("button", { name: "Copy invitation" }),
    );
    await openLink(person, invitation);
    const baseline = await visitor(index === 0 ? 390 : 760);
    await baseline.page.goto(origin + "/");
    await Promise.all(
      [baseline, person].map(({ page }) =>
        page.waitForLoadState("networkidle"),
      ),
    );
    assert.deepEqual(
      [...person.paths].sort(),
      [...baseline.paths].sort(),
      "Preview requested different homepage assets",
    );
    await baseline.context.close();
    codes.push({ invitation, region });
  }
  assert.equal(badRequests.length, 0);
  assert.equal(sockets, 0);
  console.log(
    "Both newcomers read distinct offers. The two reviews requested the same static assets as ordinary homepage visits and opened zero peer connections or WebSockets.",
  );
  for (const [index, person] of people.entries()) {
    const { page } = person,
      { region } = codes[index];
    await chooseNetwork(page);
    await page
      .getByRole("button", { name: "Connect to the volunteer" })
      .click();
    const reply = await copy(
      page,
      page.getByRole("button", { name: "Copy reply code" }),
    );
    codes[index].contact = await copy(
      page,
      page.getByRole("button", { name: "Copy my contact code" }),
    );
    await region.getByRole("textbox").fill(reply);
    await region.getByRole("button", { name: "Accept reply" }).click();
    await region.getByText("Reply accepted.").waitFor();
  }
  for (const [index, person] of people.entries())
    await person.page
      .getByRole("textbox", { name: "Other person’s contact code" })
      .fill(codes[1 - index].contact);
  await Promise.all(
    people.map(({ page }) =>
      page.getByRole("button", { name: "Verify and open chat" }).click(),
    ),
  );
  try {
    await Promise.all(
      people.map(({ page }) =>
        page
          .getByRole("heading", { name: "Your direct chat" })
          .waitFor({ timeout: 40000 }),
      ),
    );
  } catch (error) {
    for (const { page } of [host, ...people]) {
      console.log(
        await page.evaluate(() => ({
          feedback: [...document.querySelectorAll(".vol-feedback")].map(
            (node) => node.textContent,
          ),
          connections: window.__links.map((pc) => [
            pc.connectionState,
            pc.iceConnectionState,
          ]),
        })),
      );
    }
    throw error;
  }
  await preference.uncheck();
  for (const [index, person] of people.entries()) {
    const message =
      index === 0
        ? "First direct message after the volunteer left"
        : "Direct reply after the volunteer left";
    await person.page
      .getByRole("textbox", { name: "Message", exact: true })
      .fill(message);
    await person.page
      .getByRole("button", { name: "Send", exact: true })
      .click();
    await people[1 - index].page
      .getByRole("list", { name: "Conversation" })
      .getByText(message, { exact: false })
      .waitFor();
  }
  const peers = await Promise.all(
    [host, left, right].map(({ page }) => page.evaluate(() => window.__rtc)),
  );
  assert.ok(
    peers.every(
      (configs) =>
        configs.length >= 2 &&
        (explicitStun
          ? configs.some((count) => count > 0)
          : configs.every((count) => count === 0)),
    ),
  );
  assert.deepEqual(badRequests, []);
  assert.equal(sockets, 0);
  console.log(
    "The endpoints verified independently shared contact codes and exchanged messages after opt-out. Optional STUN selected: " +
      explicitStun,
  );
  await preference.check();
  await host.page
    .getByRole("button", { name: "Create two private invitations" })
    .click();
  await host.page.getByRole("region", { name: "Person 1" }).waitFor();
  const settings = await host.context.newPage();
  await settings.goto(origin + "/#volunteer-preferences");
  await settings.getByRole("switch").uncheck();
  await host.page.getByText("Off by default.", { exact: false }).waitFor();
  assert.equal(
    await host.page.getByRole("button", { name: "Copy invitation" }).count(),
    0,
  );
  console.log(
    "Disabling volunteering in a second tab withdrew the active offer.",
  );
} finally {
  await browser.close();
}
