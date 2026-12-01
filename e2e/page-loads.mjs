import { chromium } from "playwright";

// Each route gets a cold browser context. Leave time for the site's idle prefetches.
const origin = new URL(process.env.APP_URL ?? "http://127.0.0.1:5379").origin;
const routes = [
  "/",
  "/blind-chat/",
  "/protocol/",
  "/roadmap/",
  "/wallet/",
  "/explorer/testnet/",
];
const browser = await chromium.launch();
try {
  for (const route of routes) {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.name));
    await page.goto(new URL(route, origin).href, { waitUntil: "load" });
    await page.waitForTimeout(3000);
    const result = await page.evaluate(() => {
      const scripts = performance
        .getEntriesByType("resource")
        .filter((entry) => {
          const url = new URL(entry.name);
          return url.origin === location.origin && /\.m?js$/.test(url.pathname);
        });
      return {
        scripts: scripts.length,
        decodedJSBytes: scripts.reduce((n, r) => n + r.decodedBodySize, 0),
        overflow: document.documentElement.scrollWidth > innerWidth,
      };
    });
    console.log(JSON.stringify({ route, ...result, errors }));
    await context.close();
    if (result.overflow || errors.length || !result.scripts)
      process.exitCode = 1;
  }
} finally {
  await browser.close();
}
