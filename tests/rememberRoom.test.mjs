import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { chromium, webkit } from "playwright";

test.each(["chromium", "webkit"])(
  "%s restores a closed room by an explicit click once on this device",
  async (engine) => {
    const bundle = await Bun.build({
      entrypoints: [resolve(import.meta.dir, "support/rememberRoom.tsx")],
      target: "browser",
    });
    if (!bundle.success) throw new AggregateError(bundle.logs);
    const script = await bundle.outputs[0].text();
    const browser =
      engine === "webkit"
        ? await webkit.launch()
        : await chromium.launch({ args: ["--disable-background-networking"] });
    try {
      const ctx = await browser.newContext();
      const url = "https://remember.test/r/";
      const unexpected = [];
      await ctx.route("**/*", (route) => {
        const path = route.request().url();
        if (path === url)
          return route.fulfill({
            contentType: "text/html",
            body: '<div id="app"></div>',
          });
        if (path === url + "fixture.js")
          return route.fulfill({
            contentType: "text/javascript",
            body: script,
          });
        unexpected.push(path);
        return route.abort();
      });
      const visit = async () => {
        const page = await ctx.newPage();
        await page.goto(url);
        await page.evaluate(async () => {
          window.api = await import("./fixture.js");
          window.api.mount();
        });
        return page;
      };
      // runBeforeUnload returns before the pagehide handler has run.
      const closeTab = async (page) => {
        const closed = page.waitForEvent("close");
        await page.close({ runBeforeUnload: true });
        await closed;
      };
      const first = await visit();
      const checkbox = first.getByRole("checkbox");
      expect(await checkbox.isChecked()).toBe(false);
      await checkbox.click();
      await first.waitForFunction(() => window.api.rememberRoomsEnabled());
      await first.evaluate(() => window.api.saveOnClose());
      expect(await first.evaluate(() => window.api.rememberedRooms())).toEqual(
        [],
      );
      await closeTab(first);

      const next = await visit();
      const resume = next.getByRole("button", { name: /Resume room/ });
      await resume.waitFor({ timeout: 5000 });
      expect(
        await next.evaluate(() =>
          Object.keys(localStorage).some((key) =>
            key.startsWith("p2party.remember-room.v1.pending."),
          ),
        ),
      ).toBe(false);
      expect(
        await next.evaluate(() => window.api.peerRoomEntry().request),
      ).toBeNull();
      expect(await next.locator("body").innerText()).not.toContain(
        "Private room member",
      );
      const saved = await next.evaluate(async () => {
        const name = "p2party.remember-room.v1";
        const read = (req) =>
          new Promise((ok) => {
            req.onsuccess = () => ok(req.result);
          });
        const db = await read(indexedDB.open(name));
        const tx = db.transaction(["keys", "rooms"]);
        const [key, rows] = await Promise.all([
          read(tx.objectStore("keys").get(localStorage.getItem(name))),
          read(tx.objectStore("rooms").getAll()),
        ]);
        db.close();
        const [row] = rows;
        return {
          extractable: key.extractable,
          encrypted:
            row.sealed instanceof Uint8Array &&
            row.wrapped instanceof ArrayBuffer,
          leaks:
            ["claim", "key", "state"].some((prop) => prop in row) ||
            JSON.stringify(localStorage).includes("Private room member"),
        };
      });
      expect(saved).toEqual({
        extractable: false,
        encrypted: true,
        leaks: false,
      });
      await resume.click();
      await next.waitForFunction(
        () => window.api.peerRoomEntry().request?.kind === "restore",
      );
      expect(await next.evaluate(() => window.api.rememberedRooms())).toEqual(
        [],
      );
      await next.evaluate(() => window.api.restore());
      await expect(next.evaluate(() => window.api.restore())).rejects.toThrow();
      expect(next.url()).toBe(url);

      // Forget cancels cleanly, checks the exact displayed revision, and
      // removes only the chosen room's vault and history.
      const savedTabs = await visit();
      await savedTabs.evaluate(async () => {
        await window.api.saveOnClose();
        await window.api.saveOnClose();
      });
      await closeTab(savedTabs);
      const review = await visit();
      review.setDefaultTimeout(5000);
      const forget = review.getByRole("button", { name: "Forget room 1" });
      const confirm = review.getByRole("button", {
        name: "Forget room",
        exact: true,
      });
      await review.getByRole("button", { name: "Resume room 2" }).waitFor();
      expect(await review.getByText(/Expires in 24h/).count()).toBe(2);
      const [old, other] = await review.evaluate(() =>
        window.api.rememberedRooms(),
      );
      await forget.click();
      await review.getByRole("button", { name: "Cancel" }).click();
      expect(await review.evaluate(() => window.api.rememberedRooms())).toEqual(
        [old, other],
      );
      await forget.click();
      const updated = await review.evaluate(async (room) => {
        const api = window.api;
        const handoff = await api.takeRememberedRoom(room);
        await api.prepareRememberRoom();
        api.rememberRoom(handoff);
        return api.rememberedRooms();
      }, old);
      expect(updated[0].revision).not.toBe(old.revision);
      await confirm.click();
      await review.getByText(/saved room changed or expired/).waitFor();
      expect(await review.evaluate(() => window.api.rememberedRooms())).toEqual(
        updated,
      );
      expect(
        await review.evaluate((room) => window.api.savedData(room.id), old),
      ).toEqual([1, 1]);
      await forget.click();
      await confirm.click();
      await review
        .getByRole("button", { name: "Resume room 2" })
        .waitFor({ state: "hidden" });
      expect(await review.evaluate(() => window.api.rememberedRooms())).toEqual(
        [other],
      );
      expect(
        await review.evaluate((room) => window.api.savedData(room.id), old),
      ).toEqual([0, 0]);
      expect(
        await review.evaluate((room) => window.api.savedData(room.id), other),
      ).toEqual([1, 1]);
      expect(
        await review.evaluate(() => window.api.peerRoomEntry().request),
      ).toBeNull();
      await forget.click();
      await confirm.click();
      await forget.waitFor({ state: "hidden" });
      expect(await review.getByRole("checkbox").isChecked()).toBe(true);

      // The original tab reload path takes precedence and removes the device copy.
      const tab = await visit();
      await tab.evaluate(() => window.api.saveOnClose());
      await tab.reload();
      const reload = await tab.evaluate(async () => {
        const api = await import("./fixture.js");
        const entry = api.takeGroupHandoff();
        return { tab: !!entry?.state, device: await api.rememberedRooms() };
      });
      expect(reload).toEqual({ tab: true, device: [] });

      const explicit = await visit();
      expect(await explicit.evaluate(() => window.api.saveOnClose(true))).toBe(
        true,
      );
      expect(
        await explicit.evaluate(() => window.api.takeGroupHandoff()),
      ).toBeUndefined();
      const savedRoom = await visit();
      await savedRoom.getByRole("button", { name: /Resume room/ }).click();
      await savedRoom.waitForFunction(
        () => window.api.peerRoomEntry().request?.kind === "restore",
      );
      await savedRoom.evaluate(() => window.api.restore());
      const second = await visit();
      await second.evaluate(() => window.api.saveOnClose());
      await closeTab(second);
      const last = await visit();
      await last
        .getByRole("button", { name: /Resume room/ })
        .waitFor({ timeout: 5000 });
      expect(
        await last.evaluate(async () => {
          const [room] = await window.api.rememberedRooms();
          const claims = await Promise.all([
            window.api.takeRememberedRoom(room),
            window.api.takeRememberedRoom(room),
          ]);
          window.sample = claims.find(Boolean);
          return claims.filter(Boolean).length;
        }),
      ).toBe(1);
      const checks = await last.evaluate(async () => {
        const api = window.api;
        await api.prepareRememberRoom();
        api.rememberRoom({ ...window.sample, offlineTexts: false });
        const ineligible = await api.rememberedRooms();
        api.rememberRoom(window.sample);
        const [old] = await api.rememberedRooms();
        api.rememberRoom(window.sample);
        const stale = await api.takeRememberedRoom(old);
        const [room] = await api.rememberedRooms();
        const db = await new Promise((ok) => {
          const request = indexedDB.open("p2party.remember-room.v1");
          request.onsuccess = () => ok(request.result);
        });
        await new Promise((ok) => {
          const tx = db.transaction("rooms", "readwrite");
          const store = tx.objectStore("rooms");
          const request = store.get(room.id);
          request.onsuccess = () => {
            const value = request.result;
            value.sealed[0] ^= 1;
            store.put(value);
          };
          tx.oncomplete = ok;
        });
        db.close();
        const damaged = await api
          .takeRememberedRoom(room)
          .catch(() => undefined);
        api.rememberRoom(window.sample);
        const now = Date.now;
        Date.now = () => now() + 24 * 60 * 60_000;
        const expired = await api.rememberedRooms();
        Date.now = now;
        return { ineligible, stale: !!stale, damaged: !!damaged, expired };
      });
      expect(checks).toEqual({
        ineligible: [],
        stale: false,
        damaged: false,
        expired: [],
      });
      await last.evaluate(() => window.api.saveOnClose());
      await last.evaluate(() => window.api.rememberRoom(window.sample));
      await last.getByRole("checkbox").click();
      await last
        .getByRole("button", { name: "Delete all return keys" })
        .click();
      await last.waitForFunction(() => !window.api.rememberRoomsEnabled());
      await closeTab(last);
      const disabled = await visit();
      expect(await disabled.getByRole("checkbox").isChecked()).toBe(false);
      expect(
        await disabled.evaluate(() => window.api.rememberedRooms()),
      ).toEqual([]);
      expect(unexpected).toEqual([]);
    } finally {
      await browser.close();
    }
  },
  25_000,
);
