import { hostedFixture, localStunService } from "./hosted-loopback.mjs";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, firefox } from "playwright";
import pilot from "../vendor/rendezvous-pilot.json" with { type: "json" };
import {
  button,
  copy,
  downloadHash,
  scanInviteQr,
} from "./private-group-browser.mjs";

const origin = new URL(process.env.APP_URL ?? "http://127.0.0.1:5379").origin;
const { proxy: port, stun } = hostedFixture(origin);
const hostEngine = process.env.BLIND_HOST_BROWSER ?? "firefox";
assert.ok(hostEngine === "firefox" || hostEngine === "chromium");
const guestSkewMs = Number(process.env.BLIND_GUEST_CLOCK_SKEW_MS ?? 0);
const guestDelayMs = Number(process.env.BLIND_GUEST_START_DELAY_MS ?? 0);
assert.ok(
  Number.isSafeInteger(guestSkewMs) &&
    Number.isSafeInteger(guestDelayMs) &&
    guestDelayMs >= 0,
);
const browsers = [];
const pages = [];
const expected = [];
let reservations = 0;
let heldGuest = false;
async function visitor(engine, isHost) {
  const browser = await engine.launch(
    engine === firefox
      ? {
          firefoxUserPrefs: {
            "media.peerconnection.ice.loopback": true,
            "media.peerconnection.ice.obfuscate_host_addresses": false,
          },
        }
      : {
          args: [
            "--allow-loopback-in-peer-connection",
            "--disable-features=WebRtcHideLocalIpsWithMdns",
          ],
        },
  );
  browsers.push(browser);
  const context = await browser.newContext({
    viewport: { width: isHost ? 1100 : 390, height: 844 },
    ignoreHTTPSErrors: true,
    serviceWorkers: "block",
  });
  await context.addInitScript(localStunService, stun);
  const page = await context.newPage();
  pages.push(page);
  if (!isHost && guestSkewMs)
    await page.clock.setSystemTime(Date.now() + guestSkewMs);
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
  {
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
          // Both seats are live. A late guest starts discovery after the host,
          // then samples the two store clocks at their ordinary request latency.
          if (
            !isHost &&
            !heldGuest &&
            guestDelayMs &&
            url.pathname === "/service/meet" &&
            response.ok() &&
            "endsAt" in (await response.json())
          ) {
            heldGuest = true;
            await delay(guestDelayMs);
          }
          if (reservation && reservations === 4 && response.ok()) {
            // The gateway committed the booking, but the client did not receive it.
            await route.abort("connectionreset");
          } else await route.fulfill({ response });
        } catch {
          await route.abort().catch(() => {});
        } finally {
          // Closing a browser also disposes any responses still owned by its routes.
          await response?.dispose().catch(() => {});
        }
      },
    );
  }
  return page;
}

try {
  const host = await visitor(
    hostEngine === "firefox" ? firefox : chromium,
    true,
  );
  await host.goto(origin);
  await button(host, "Create a room").click();
  await button(host.getByRole("dialog"), "Create peer-hosted group").click();
  const link = await copy(host, "Copy invitation");
  assert(new URL(link).hash.startsWith("#p2party-group-blind-v1."));
  const hostDialog = host.getByRole("dialog", { name: "Peer-hosted group" });
  for (const width of [320, 390, 768, 1100]) {
    await host.setViewportSize({ width, height: 844 });
    const [copyBox, qrBox] = await Promise.all(
      ["Copy invitation", "Show QR code"].map((name) =>
        button(hostDialog, name).boundingBox(),
      ),
    );
    assert.ok(copyBox.height >= 44 && qrBox.height >= 44);
    assert.ok(
      qrBox.x >= copyBox.x + copyBox.width + 4 ||
        qrBox.y >= copyBox.y + copyBox.height + 4,
      "Copy and QR must have distinct touch targets on phones and desktops",
    );
    assert.ok(
      await hostDialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
  }
  await button(host, "Show QR code").click();
  const scanned = await scanInviteQr(host, "QR code for the group invitation");
  assert.ok(
    scanned === link,
    "Scanning the QR must recover the exact copied invitation.",
  );
  const guest = await visitor(chromium, false);
  await guest.goto(origin);
  if (guestSkewMs) {
    const before = Date.now();
    const device = await guest.evaluate(() => Date.now());
    assert.ok(
      device >= before + guestSkewMs - 200 &&
        device <= Date.now() + guestSkewMs + 200,
      "The guest device must have the requested clock offset",
    );
  }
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
  {
    await guest
      .getByRole("heading", { name: "Couldn’t join the group" })
      .waitFor();
    assert.equal(reservations, 3);
    const roster = host
      .locator("summary")
      .filter({ hasText: "1 group member" });
    await roster.click();
    assert.equal(
      await host
        .getByRole("list", { name: "Group members" })
        .getByRole("listitem")
        .count(),
      1,
    );
    await roster.click();
    const failure = await copy(guest, "Copy connection report");
    assert.match(failure, /reservation httpStatus=503/);
    assert.doesNotMatch(
      failure,
      /peer-found|ice-gathering|session-ready|first-ack/,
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
    const dialog = p.getByRole("dialog", { name: "Peer-hosted group" });
    const details = dialog
      .locator("summary")
      .filter({ hasText: /^Room details$/ });
    await details.click();
    assert.ok(
      await dialog
        .getByRole("region", { name: "Who receives what" })
        .isVisible(),
    );
    await details.click();
    assert.ok(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
  }
  for (const [sender, recipient, message] of [
    [host, guest, "Message from the host"],
    [guest, host, "Reply from the guest"],
  ]) {
    await sender.getByPlaceholder("Write a message…").fill(message);
    await button(sender, "Send message").click();
    await recipient
      .getByRole("list", { name: "Group messages" })
      .getByText(message)
      .waitFor();
  }
  {
    const bytes = randomBytes(140_193);
    const filename = "guest-attachment.bin";
    await guest
      .locator('section[aria-label="Group conversation"] input[type="file"]')
      .setInputFiles({
        name: filename,
        buffer: bytes,
        mimeType: "application/octet-stream",
      });
    assert.equal(
      await downloadHash(host, filename),
      createHash("sha256").update(bytes).digest("hex"),
    );
    assert.equal(heldGuest, guestDelayMs > 0);
    assert.equal(expected.length, 2);
    assert(
      expected[0][0] === expected[1][0] && expected[0][1] === expected[1][1],
      "Retry must reuse the claim and booking",
    );
  }
  for (const [page, engine] of [
    [host, hostEngine],
    [guest, "Chromium"],
  ]) {
    await page
      .locator("summary")
      .filter({ hasText: /^Room details$/ })
      .click();
    const report = await copy(page, "Copy connection report");
    for (const stage of [
      "invitation-opened",
      "reservation",
      "store-clock",
      "store-checkin",
      "peer-found",
      "ice-gathering",
      "ice-connected",
      "session-ready",
      "admitted",
      "first-ack",
    ])
      assert.ok(
        report.includes(" " + stage),
        engine + " missing " + stage + "\n" + report,
      );
    assert.match(report, /scannedWindows=[1-9]\d*/);
    assert.match(report, /bytesDownloaded=[1-9]\d*/);
    assert.match(report, /localType=(host|srflx|prflx|relay)/);
    assert.doesNotMatch(
      report,
      /https?:|(?:\d{1,3}\.){3}\d|[A-Za-z0-9_-]{43,}|candidate:/,
    );
    console.log(engine + " connection report\n" + report);
  }
  assert.equal(new URL(guest.url()).hash, "");
  console.log(
    hostEngine +
      " and Chromium exchanged messages and a file after a gateway outage and a lost reservation reply.",
  );
} catch (error) {
  for (const [index, page] of pages.entries()) {
    const control = button(page, "Copy connection report");
    if (await control.isVisible().catch(() => false)) {
      const report = await copy(page, "Copy connection report");
      if (
        report.startsWith("+0ms invitation-opened") &&
        !/https?:|[A-Za-z0-9_-]{43,}/.test(report)
      )
        console.error(
          (index === 0 ? "Host" : "Guest") +
            " connection report at failure\n" +
            report,
        );
    }
  }
  throw error;
} finally {
  await Promise.all(browsers.map((browser) => browser.close()));
}
