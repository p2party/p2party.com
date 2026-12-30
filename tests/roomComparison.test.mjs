import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { chromium, webkit } from "playwright";
import { decodeQR } from "qr/decode.js";

test.each(["chromium", "webkit"])(
  "%s keeps comparisons manual, local and scoped to the room and keys",
  async (engine) => {
    const bundle = await Bun.build({
      entrypoints: [resolve(import.meta.dir, "support/roomComparison.tsx")],
      target: "browser",
    });
    if (!bundle.success) throw new AggregateError(bundle.logs);
    const script = await bundle.outputs[0].text();
    const browser = await (engine === "webkit" ? webkit : chromium).launch();
    try {
      const page = await browser.newPage();
      page.setDefaultTimeout(5000);
      const unexpected = [];
      const url = "https://compare.test/";
      await page.route("**/*", (route) => {
        const path = route.request().url();
        if (path === url)
          return route.fulfill({
            contentType: "text/html",
            body: '<style>svg{width:20px}</style><div id="app"></div>',
          });
        if (path === url + "fixture.js")
          return route.fulfill({
            contentType: "text/javascript",
            body: script,
          });
        unexpected.push(path);
        return route.abort();
      });
      await page.goto(url);
      await page.evaluate(async () => {
        window.api = await import("./fixture.js");
        window.api.show();
      });
      const sidebar = page.locator("section").first();
      const button = (name) =>
        sidebar.getByRole("button", { name, exact: true });
      const verify = button("Verify Guest");
      const mark = button("I compared these words");
      const badge = page.getByRole("img", { name: /You compared/ });
      const qr = sidebar.getByRole("img", { name: /QR code/ });
      const panel = sidebar.locator("[data-say-words]");
      await verify.click();
      const words = await panel.getAttribute("data-say-words");
      expect(words.split(" ")).toHaveLength(8);
      await button("Show verification QR code").click();
      const pixels = await qr.evaluate(async (image) => {
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 192;
        const context = canvas.getContext("2d");
        context.drawImage(image, 0, 0, 192, 192);
        return new Uint8Array(
          context.getImageData(0, 0, 192, 192).data.buffer,
        ).toBase64();
      });
      expect(
        decodeQR({
          width: 192,
          height: 192,
          data: Buffer.from(pixels, "base64"),
        }),
      ).toBe(words);
      expect(await badge.count()).toBe(0);
      await mark.click();
      expect(await badge.count()).toBe(2);
      await verify.click();
      await page.evaluate(() => window.api.show());
      expect(await badge.count()).toBe(2);
      await verify.click();
      await button("Undo my comparison").click();
      expect(await badge.count()).toBe(0);

      // Changing the session (even with identical inputs), room or local
      // key drops both the badge and an open QR before new words resolve.
      for (const [room, local] of [
        ["one", "local"],
        ["two", "local"],
        ["two", "changed"],
      ]) {
        await mark.click();
        await button("Show verification QR code").click();
        await page.evaluate(
          ([room, local]) => window.api.show("guest", room, local),
          [room, local],
        );
        expect(await badge.count()).toBe(0);
        expect(await qr.count()).toBe(0);
        await mark.waitFor();
      }
      await mark.click();
      await page.evaluate(() => window.api.show("new-key"));
      expect(await badge.count()).toBe(0);
      expect(await panel.count()).toBe(0);
      await page.evaluate(() => window.api.show("guest"));
      expect(await badge.count()).toBe(0);
      expect(
        await page.evaluate(() => [localStorage.length, sessionStorage.length]),
      ).toEqual([0, 0]);
      expect(unexpected).toEqual([]);
    } finally {
      await browser.close();
    }
  },
  25_000,
);
