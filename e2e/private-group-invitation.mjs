import { hostedFixture, localStunService } from "./hosted-loopback.mjs";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, firefox } from "playwright";
import pilot from "../vendor/rendezvous-pilot.json" with { type: "json" };
import {
  button,
  copy,
  copyConnectionReport,
  downloadHash,
  scanInviteQr,
  transcript,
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
        // The outage outlasts the join's one automatic second try: three
        // requests each.
        if (reservation && ++reservations <= 6)
          return route.fulfill({
            status: 503,
            contentType: "text/html",
            body: "Temporary maintenance",
          });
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
          if (reservation && response.ok())
            expected.push([
              request.headers().authorization,
              request.postData(),
            ]);
          if (reservation && expected.length === 1 && response.ok()) {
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
  await host.getByRole("link", { name: "Open rooms", exact: true }).click();
  await button(host, "Create room").click();
  // Create opens the room on its own page, with the invitation in it.
  await host.waitForURL(origin + "/r/");
  const link = await copy(host, "Copy link");
  assert.equal(new URL(link).pathname, "/r/");
  assert(new URL(link).hash.startsWith("#p2party-group-blind-v5."));
  assert.equal(await host.getByRole("dialog").count(), 0);
  const room = host.getByRole("main");
  const invitation = room.getByRole("region", {
    name: "Invite someone",
    exact: true,
  });
  await room.getByRole("heading", { name: "Your room", level: 1 }).waitFor();
  // The host sees who learns what once, as one line beside the link.
  assert.match(
    await invitation.locator(".room-facts-line").innerText(),
    /can see your IP when contacted\..*Direct peers can see each other’s IP\.$/u,
  );
  for (const width of [320, 390, 768, 1100]) {
    await host.setViewportSize({ width, height: 844 });
    const [copyBox, qrBox] = await Promise.all(
      ["Copy link", "Show QR code"].map((name) =>
        button(invitation, name).boundingBox(),
      ),
    );
    // Firefox reports transformed viewport coordinates with float precision.
    assert.ok(copyBox.height >= 43.99 && qrBox.height >= 43.99);
    assert.ok(
      qrBox.x >= copyBox.x + copyBox.width + 4 ||
        qrBox.y >= copyBox.y + copyBox.height + 4,
      "Copy and QR must have distinct touch targets on phones and desktops",
    );
    assert.ok(
      await invitation.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
  }
  await button(invitation, "Show QR code").click();
  const qr = host.getByRole("img", {
    name: "QR code for the room link",
  });
  const scanned = await scanInviteQr(host, "QR code for the room link");
  // The code is part of the invitation panel, as in a words-and-PIN room.
  // Scrolled to, its whole square shows, quiet zone included.
  for (const [width, height] of [
    [320, 568],
    [1100, 844],
  ]) {
    await host.setViewportSize({ width, height });
    await qr.scrollIntoViewIfNeeded();
    await host.waitForFunction(() => {
      const canvas = document.querySelector(
        'canvas[aria-label="QR code for the room link"]',
      );
      if (!canvas) return false;
      const box = canvas.getBoundingClientRect();
      const fractions = [0.01, 0.5, 0.99];
      return (
        box.width >= 150 &&
        Math.abs(box.width - box.height) <= 1 &&
        fractions.every((x) =>
          fractions.every(
            (y) =>
              document.elementFromPoint(
                box.x + x * box.width,
                box.y + y * box.height,
              ) === canvas,
          ),
        )
      );
    });
    const hide = button(invitation, "Hide QR code");
    await hide.scrollIntoViewIfNeeded();
    assert.ok(
      await hide.evaluate((node) => {
        const box = node.getBoundingClientRect();
        return node.contains(
          document.elementFromPoint(
            box.x + box.width / 2,
            box.y + box.height / 2,
          ),
        );
      }),
    );
  }
  await qr.scrollIntoViewIfNeeded();
  // Measure the resting position, not the last resize step.
  await host.waitForFunction(
    () =>
      new Promise((resolve) => {
        const canvas = document.querySelector(
          'canvas[aria-label="QR code for the room link"]',
        );
        const settled =
          getComputedStyle(document.documentElement).getPropertyValue(
            "--app-viewport-height",
          ) ===
          innerHeight + "px";
        const before = canvas?.getBoundingClientRect();
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            const after = canvas?.getBoundingClientRect();
            resolve(
              settled &&
                !!before &&
                !!after &&
                before.y === after.y &&
                before.height === after.height,
            );
          }),
        );
      }),
  );
  const originalQr = await qr.boundingBox();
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
  await guest.getByRole("link", { name: "Open rooms", exact: true }).click();
  await button(guest, "Join a room").click();
  const words = guest.getByLabel("Link or room name", { exact: true });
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
  // A pasted link opens the room page, and leaves the address at once.
  await guest.waitForURL((u) => u.pathname === "/r/");
  const join = guest
    .getByRole("main")
    .getByRole("region", { name: "Join this room", exact: true });
  {
    // Before Join: three lines at most, each naming who sees what.
    const said = join
      .getByRole("region", { name: "Who sees what" })
      .getByRole("listitem");
    await said.first().waitFor();
    const lines = await said.allInnerTexts();
    assert.ok(lines.length <= 3, lines.join(" | "));
    assert.ok(
      lines.join(" ").split(/\s+/u).length <= 25,
      "Who sees what stays within 25 words: " + lines.join(" | "),
    );
    assert.equal(
      await join.getByRole("button", { name: "Who sees my data?" }).count(),
      0,
    );
    assert.equal(await guest.getByRole("dialog").count(), 0);
  }
  await button(join, "Join").click();
  {
    const failed = guest
      .getByRole("main")
      .getByRole("region", { name: "Couldn’t join the room", exact: true });
    await failed.waitFor();
    assert.equal(reservations, 6);
    // The page says it in the site's words, never the service's.
    assert.equal(
      await failed.getByRole("alert").innerText(),
      "The introduction service could not be reached. Check your connection and try again.",
    );
    assert.doesNotMatch(await failed.innerText(), /maintenance|503/iu);
    assert.equal(
      await host.locator('ul[aria-label="Room members"] li').count(),
      1,
    );
    const failure = await copy(guest, "Copy connection report");
    assert.match(failure, /reservation httpStatus=503/);
    // Both tries are in the report, each ending with the kind of failure.
    assert.equal(
      failure.match(/ failed problem=service error=\w+/gu)?.length,
      2,
    );
    assert.doesNotMatch(
      failure,
      /peer-found|ice-gathering|session-ready|first-ack/,
    );
    await button(guest, "Try again").click();
  }
  for (const p of [host, guest]) {
    await p.waitForFunction(
      () =>
        document.querySelectorAll('ul[aria-label="Room members"] li').length ===
        2,
      null,
      { timeout: 75000 },
    );
    if (p === host) {
      const currentQr = await qr.boundingBox();
      assert.ok(
        originalQr && currentQr && Math.abs(originalQr.y - currentQr.y) <= 1,
        "An open QR code stays in place while a member joins",
      );
      await button(host, "Hide QR code").click();
    }
    // The same page is now the conversation, with no dialog over it.
    const page = p.getByRole("main");
    await page.getByRole("heading", { name: "Your room", level: 1 }).waitFor();
    assert.equal(await p.getByRole("dialog").count(), 0);
    // No nested room or connection details: facts stay visible or absent.
    assert.equal(
      await page
        .locator("summary")
        .filter({ hasText: /^(Room details|Connection details)$/ })
        .count(),
      0,
    );
    assert.ok(
      await page.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
  }
  for (const [sender, recipient, message] of [
    [host, guest, "Message from the host"],
    [guest, host, "Reply from the guest"],
  ]) {
    await sender.getByPlaceholder("Write a message…").fill(message);
    await button(sender, "Send message").click();
    await transcript(recipient).getByText(message).waitFor();
  }
  {
    const bytes = randomBytes(140_193);
    const filename = "guest-attachment.bin";
    await guest.locator(".chat-composer input[type=file]").setInputFiles({
      name: filename,
      buffer: bytes,
      mimeType: "application/octet-stream",
    });
    assert.equal(
      await downloadHash(host, filename),
      createHash("sha512").update(bytes).digest("hex"),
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
    const report = await copyConnectionReport(page);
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
  assert.equal(new URL(guest.url()).pathname, "/r/");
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
