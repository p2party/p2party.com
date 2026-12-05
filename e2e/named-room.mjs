// Two empty browser profiles. Only synthetic rooms and messages are created.
// APP_URL defaults to loopback. Production smoke requires an explicit selection.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { chromium, expect } from "@playwright/test";
import { scanInviteQr } from "./private-group-browser.mjs";
import { localStunService } from "./hosted-loopback.mjs";

const app = new URL(process.env.APP_URL ?? "http://127.0.0.1:5840").origin;
const live =
  process.env.P2PARTY_LIVE_ROOM_SMOKE === "1" && app === "https://p2party.com";
assert(live || ["localhost", "127.0.0.1"].includes(new URL(app).hostname));
const browser = await chromium.launch({
  args: [
    "--disable-features=WebRtcHideLocalIpsWithMdns",
    ...(!live ? ["--allow-loopback-in-peer-connection"] : []),
  ],
});
try {
  const stages = {};
  function finishStage(name, start) {
    stages[name] = Math.round((performance.now() - start) * 10) / 10;
  }
  async function profile(mobile) {
    const context = await browser.newContext({
      viewport: mobile
        ? { width: 390, height: 844 }
        : { width: 1024, height: 768 },
    });
    if (!live) {
      const signaling = new URL(process.env.SIGNALING_URL);
      assert(["localhost", "127.0.0.1"].includes(signaling.hostname));
      await context.route(
        (url) => !["127.0.0.1", "localhost"].includes(url.hostname),
        (route) => route.abort(),
      );
      const stun = process.env.BLIND_HOSTED_LOOPBACK_STUN_PORT;
      if (stun) {
        assert(
          /^\d{4,5}$/.test(stun) &&
            Number(stun) > 5000 &&
            Number(stun) <= 65535,
        );
        await context.addInitScript(localStunService, stun);
      }
      await context.addInitScript(
        ({ url, useStun }) => {
          localStorage.setItem("signalingServerUrl", JSON.stringify(url));
          if (!useStun)
            localStorage.setItem("stunServerUrls", JSON.stringify([]));
        },
        { url: signaling.href, useStun: !!stun },
      );
    }
    return context.newPage();
  }
  const a = await profile(false),
    b = await profile(true);
  const mixedSigning = process.env.P2PARTY_TEST_SIGNING_SUITES === "1";
  const proofs = new Map();
  if (mixedSigning) {
    for (const page of [a, b]) {
      page.on("websocket", (socket) =>
        socket.on("framesent", ({ payload }) => {
          if (typeof payload !== "string" || !payload.startsWith("{")) return;
          const frame = JSON.parse(payload);
          if (frame.type === "challenge")
            proofs.set(page, {
              tag: frame.publicKey.slice(0, 2),
              proofBytes: frame.signature.length / 2,
            });
        }),
      );
    }
    async function createIdentity(page, suite) {
      await page.goto(app + "/rooms/#chat-identity");
      await page
        .getByRole("button", {
          name: /^Create (?:a new )?account$/,
          exact: true,
        })
        .click();
      await page.getByLabel("Signing algorithm").selectOption(suite);
      await page
        .getByRole("button", {
          name: "Create account",
          exact: true,
        })
        .click();
      await page
        .getByRole("checkbox", { name: "I saved the algorithm and words." })
        .check();
      await page.getByRole("button", { name: "Done", exact: true }).click();
    }
    await Promise.all([
      createIdentity(a, "ML-DSA-65"),
      createIdentity(b, "SLH-DSA-SHA2-192s"),
    ]);
  }
  const pageErrors = [];
  let fingerprintFailures = 0;
  for (const page of [a, b])
    page.on("console", (message) => {
      if (message.text().includes("DTLS fingerprint mismatch:"))
        fingerprintFailures++;
    });
  for (const page of [a, b])
    page.on("pageerror", (error) =>
      pageErrors.push(error.name + ": " + error.message.split(";")[0]),
    );
  let hostSockets = 0,
    guestSockets = 0;
  a.on("websocket", (socket) => {
    if (new URL(socket.url()).pathname === "/ws") hostSockets++;
  });
  b.on("websocket", (socket) => {
    if (new URL(socket.url()).pathname === "/ws") guestSockets++;
  });
  const navigate = performance.now();
  await a.goto(app + "/");
  const createRoom = a.getByRole("button", {
    name: "Create a room",
    exact: true,
  });
  await createRoom.waitFor();
  finishStage("homeReady", navigate);
  const joinRoom = a.getByRole("button", { name: "Join a room", exact: true });
  assert.equal(await joinRoom.getAttribute("aria-expanded"), "false");
  // Create makes a room its members keep: one button, no room-type choice
  // and no words. Its disclosure sits beside the agreement it governs.
  await createRoom.click();
  const createDialog = a.getByRole("dialog", { name: "Create a room" });
  await expect(
    createDialog.getByRole("button", { name: "Create room", exact: true }),
  ).toBeVisible();
  await expect(createDialog.getByText("By clicking Create room")).toBeVisible();
  assert.equal(await createDialog.getByRole("textbox").count(), 0);
  assert.equal(
    await createDialog
      .getByRole("button", { name: /Privacy settings|peer-hosted/iu })
      .count(),
    0,
  );
  await createDialog
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  // Words and a PIN still open a named room from Join, which creates it.
  await joinRoom.click();
  assert(await a.getByLabel("Four-word PIN", { exact: true }).isVisible());
  const nameField = a.getByLabel("Link or room name");
  await nameField.fill("Friday—abando");
  await a.getByRole("option", { name: "abandon", exact: true }).waitFor();
  await nameField.press("ArrowDown");
  await nameField.press("Enter");
  await expect(nameField).toHaveValue("Friday—abandon");
  const pick = (list) => list[randomBytes(1)[0] % list.length];
  const suggestion =
    pick(["amber", "brisk", "cedar", "dusty", "eager", "fable", "gusty"]) +
    " " +
    pick(["otter", "maple", "comet", "harbor", "lantern", "meadow", "pebble"]);
  const chosenPin = Array.from({ length: 4 }, () =>
    pick([
      "abandon",
      "ability",
      "able",
      "about",
      "above",
      "absent",
      "absorb",
      "abstract",
      "absurd",
      "abuse",
      "access",
      "accident",
    ]),
  ).join(" ");
  await nameField.fill(suggestion);
  await a.getByLabel("Four-word PIN", { exact: true }).fill(chosenPin);
  const create = performance.now();
  assert.equal(
    hostSockets,
    0,
    "Opening the create and join forms must not connect the host.",
  );
  await a
    .locator("#home-join-form")
    .getByRole("button", { name: "Join room", exact: true })
    .click();
  await a.locator("[data-room-invite-pin]").waitFor({ timeout: 30000 });
  finishStage("createToInvite", create);
  const name = await a.locator("[data-room-invite-name]").innerText();
  const pin = await a.locator("[data-room-invite-pin]").innerText();
  assert.equal(name, suggestion);
  assert.equal(name.split(" ").length, 2);
  assert.equal(pin, chosenPin);
  await a.setViewportSize({ width: 320, height: 700 });
  const copyInvite = a.getByRole("button", {
    name: "Copy invite",
    exact: true,
  });
  await expect
    .poll(() =>
      copyInvite.evaluate((button) => {
        const { left, right, top, bottom } = button.getBoundingClientRect();
        return [top + 2, bottom - 2].every((y) =>
          button.contains(document.elementFromPoint((left + right) / 2, y)),
        );
      }),
    )
    .toBe(true);
  await expect(a.getByRole("button", { name: "Open room menu" })).toBeVisible();
  const heading = a.getByRole("main").locator(".room-heading");
  for (const width of [320, 390]) {
    await a.setViewportSize({ width, height: width === 320 ? 700 : 844 });
    const cat = a.locator(".room-watermark");
    await expect
      .poll(() =>
        cat.evaluate((image) => {
          const bounds = image.getBoundingClientRect();
          const pane = image.parentElement.getBoundingClientRect();
          const log = image.parentElement.querySelector(
            ".room-transcript > :not(.room-watermark)",
          );
          return (
            image.complete &&
            image.naturalWidth > 0 &&
            bounds.height > 40 &&
            bounds.top >= pane.top &&
            bounds.bottom <= pane.bottom &&
            getComputedStyle(log).backgroundColor === "rgba(0, 0, 0, 0)"
          );
        }),
      )
      .toBe(true);
    await expect
      .poll(() =>
        heading.evaluate((node) => node.getBoundingClientRect().bottom),
      )
      .toBeLessThanOrEqual(120);
    await expect(
      heading.getByRole("button", { name: "Leave room" }),
    ).toBeVisible();
    // The header no longer folds connection choices or facts away.
    await expect(heading.locator(".room-connection, details")).toHaveCount(0);
  }
  await a.getByRole("button", { name: "Open room menu" }).click();
  const drawer = a.getByRole("dialog", { name: "Room menu", exact: true });
  await expect(
    drawer.getByRole("link", { name: "Protocol", exact: true }),
  ).toBeVisible();
  await expect(
    drawer.getByRole("button", { name: "Invite to room", exact: true }),
  ).toBeVisible();
  await drawer.getByRole("button", { name: "Close room menu" }).click();
  await expect(drawer).toBeHidden();
  await expect(
    a.getByRole("button", { name: "Advanced diagnostics" }),
  ).toBeHidden();
  await a.setViewportSize({ width: 1024, height: 768 });
  // Capture the browser's clipboard write inside this disposable page.
  await a.evaluate(() => {
    Object.defineProperty(navigator.clipboard, "writeText", {
      configurable: true,
      value: async (text) => {
        window.testInviteCopy = text;
      },
    });
  });
  await copyInvite.click();
  await a.getByText("Invitation copied.", { exact: true }).waitFor();
  const copied = await a.evaluate(() => window.testInviteCopy);
  const [firstLine, sharedName, sharedPin, ...extra] = copied.split("\n");
  assert.equal(sharedName, "Room: " + name);
  assert(sharedPin === "PIN: " + pin);
  assert.deepEqual(extra, []);
  const invitationUrl = new URL(firstLine.slice("Join me at ".length));
  assert(!decodeURIComponent(invitationUrl.href).includes(pin));
  const tools = a
    .locator("details")
    .filter({ has: a.getByText("Manage on this device", { exact: true }) })
    .filter({ visible: true });
  const addressBook = tools.getByRole("button", {
    name: "Address Book",
    exact: true,
  });
  await expect(addressBook).toBeHidden();
  await tools.locator("summary").first().click();
  await expect(addressBook).toBeVisible();
  await tools.locator("summary").first().click();
  await a.getByRole("button", { name: "Invite to room", exact: true }).click();
  const dialog = a.getByRole("dialog", { name: "Invite someone", exact: true });
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
  const invite = a
    .getByRole("main")
    .getByRole("region", { name: "Room invitation", exact: true });
  assert(!(await invite.getByLabel("Room name link").isVisible()));
  assert(!(await a.getByRole("button", { name: "Relay once" }).isVisible()));
  await invite
    .getByRole("button", { name: "Show QR code", exact: true })
    .click();
  assert.equal(
    await scanInviteQr(a, "QR code for the room name"),
    invitationUrl.href,
  );
  await expect(
    invite.getByRole("link", { name: "Paste their full invitation" }),
  ).toHaveAttribute("href", invitationUrl.pathname + invitationUrl.hash);
  const nameUrl = new URL(
    await invite.getByLabel("Room name link").inputValue(),
  );
  assert.equal(nameUrl.origin, "https://p2party.com");
  assert.equal(invitationUrl.href, nameUrl.href);
  assert.equal(
    nameUrl.hash,
    "#name-v3=" + encodeURIComponent(name.replace(" ", "-")),
  );
  const openInvite = performance.now();
  await b.goto(app + invitationUrl.pathname + invitationUrl.hash);
  await b.getByRole("heading", { name: "Join " + name, exact: true }).waitFor();
  await expect(
    b.getByRole("button", { name: "Create a room", exact: true }),
  ).toHaveCount(0);
  await expect(b.getByLabel("Link or room name")).toHaveValue(name, {
    timeout: 30000,
  });
  finishStage("openNameLink", openInvite);
  assert.equal(
    await b.getByLabel("Four-word PIN", { exact: true }).inputValue(),
    "",
  );
  await b
    .getByLabel("Link or room name")
    .fill(name.toUpperCase().replace(" ", "—"));
  const pinField = b.getByLabel("Four-word PIN", { exact: true });
  await expect(pinField).toHaveAttribute("type", "password");
  expect(await pinField.getAttribute("role")).toBeNull();
  const consent = b.getByRole("button", {
    name: "Join room",
    exact: true,
  });
  await pinField.fill(pin.split(" ").slice(0, 3).join(" "));
  await consent.click();
  await b
    .getByRole("alert")
    .filter({ hasText: "Enter the four PIN words in order" })
    .waitFor();
  assert.equal(new URL(b.url()).pathname, "/rooms/");
  const pasteInvitation = (value) =>
    pinField.evaluate((input, invitation) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", invitation);
      input.dispatchEvent(
        new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData,
        }),
      );
    }, value);
  await pasteInvitation(invitationUrl.href);
  assert.equal(await b.getByLabel("Link or room name").inputValue(), name);
  await expect(pinField).toHaveValue("");
  await expect(pinField).toBeFocused();
  await pasteInvitation(copied.replace("p2party.com", "example.org"));
  await b.getByRole("alert").filter({ hasText: "could not be read" }).waitFor();
  await expect(pinField).toHaveValue("");
  const otherName = name === "other room" ? "another room" : "other room";
  await pasteInvitation(
    copied
      .replace(invitationUrl.hash, "#name-v3=" + otherName.replace(" ", "-"))
      .replace("Room: " + name, "Room: " + otherName),
  );
  await b.getByRole("alert").filter({ hasText: "different room" }).waitFor();
  assert.equal(await pinField.inputValue(), "");
  await pasteInvitation(copied);
  assert.equal(await pinField.inputValue(), pin);
  assert.equal(await b.getByLabel("Link or room name").inputValue(), name);
  assert(
    await b
      .getByRole("link", { name: "Privacy Policy", exact: true })
      .first()
      .isVisible(),
  );
  assert.equal(
    guestSockets,
    0,
    "Opening or pasting the invitation must not connect the guest.",
  );
  // Four manually entered words can still identify a different, empty room.
  // Exercise that recovery on the disposable signaling stack only.
  if (!live) {
    const mistyped = pin.split(" ");
    mistyped[0] = mistyped[0] === "able" ? "about" : "able";
    await pinField.fill(mistyped.join(" "));
    await consent.click();
    const retryInvite = b.getByRole("link", {
      name: "Paste their full invitation",
    });
    await retryInvite.click({ timeout: 30000 });
    await pasteInvitation(copied);
    await expect(pinField).toHaveValue(pin);
  }
  await b.evaluate(() => {
    window.roomTicks = 0;
    window.roomTimer = setInterval(() => window.roomTicks++, 15);
  });
  const derive = performance.now();
  await consent.click();
  await b.waitForURL(/\/r\/#local\./u, { timeout: 30000 });
  finishStage("submitPinToRoom", derive);
  assert(
    await b.evaluate(() => {
      clearInterval(window.roomTimer);
      return window.roomTicks >= 3;
    }),
  );
  assert.equal(await b.locator("#join-room-pin").count(), 0);
  const connect = performance.now();
  async function connected(page) {
    await page.waitForFunction(
      () => {
        const p = window.p2party;
        return p
          ?.roomSelector(p.store.getState())
          .some((r) =>
            Object.values(r.handshakeStatusByPeer ?? {}).some(
              (h) => h.status === "authenticated",
            ),
          );
      },
      null,
      { timeout: 60000 },
    );
  }
  async function message(from, to, body, stage, clickSend = false) {
    const input = from.locator("textarea");
    await input.fill(body);
    const sent = performance.now();
    if (clickSend)
      await from.getByRole("button", { name: "Send message" }).click();
    else await input.press("Enter");
    await to
      .getByText(body, { exact: true })
      .first()
      .waitFor({ timeout: 30000 });
    finishStage(stage, sent);
  }
  await Promise.all([connected(a), connected(b)]);
  assert.equal(
    await b.getByRole("button", { name: "Join room", exact: true }).count(),
    0,
  );
  finishStage("roomToBothAuthenticated", connect);
  async function checkSendCorner(page, draft) {
    const input = page.getByRole("textbox", { name: "Message", exact: true });
    await input.fill(draft);
    const send = page.getByRole("button", { name: "Send message" });
    await expect(send).toBeEnabled();
    const gaps = await send.evaluate((button) => {
      const bounds = button.getBoundingClientRect();
      const frame = button.closest(".composer-frame").getBoundingClientRect();
      return [frame.right - bounds.right, frame.bottom - bounds.bottom];
    });
    assert(
      gaps.every((distance) => distance >= 0 && distance <= 8),
      `Send must stay at the bottom-right of the composer (right, bottom gaps: ${gaps})`,
    );
  }
  for (const page of [a, b]) {
    await checkSendCorner(page, "One line");
    await checkSendCorner(page, "First line\nSecond line\nThird line");
  }
  const editor = b.getByRole("textbox", { name: "Message", exact: true });
  await editor.fill("First line");
  await editor.press("Shift+Enter");
  await editor.press("End");
  assert.equal(await editor.inputValue(), "First line\n");
  await editor.fill(
    Array.from({ length: 20 }, (_, i) => "Draft line " + (i + 1)).join("\n"),
  );
  await expect
    .poll(() =>
      editor.evaluate((input) => {
        const frame = input.closest(".composer-frame").getBoundingClientRect();
        const text = input.getBoundingClientRect();
        const tools = input.parentElement
          .querySelector(".composer-tools")
          .getBoundingClientRect();
        const send = input.parentElement
          .querySelector(".composer-send")
          .getBoundingClientRect();
        return (
          text.width >= frame.width - 3 &&
          input.scrollHeight > input.clientHeight &&
          tools.top >= text.bottom - 1 &&
          send.bottom <= window.innerHeight &&
          send.width >= 44 &&
          frame.right - send.right <= 8 &&
          frame.bottom - send.bottom <= 8
        );
      }),
    )
    .toBe(true);
  await editor.fill("");
  await message(a, b, "Named room delivery check.", "firstMessageVisible");
  if (!live) {
    await message(
      b,
      a,
      "Named room delivery reply.",
      "firstReplyVisible",
      true,
    );
    for (const page of [a, b]) {
      await page.evaluate(() => {
        Object.defineProperty(navigator.clipboard, "writeText", {
          configurable: true,
          value: async (text) => {
            window.testConnectionReport = text;
          },
        });
      });
      // The report lives with the other diagnostics now, not in the header:
      // in the menu's Server section, which a phone opens from the room menu.
      const menu = page.getByRole("button", { name: "Open room menu" });
      const usesMenu = await menu.isVisible();
      if (usesMenu) await menu.click();
      await page
        .locator("summary")
        .filter({ hasText: /^Server$/ })
        .filter({ visible: true })
        .first()
        .click();
      const openDiagnostics = page
        .getByRole("button", { name: "Advanced diagnostics" })
        .first();
      // A keyboard press: the sidebar item's touch-target span confuses
      // Playwright's hit test, though a pointer lands on the button.
      await openDiagnostics.focus();
      await page.keyboard.press("Enter");
      const diagnostics = page.getByRole("dialog", {
        name: "Advanced diagnostics",
      });
      await diagnostics
        .getByRole("button", { name: "Copy connection report" })
        .click();
      const report = await page.evaluate(() => window.testConnectionReport);
      for (const stage of [
        "invitation-opened",
        "admitted",
        "peer-found",
        "ice-gathering",
        "ice-connected",
        "session-ready",
        "first-ack",
      ])
        assert.ok(
          report.includes(" " + stage),
          "Missing named-room stage " + stage + "\n" + report,
        );
      assert.doesNotMatch(
        report,
        /reservation|store-checkin|store-clock|https?:|(?:\d{1,3}\.){3}\d|[A-Za-z0-9_-]{43,}/,
      );
      assert.match(
        report,
        /localType=(host|srflx|prflx) remoteType=(host|srflx|prflx)/,
      );
      console.log("Named room connection report\n" + report);
      await diagnostics.getByRole("button", { name: "Close" }).click();
      if (usesMenu)
        await page
          .getByRole("button", { name: "Close room menu" })
          .first()
          .click();
    }
  }
  const attachment = randomBytes(140_193);
  const filename = "named-room-check.bin";
  const downloadAttachment = async () => {
    await b.getByRole("button", { name: new RegExp(filename) }).click();
    const [download] = await Promise.all([
      b.waitForEvent("download"),
      b.getByRole("menuitem", { name: "Download file" }).click(),
    ]);
    assert.equal(download.suggestedFilename(), filename);
    const saved = [];
    for await (const part of await download.createReadStream())
      saved.push(part);
    assert.deepEqual(Buffer.concat(saved), attachment);
  };
  await a.locator(".chat-composer input[type=file]").setInputFiles({
    name: filename,
    mimeType: "application/octet-stream",
    buffer: attachment,
  });
  await downloadAttachment();
  for (const page of [a, b]) {
    assert.match(page.url(), /\/r\/#local\.[A-Za-z0-9_-]{22}$/u);
    assert(
      await page.evaluate((secret) => {
        const saved = JSON.stringify([
          localStorage,
          sessionStorage,
          location.href,
          history.state,
          performance.getEntriesByType("resource").map((e) => e.name),
          performance.getEntriesByType("navigation").map((e) => e.name),
        ]);
        return (
          !saved.includes(secret) &&
          !saved.includes(secret.replaceAll(" ", "-"))
        );
      }, pin),
      "PIN words entered persistent page storage or a URL",
    );
  }
  const reload = performance.now();
  await b.reload();
  try {
    await Promise.all([connected(a), connected(b)]);
  } catch (error) {
    if (!live) {
      for (const [role, page] of [
        ["host", a],
        ["guest", b],
      ]) {
        const report = await page
          .getByRole("region", { name: "Room status" })
          .locator("details pre")
          .first()
          .textContent({ timeout: 1000 })
          .catch(() => undefined);
        if (report) console.error("After refresh, " + role + "\n" + report);
      }
    }
    throw error;
  }
  finishStage("refreshToBothAuthenticated", reload);
  await downloadAttachment();
  assert.equal(await b.getByLabel(/Four-word PIN for/).count(), 0);
  assert(
    await b.evaluate(
      () => sessionStorage.getItem("p2party.roomReload.v1") === null,
    ),
  );
  await message(
    b,
    a,
    "Delivered after refreshing.",
    "refreshedReplyVisible",
    true,
  );
  const freshTab = await b.context().newPage();
  try {
    await freshTab.goto(b.url());
    await freshTab.getByLabel(/Four-word PIN for/).waitFor({ timeout: 30000 });
  } finally {
    await freshTab.close();
  }
  // Advance only this document's local grace clock as it closes. The new
  // document, signaling server and peer still have their normal clocks.
  await b.evaluate(() => {
    const now = Date.now.bind(Date);
    Date.now = () => now() + 16 * 60_000;
  });
  const expired = performance.now();
  await b.reload();
  const restore = b.getByLabel(/Four-word PIN for/);
  await restore.waitFor({ timeout: 30000 });
  finishStage("expiredRefreshToPinPrompt", expired);
  let wrong = pin.split(" ");
  wrong[0] = wrong[0] === "able" ? "about" : "able";
  await restore.fill(wrong.join(" "));
  await b.getByRole("button", { name: "Join room", exact: true }).click();
  await b
    .getByRole("alert")
    .filter({ hasText: "do not match this saved room" })
    .waitFor();
  await restore.fill(pin);
  const rejoin = performance.now();
  await b.getByRole("button", { name: "Join room", exact: true }).click();
  await Promise.all([connected(a), connected(b)]);
  finishStage("restoreToBothAuthenticated", rejoin);
  await message(b, a, "Named room reconnected.", "replyVisible", true);
  await b.getByRole("button", { name: "Leave room", exact: true }).click();
  const reenter = b.getByRole("button", {
    name: "Join this room",
    exact: true,
  });
  await expect(reenter).toBeVisible();
  await reenter.click({ timeout: 20000 });
  await restore.waitFor({ timeout: 30000 });
  await b.reload();
  await restore.waitFor({ timeout: 30000 });
  assert.deepEqual(pageErrors, []);
  if (mixedSigning) {
    const { contactProofBytes, contactSuites } =
      await import("p2party/contact-verifier");
    for (const [page, suite] of [
      [a, "ML-DSA-65"],
      [b, "SLH-DSA-SHA2-192s"],
    ]) {
      assert.deepEqual(proofs.get(page), {
        tag: contactSuites[suite].id.toString(16).padStart(2, "0"),
        proofBytes: contactProofBytes(suite),
      });
    }
  }
  if (process.env.P2PARTY_ROOM_PROFILE === "1")
    console.log(JSON.stringify({ stagesMs: stages }));
  assert.equal(fingerprintFailures, 0, "A named-room certificate check failed");
  console.log(
    "Two browsers exchanged encrypted messages and a file. The recipient downloaded the same bytes before and after refreshing. A fresh tab, an expired session and an explicit leave each required the PIN.",
  );
} finally {
  await browser.close();
}
