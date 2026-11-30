import assert from "node:assert/strict";
import { chromium, firefox, webkit } from "playwright";

const origin = new URL(process.env.APP_URL ?? "http://127.0.0.1:5379").origin;
const engine = { chromium, firefox, webkit }[process.env.BROWSER ?? "chromium"];
const browser = await engine.launch();
try {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  await page.goto(origin);
  await page.getByRole("link", { name: /Try blind rendezvous/ }).click();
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
  const reference = trial.getByRole("checkbox", {
    name: "Compare with the two-second reference schedule",
  });
  assert.equal(await reference.isChecked(), false);
  await trial.getByRole("button", { name: "Run blind discovery" }).click();
  await trial
    .getByRole("status")
    .filter({ hasText: /inside this tab|fast trial timed out/ })
    .waitFor({ timeout: 15000 });
  const fastOutcome = await trial.getByRole("status").innerText();
  assert.match(
    fastOutcome,
    /Both peers verified the same connection|Choose the two-second reference schedule/,
  );
  await reference.check();
  await trial.getByRole("button", { name: "Run blind discovery" }).click();
  await trial
    .getByRole("button", { name: "Run discovery again" })
    .waitFor({ timeout: 90000 });
  const outcome = await trial.getByRole("status").innerText();
  assert.match(outcome, /Both peers verified the same connection/);
  assert.match(outcome, /2 local stores/);
  assert.match(outcome, /[1-9][\d.]* MB\s+inside this tab/);
  assert.deepEqual(external, []);
  console.log(fastOutcome, outcome);
} finally {
  await browser.close();
}
