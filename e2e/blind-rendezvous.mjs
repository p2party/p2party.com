import assert from "node:assert/strict";
import { chromium, firefox, webkit } from "playwright";

const origin = new URL(process.env.APP_URL ?? "http://127.0.0.1:5379").origin;
const engine = { chromium, firefox, webkit }[process.env.BROWSER ?? "chromium"];
const browser = await engine.launch();
try {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  await page.goto(origin);
  await page
    .getByRole("link", { name: /How browsers find each other/ })
    .click();
  await page
    .getByRole("link", { name: "Open blind chat", exact: true })
    .click();
  await page.getByRole("link", { name: /Try the demo on this device/ }).click();
  assert.equal(new URL(page.url()).pathname, "/blind-chat/demo/");
  const trial = page.locator("#blind-rendezvous");
  await trial.getByRole("button", { name: "Run blind discovery" }).waitFor();
  const external = [];
  page.on("request", (request) => {
    if (new URL(request.url()).origin !== origin)
      external.push(new URL(request.url()).origin);
  });
  page.on("websocket", (socket) => external.push(new URL(socket.url()).origin));
  await trial.getByRole("button", { name: "Run blind discovery" }).click();
  await trial.getByRole("button", { name: "Stop experiment" }).click();
  assert.match(await trial.getByRole("status").textContent(), /stopped/);
  assert.equal(await trial.getByRole("checkbox").count(), 0);
  await trial.getByRole("button", { name: "Run blind discovery" }).click();
  await trial
    .getByRole("button", { name: "Run discovery again" })
    .waitFor({ timeout: 20000 });
  const outcome = await trial.getByRole("status").innerText();
  assert.match(outcome, /Both peers verified the same connection/);
  await trial.getByText("View this run’s measurements").click();
  const metrics = await trial.locator("details[open]").innerText();
  assert.match(metrics, /2 local stores/);
  assert.match(metrics, /[1-9][\d.]* MB inside this tab/);
  assert.deepEqual(external, []);
  console.log(outcome, metrics);
} finally {
  await browser.close();
}
