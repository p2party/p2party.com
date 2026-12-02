// Three real browser contexts. Invitations and contact codes are passed in memory.
// APP_URL may be a loopback preview or the public HTTPS site. No public reservation or payment.
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { downloadHash } from "./private-group-browser.mjs";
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
  await context.addInitScript((loopback) => {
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
        const servers = args[0]?.iceServers ?? [];
        window.__rtc.push(servers.length);
        if (loopback && servers.length) {
          if (
            servers.some(({ urls }) =>
              [urls].flat().some((u) => u !== "stun:stun.p2party.com:3478"),
            )
          )
            throw Error("Unexpected ICE server in volunteer introduction.");
          // Exercise the selected configuration without sending an IP address
          // to an external service during a loopback test.
          args[0] = { ...args[0], iceServers: [] };
        }
        const connection = Reflect.construct(target, args);
        window.__links.push(connection);
        return connection;
      },
    });
  }, testLoopback);
  const paths = new Set();
  context.on("request", (r) => {
    const url = new URL(r.url());
    if (!["http:", "https:"].includes(url.protocol)) return;
    paths.add(url.pathname);
    if (
      url.origin !== origin ||
      r.method() !== "GET" ||
      url.search ||
      /\/service\/|\/rpc\b|\/ws\b|p2party-volunteer-(offer|answer|contact)-v\d+/.test(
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
async function openLink(visitor, invitation, paste) {
  const url = new URL(invitation);
  assert.equal(url.origin, "https://p2party.com");
  assert.equal(url.pathname, "/");
  assert.ok(url.hash.length > 100 && !url.search);
  if (paste) {
    await visitor.page.goto(origin);
    await visitor.page
      .getByRole("button", { name: "Join a room", exact: true })
      .click();
    await visitor.page
      .getByLabel("Two-word room name")
      .evaluate((input, text) => {
        const clipboardData = new DataTransfer();
        clipboardData.setData("text/plain", text);
        input.dispatchEvent(
          new ClipboardEvent("paste", {
            bubbles: true,
            cancelable: true,
            clipboardData,
          }),
        );
      }, invitation);
  } else await visitor.page.goto(origin + url.pathname + url.hash);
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
  const lookup = page.getByRole("checkbox", {
    name: "Help this device connect across different networks",
  });
  assert(await lookup.isVisible());
  assert.equal(await lookup.isChecked(), false);
  if (explicitStun) await lookup.check();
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
    await openLink(person, invitation, index === 1);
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
      page.getByRole("button", { name: "Verify and join group" }).click(),
    ),
  );
  try {
    await Promise.all(
      people.map(({ page }) =>
        page
          .getByRole("heading", { name: "2 group members" })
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
    await person.page.getByPlaceholder("Write a message…").fill(message);
    await person.page
      .getByRole("button", { name: "Send message", exact: true })
      .click();
    await people[1 - index].page
      .getByRole("list", { name: "Group messages" })
      .getByText(message, { exact: false })
      .waitFor();
  }
  const file = randomBytes(140193),
    filename = "introduced.bin";
  await left.page
    .locator('section[aria-label="Group conversation"] input[type="file"]')
    .setInputFiles({
      name: filename,
      buffer: file,
      mimeType: "application/octet-stream",
    });
  assert.equal(
    await downloadHash(right.page, filename),
    createHash("sha256").update(file).digest("hex"),
  );
  // Joining a second room must not remove someone from the first.
  await left.page.getByText("Connection details", { exact: true }).click();
  await left.page
    .getByRole("button", { name: "Volunteer introductions", exact: true })
    .click();
  const settingsDialog = left.page.getByRole("dialog", {
    name: "Volunteer introductions",
    exact: true,
  });
  await settingsDialog
    .getByText("Already have an invitation?", { exact: true })
    .click();
  await settingsDialog
    .getByLabel("Volunteer invitation")
    .fill(codes[0].invitation);
  await settingsDialog
    .getByRole("button", { name: "Read invitation on this device" })
    .click();
  const nextTab = settingsDialog.getByRole("link", {
    name: "Open invitation in a new tab",
  });
  assert.ok(
    (await nextTab.getAttribute("href")) === codes[0].invitation,
    "The new tab must receive the reviewed invitation.",
  );
  await settingsDialog
    .getByRole("button", { name: "Close", exact: true })
    .click();
  assert.equal(
    await left.page
      .getByRole("list", { name: "Group members" })
      .getByRole("listitem")
      .count(),
    2,
  );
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
    "The endpoints verified independently shared contact codes and exchanged messages and a byte-identical file in the regular private group after opt-out. Optional STUN selected: " +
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
