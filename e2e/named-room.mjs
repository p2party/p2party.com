// Two empty browser profiles. Only synthetic rooms and messages are created.
// APP_URL defaults to loopback. Production smoke requires an explicit selection.
import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";

const app = new URL(process.env.APP_URL ?? "http://127.0.0.1:5840").origin;
const live =
  process.env.P2PARTY_LIVE_ROOM_SMOKE === "1" && app === "https://p2party.com";
assert(live || ["localhost", "127.0.0.1"].includes(new URL(app).hostname));
const browser = await chromium.launch({
  args: ["--disable-features=WebRtcHideLocalIpsWithMdns"],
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
      await context.addInitScript((url) => {
        localStorage.setItem("signalingServerUrl", JSON.stringify(url));
        localStorage.setItem("stunServerUrls", JSON.stringify([]));
      }, signaling.href);
    }
    return context.newPage();
  }
  const a = await profile(false),
    b = await profile(true);
  const navigate = performance.now();
  await a.goto(app + "/");
  assert.equal(await a.locator(".room-entry form").count(), 1);
  finishStage("homeReady", navigate);
  await a.getByRole("button", { name: "Create a room", exact: true }).click();
  await a.getByLabel("Two-word room name").waitFor();
  const create = performance.now();
  await a.getByRole("button", { name: "Create room", exact: true }).click();
  await a.locator("[data-room-invite-pin]").waitFor({ timeout: 30000 });
  finishStage("createToInvite", create);
  const name = await a.locator("[data-room-invite-name]").innerText();
  const pin = await a.locator("[data-room-invite-pin]").innerText();
  assert.equal(name.split(" ").length, 2);
  assert.equal(pin.split(" ").length, 4);
  await a.getByText("Reading the words aloud?", { exact: true }).click();
  const check = await a.locator("details.room-options strong").innerText();
  await a
    .getByText("Share the room name by link or QR code", { exact: true })
    .click();
  const nameUrl = new URL(await a.getByLabel("Room name link").inputValue());
  assert.equal(nameUrl.origin, "https://p2party.com");
  assert.equal(
    nameUrl.hash,
    "#name=" + encodeURIComponent(name.replace(" ", "-")),
  );
  const openInvite = performance.now();
  await b.goto(app + nameUrl.pathname + nameUrl.hash);
  await expect(b.getByLabel("Two-word room name")).toHaveValue(name, {
    timeout: 30000,
  });
  finishStage("openNameLink", openInvite);
  assert.equal(
    await b.getByLabel("Four-word PIN", { exact: true }).inputValue(),
    "",
  );
  await b
    .getByLabel("Two-word room name")
    .fill(name.toUpperCase().replace(" ", "—"));
  const pinField = b.getByLabel("Four-word PIN", { exact: true });
  const enter = b.getByRole("button", { name: "Enter room", exact: true });
  await pinField.fill(pin + " " + (check === "about" ? "able" : "about"));
  await enter.click();
  await b
    .getByRole("alert")
    .filter({ hasText: "check word does not match" })
    .waitFor();
  assert.equal(new URL(b.url()).pathname, "/rooms/");
  await pinField.fill(pin.toUpperCase());
  await b.evaluate(() => {
    window.roomTicks = 0;
    window.roomTimer = setInterval(() => window.roomTicks++, 15);
  });
  const derive = performance.now();
  await enter.click();
  await b
    .getByRole("button", { name: "Connect", exact: true })
    .waitFor({ timeout: 30000 });
  finishStage("submitPinToConnectButton", derive);
  assert(
    await b.evaluate(() => {
      clearInterval(window.roomTimer);
      return window.roomTicks >= 3;
    }),
  );
  assert.equal(await b.locator("#join-room-pin").count(), 0);
  const connect = performance.now();
  await b.getByRole("button", { name: "Connect", exact: true }).click();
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
  async function message(from, to, body, stage) {
    const input = from.locator("textarea");
    await input.fill(body);
    const sent = performance.now();
    await input.press("Enter");
    await to
      .getByText(body, { exact: true })
      .first()
      .waitFor({ timeout: 30000 });
    finishStage(stage, sent);
  }
  await Promise.all([connected(a), connected(b)]);
  finishStage("connectToBothAuthenticated", connect);
  await message(a, b, "Named room delivery check.", "firstMessageVisible");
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
  const restore = b.getByLabel(/Four-word PIN for/);
  await restore.waitFor({ timeout: 30000 });
  finishStage("reloadToPinPrompt", reload);
  let wrong = pin.split(" ");
  wrong[0] = wrong[0] === "able" ? "about" : "able";
  await restore.fill(wrong.join(" "));
  await b.getByRole("button", { name: "Connect", exact: true }).click();
  await b
    .getByRole("alert")
    .filter({ hasText: "do not match this saved room" })
    .waitFor();
  await restore.fill(pin + " " + check);
  const rejoin = performance.now();
  await b.getByRole("button", { name: "Connect", exact: true }).click();
  await Promise.all([connected(a), connected(b)]);
  finishStage("restoreToBothAuthenticated", rejoin);
  await message(b, a, "Named room reconnected.", "replyVisible");
  if (process.env.P2PARTY_ROOM_PROFILE === "1")
    console.log(JSON.stringify({ stagesMs: stages }));
  console.log(
    "Two fresh browsers joined by name and four words, exchanged encrypted messages, rejected transcription errors and rejoined after reload.",
  );
} finally {
  await browser.close();
}
