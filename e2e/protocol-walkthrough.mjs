// Set WALKTHROUGH_ORIGIN to exercise a running preview or the public site.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const origin = process.env.WALKTHROUGH_ORIGIN ?? "http://127.0.0.1:4173";
const browser = await chromium.launch();
const cases = [
  ["Encrypted rooms", "Verify and reassemble"],
  ["Testnet ledger", "Replace the input with its output"],
  ["Commitment tree", "Compare the native owner commitment"],
  ["Community voting", "Check one unit once"],
  ["Validator consensus", "Order, execute and certify"],
  ["Offline payments", "Recognize the payment locally"],
  ["At an offline counter", "Spend when the shop reconnects"],
];
try {
  const staticPage = await browser.newPage({ javaScriptEnabled: false });
  await staticPage.goto(origin + "/protocol/", { waitUntil: "networkidle" });
  const staticPanel = staticPage.locator("#walkthrough");
  await staticPanel.waitFor();
  assert(
    await staticPanel.evaluate(
      (node) =>
        Number.parseFloat(getComputedStyle(node).marginBlockEnd) >= 24 &&
        getComputedStyle(node.querySelector("h2")).fontWeight === "850",
    ),
    "The prerendered illustration must be styled before hydration.",
  );
  await staticPage.close();
  const automatic = await browser.newPage({
    viewport: { width: 1100, height: 800 },
    reducedMotion: "no-preference",
  });
  await automatic.goto(origin + "/protocol/#what-hazel-still-needs");
  const player = automatic.locator("#walkthrough");
  await automatic.waitForTimeout(1950);
  await player.getByText("Step 1 of 4", { exact: true }).waitFor();
  await player.locator("figure").scrollIntoViewIfNeeded();
  await player
    .getByText("Step 2 of 4", { exact: true })
    .waitFor({ timeout: 3300 });
  await player.getByRole("button", { name: "Pause", exact: true }).click();
  const pausedAt = await player.locator(".walk-count").textContent();
  await automatic.waitForTimeout(2000);
  assert.equal(await player.locator(".walk-count").textContent(), pausedAt);
  await automatic.close();
  for (const mobile of [false, true]) {
    const page = await browser.newPage({
      viewport: mobile
        ? { width: 360, height: 800 }
        : { width: 1280, height: 900 },
      colorScheme: mobile ? "dark" : "light",
      reducedMotion: mobile ? "reduce" : "no-preference",
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (
        m.type() === "error" &&
        /hydrat|content security policy/i.test(m.text())
      )
        errors.push(m.text());
    });
    page.on("request", (r) => {
      if (r.url().includes("/rpc") || r.method() !== "GET")
        errors.push("Unexpected network request from public illustration");
    });
    await page.goto(origin + "/protocol/#walkthrough-commitments");
    const panel = page.locator("#walkthrough");
    await panel
      .getByRole("heading", { name: "Hash the first owner’s two leaves" })
      .waitFor();
    const graph = panel.locator("canvas");
    await graph.waitFor();
    async function chartAtTop() {
      await page.waitForFunction(() => {
        const chart = document.querySelector("#walk-chart");
        const bounds = chart?.getBoundingClientRect();
        return (
          chart === document.activeElement &&
          bounds &&
          bounds.top >= 0 &&
          bounds.top < 32 &&
          document.querySelector("#walkthrough canvas").getBoundingClientRect()
            .bottom <= window.innerHeight
        );
      });
    }
    await chartAtTop();
    if (mobile) {
      await graph.scrollIntoViewIfNeeded();
      await page.waitForTimeout(2000);
      await panel.getByText("Step 1 of 4", { exact: true }).waitFor();
      await panel.getByRole("button", { name: "Play", exact: true }).waitFor();
    }
    await panel.getByRole("button", { name: "Next step" }).click();
    const bitmap = () => graph.evaluate((canvas) => canvas.toDataURL());
    const first = await bitmap();
    if (mobile) {
      await page.waitForTimeout(180);
      assert.equal(
        await bitmap(),
        first,
        "Reduced motion holds the arrows still",
      );
    } else {
      await page.waitForFunction(
        (initial) =>
          document.querySelector("#walkthrough canvas").toDataURL() !== initial,
        first,
        { timeout: 1700 },
      );
      await panel.getByRole("button", { name: "Play", exact: true }).click();
      await panel
        .getByText("Step 3 of 4", { exact: true })
        .waitFor({ timeout: 10000 });
      await panel.getByRole("button", { name: "Pause", exact: true }).click();
    }
    for (const [label, finalTitle] of cases) {
      await panel.getByRole("link", { name: label, exact: true }).click();
      await chartAtTop();
      await panel.getByText("Step 1 of 4", { exact: true }).waitFor();
      assert(
        await panel.getByRole("button", { name: "Previous step" }).isDisabled(),
      );
      for (let step = 1; step <= 3; step++)
        await panel.getByRole("button", { name: "Next step" }).click();
      await panel
        .getByRole("heading", { name: finalTitle, exact: true })
        .waitFor();
      assert(
        await panel.getByRole("button", { name: "Next step" }).isDisabled(),
      );
    }
    await panel
      .getByRole("button", { name: "Ordinary signed payment" })
      .click();
    await panel
      .getByRole("heading", { name: "The shop receives a signed payment" })
      .waitFor();
    for (let step = 1; step <= 3; step++)
      await panel.getByRole("button", { name: "Next step" }).click();
    await panel.getByText("Shop received 0 · café received 1").waitFor();
    await panel.getByRole("button", { name: "Prepared for the shop" }).click();
    for (let step = 1; step <= 3; step++)
      await panel.getByRole("button", { name: "Next step" }).click();
    await panel.getByRole("button", { name: "Replay", exact: true }).click();
    await panel.getByRole("button", { name: "Pause", exact: true }).click();
    await panel.getByText("Step 1 of 4", { exact: true }).waitFor();
    await panel
      .getByRole("link", { name: "Commitment tree", exact: true })
      .click();
    await panel.getByRole("button", { name: "Next step" }).click();
    await panel.getByRole("button", { name: "Next step" }).click();
    if (process.env.WALKTHROUGH_SCREENSHOTS) {
      await panel.screenshot({
        path:
          process.env.WALKTHROUGH_SCREENSHOTS +
          (mobile ? "-mobile.png" : "-desktop.png"),
      });
    }
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    );
    await panel
      .getByRole("link", { name: "Commitment tree", exact: true })
      .click();
    await chartAtTop();
    await panel
      .getByRole("link", { name: "Community voting", exact: true })
      .click();
    await chartAtTop();
    await page.goBack();
    await chartAtTop();
    assert(page.url().endsWith("#walkthrough-commitments"));
    assert.deepEqual(errors, []);
    await page.close();
  }
  const noJs = await browser.newPage({ javaScriptEnabled: false });
  await noJs.goto(origin + "/protocol/");
  await noJs
    .getByRole("heading", { name: "Walkthrough transcripts" })
    .waitFor();
  assert.equal(await noJs.locator("#walkthrough noscript li").count(), 32);
  await noJs
    .getByRole("link", { name: "Commitment tree", exact: true })
    .click();
  assert.equal(await noJs.locator(":target").evaluate((e) => e.tagName), "H4");
  console.log(
    "Seven illustrated paths and both offline outcomes passed at desktop and mobile sizes, including visible autoplay, pause, reduced motion and script-free transcripts.",
  );
} finally {
  await browser.close();
}
