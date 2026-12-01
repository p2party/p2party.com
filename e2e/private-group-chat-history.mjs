import assert from "node:assert/strict";
import { button, deliver } from "./private-group-browser.mjs";

/** Run once with two verified members. All messages pass through the real composer. */
export async function verifyPrivateGroupChatHistory(senderPage, receiverPage) {
  const sender = { page: senderPage };
  const receiver = { page: receiverPage };
  const own = senderPage
    .getByRole("list", { name: "Group members" })
    .getByRole("listitem")
    .filter({ hasText: / · You$/u });
  const name = (await own.innerText()).replace(/ · You$/u, "");
  const rows = (page) =>
    page.getByRole("list", { name: "Group messages" }).getByRole("listitem");
  const lastText = (page) =>
    rows(page)
      .last()
      .evaluate((row) => row.lastChild.textContent.trim());

  await deliver(sender, name, [receiver]);
  const first = await lastText(senderPage);
  for (let i = 0; i < 101; ++i) await deliver(sender, name, [receiver]);

  for (const page of [senderPage, receiverPage]) {
    assert.equal(await rows(page).count(), 100);
    assert.equal(await rows(page).filter({ hasText: first }).count(), 0);
    await button(page, "Show earlier messages").click();
    await rows(page).filter({ hasText: first }).waitFor();
  }
  await button(senderPage, "Latest messages").click();
  // The receiving browser stays on its older page as another real message arrives.
  await deliver(sender, name, []);
  const last = await lastText(senderPage);
  assert.ok(await rows(receiverPage).filter({ hasText: first }).isVisible());
  assert.equal(await rows(receiverPage).filter({ hasText: last }).count(), 0);
  await button(receiverPage, "Latest messages").click();
  await rows(receiverPage).filter({ hasText: last }).waitFor();
  assert.equal(await rows(receiverPage).count(), 100);
}
