// A public run uses one sponsored introduction. Faults run only on loopback.
import assert from "node:assert/strict";
import { chromium, firefox } from "playwright";
import pilot from "../vendor/rendezvous-pilot.json" with { type: "json" };
import { button, copy, scanInviteQr } from "./private-group-browser.mjs";

const origin = new URL(process.env.APP_URL ?? "http://127.0.0.1:5379").origin;
const port = process.env.BLIND_HOSTED_LOOPBACK_PORT;
const local = new URL(origin).hostname === "127.0.0.1";
assert(
  local
    ? /^\d{4,5}$/.test(port ?? "")
    : origin === "https://p2party.com" && !port,
);
const browsers = [];
const expected = [];
let reservations = 0;
async function visitor(engine, isHost) {
  const browser = await engine.launch();
  browsers.push(browser);
  const context = await browser.newContext({
    viewport: { width: isHost ? 1100 : 390, height: 844 },
    ignoreHTTPSErrors: local,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(75000);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (t) => {
          window.__groupClipboard = t;
        },
      },
    });
  });
  if (local) {
    await page.route(
      (url) => pilot.stores.includes(url.origin),
      async (route) => {
        const request = route.request(),
          url = new URL(request.url());
        const reservation = !isHost && url.pathname === "/service/reserve";
        if (reservation && ++reservations <= 3)
          return route.fulfill({
            status: 503,
            contentType: "text/html",
            body: "Temporary maintenance",
          });
        if (reservation)
          expected.push([request.headers().authorization, request.postData()]);
        let response;
        try {
          response = await route.fetch({
            url: "https://127.0.0.1:" + port + url.pathname + url.search,
            headers: { ...request.headers(), host: url.host },
            maxRedirects: 0,
          });
          if (reservation && reservations === 4 && response.ok()) {
            // The gateway committed the booking, but the client did not receive it.
            await route.abort("connectionreset");
          } else await route.fulfill({ response });
        } catch {
          await route.abort().catch(() => {});
        } finally {
          await response?.dispose();
        }
      },
    );
  }
  return page;
}

try {
  const host = await visitor(firefox, true);
  await host.goto(origin);
  await button(host, "Create a room").click();
  await button(host.getByRole("dialog"), "Create private link").click();
  const link = await copy(host, "Copy invitation");
  assert(new URL(link).hash.startsWith("#p2party-group-blind-v1."));
  await button(host, "Show QR code").click();
  const scanned = await scanInviteQr(
    host,
    "QR code for the private group link",
  );
  assert.ok(
    scanned === link,
    "Scanning the QR must recover the exact copied invitation.",
  );
  const guest = await visitor(chromium, false);
  await guest.goto(origin);
  await button(guest, "Join a room").click();
  const words = guest.getByRole("textbox", { name: "Two-word room name" });
  await words.evaluate((field, value) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", value);
    field.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData,
      }),
    );
  }, scanned);
  if (local) {
    await guest
      .getByRole("heading", { name: "Couldn’t join the group" })
      .waitFor();
    assert.equal(reservations, 3);
    assert.equal(
      await host.getByLabel("Group members").getByRole("listitem").count(),
      1,
    );
    await button(guest, "Try again").click();
  }
  for (const p of [host, guest]) {
    await p.waitForFunction(
      () =>
        document.querySelectorAll('ul[aria-label="Group members"] li')
          .length === 2,
      null,
      { timeout: 75000 },
    );
  }
  for (const [sender, recipient, message] of [
    [host, guest, "Message from Firefox"],
    [guest, host, "Reply from Chromium"],
  ]) {
    await sender.getByPlaceholder("Write a message…").fill(message);
    await button(sender, "Send message").click();
    await recipient
      .getByRole("list", { name: "Group messages" })
      .getByText(message)
      .waitFor();
  }
  if (local) {
    assert.equal(expected.length, 2);
    assert(
      expected[0][0] === expected[1][0] && expected[0][1] === expected[1][1],
      "Retry must reuse the claim and booking",
    );
  }
  assert.equal(new URL(guest.url()).hash, "");
  console.log(
    "Firefox host and Chromium guest verified the roster and exchanged messages through a pasted invitation." +
      (local
        ? " The same link recovered from a gateway outage and a lost reservation reply."
        : ""),
  );
} finally {
  await Promise.all(browsers.map((browser) => browser.close()));
}
