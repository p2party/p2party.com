#!/usr/bin/env node
// ============================================================================
// Render the link-preview image: public/share-preview.png, 1200x630.
//
//   node scripts/renderSharePreview.mjs
//
// Link previews do not render SVG, so og:image and twitter:image need a
// raster. This draws the landing page's hero -- the cat logo, the eyebrow,
// "Privacy That Fights Back" -- with the site's own colours, type and hard
// orange shadow, in headless Chromium, and writes a PNG. Rerun it after the
// logo or the palette changes; index.html names the result.
// ============================================================================
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const WIDTH = 1200;
const HEIGHT = 630;
const OUTPUT = fileURLToPath(
  new URL("../public/share-preview.png", import.meta.url),
);
const logo = await readFile(
  new URL("../public/logo-cat-tight.svg", import.meta.url),
  "utf8",
);

// The values src/index.css and Tailwind's theme give these tokens.
const page = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  :root {
    --ink: oklch(14.1% 0.005 285.823);           /* zinc-950 */
    --muted: oklch(44.2% 0.017 285.786);         /* zinc-600 */
    --orange: oklch(64.6% 0.222 41.116);         /* orange-600 */
    --dark-orange: #eb5e28;                      /* darkOrange */
    --grid: rgb(249 115 22 / 10%);
    --sans: system-ui, "Helvetica Neue", Helvetica, Arial, sans-serif;
    --mono: ui-monospace, SFMono-Regular, Menlo, monospace;
  }
  * { box-sizing: border-box; margin: 0; }
  html, body { width: ${WIDTH}px; height: ${HEIGHT}px; }
  body {
    display: grid;
    grid-template-columns: 1fr 360px;
    align-items: center;
    gap: 64px;
    padding: 72px 88px;
    background: radial-gradient(var(--grid) 1.5px, transparent 2px) 0 0 / 28px 28px white;
    border: 10px solid var(--ink);
    color: var(--ink);
    font-family: var(--sans);
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 14px;
    font-weight: 900;
    font-size: 44px;
    letter-spacing: -0.055em;
  }
  .brand svg { width: 34px; height: 48px; }
  .eyebrow {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    margin-top: 40px;
    padding: 8px 14px;
    border: 3px solid var(--ink);
    font: 700 16px/1 var(--mono);
    letter-spacing: 0.1em;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .eyebrow i { width: 10px; height: 10px; background: var(--dark-orange); }
  h1 {
    margin-top: 24px;
    font-size: 96px;
    line-height: 1.02;
    font-weight: 900;
    letter-spacing: -0.055em;
  }
  h1 span { display: block; white-space: nowrap; }
  h1 span + span { color: var(--orange); }
  .mark {
    display: grid;
    place-items: center;
    width: 360px;
    height: 400px;
    border: 5px solid var(--ink);
    background: white;
    box-shadow: 18px 18px 0 0 var(--dark-orange);
  }
  .mark svg { width: 236px; height: 334px; }
</style>
</head>
<body>
  <div>
    <div class="brand">${logo}p2party</div>
    <div class="eyebrow"><i></i>no accounts · peer-to-peer · no cloud storage</div>
    <h1><span>Privacy That</span><span>Fights Back</span></h1>
  </div>
  <div class="mark">${logo}</div>
</body>
</html>`;

const browser = await chromium.launch();
try {
  const tab = await browser.newPage({
    viewport: { width: WIDTH, height: HEIGHT },
    deviceScaleFactor: 1,
  });
  await tab.setContent(page);
  await tab.screenshot({ path: OUTPUT, type: "png" });
  console.log(`  ${OUTPUT} ${WIDTH}x${HEIGHT}`);
} finally {
  await browser.close();
}
