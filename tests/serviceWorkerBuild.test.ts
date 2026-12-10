import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { readFileSync } from "node:fs";
import {
  linkedFiles,
  precacheFor,
  stampWorker,
  stampedPrecache,
  stylesheetFiles,
} from "../scripts/serviceWorkerManifest.mjs";

const ROUTES = ["/", "/r/", "/blog/", "/privacy/"];

const page = (...tags: string[]) =>
  `<!doctype html><html><head>${tags.join("")}</head><body></body></html>`;

const roomHead = [
  '<link rel="manifest" href="/manifest.webmanifest">',
  '<link rel="icon" href="/favicon.ico">',
  '<link rel="stylesheet" href="/assets/app-1.css">',
  '<link rel="modulepreload" href="/assets/app-1.js">',
  '<script type="module" src="/assets/entry-1.js"></script>',
  '<link rel="canonical" href="https://p2party.com/r/">',
  '<link rel="alternate" href="/feed.xml">',
  '<script src="https://elsewhere.example/a.js"></script>',
  '<link rel="modulepreload" href="/wallet/assets/signer.js">',
];

const roots: string[] = [];

/** A build with what the worker looks at: pages, a manifest and some assets. */
const build = (changes: Record<string, string> = {}) => {
  const dist = mkdtempSync(join(tmpdir(), "p2party-worker-"));
  roots.push(dist);
  const files: Record<string, string> = {
    "index.html": page(...roomHead),
    "r/index.html": page(...roomHead),
    "blog/index.html": page(),
    "privacy/index.html": page(),
    "manifest.webmanifest": JSON.stringify({
      icons: [{ src: "/icons/192.png" }, { src: "/icons/512.png" }],
    }),
    "favicon.ico": "ico",
    "icons/192.png": "192",
    "icons/512.png": "512",
    "assets/entry-1.js": "entry",
    "assets/app-1.js": "app",
    "assets/room-1.js": "room",
    "assets/room-1.css": "room-css",
    "assets/blog-1.js": "blog",
    "assets/guide-1.js": "guide text",
    "assets/later-1.js": "the room's code, loaded when a room is opened",
    "assets/app-1.css":
      'a{background:url("/assets/font-1.woff2")} b{background:url(data:image/png;base64,AAA)} c{background:url(https://elsewhere.example/x.png)}',
    "assets/font-1.woff2": "font",
    "assets/logo-1.svg": "logo",
    "vendor/p2party-1.2.3/libcrypto.wasm": "wasm",
    "wallet/assets/signer.js": "signer",
    ".vite/manifest.json": JSON.stringify({
      "index.html": {
        file: "assets/entry-1.js",
        isEntry: true,
        dynamicImports: [
          "src/pages/blog.tsx",
          "src/content/guide.md?guide",
          "src/lib/later.ts",
          "src/room.tsx",
        ],
      },
      "src/app.tsx": {
        file: "assets/app-1.js",
        imports: ["src/room.tsx"],
        assets: ["assets/logo-1.svg"],
      },
      "src/room.tsx": {
        file: "assets/room-1.js",
        css: ["assets/room-1.css"],
      },
      "src/pages/blog.tsx": { file: "assets/blog-1.js" },
      "src/content/guide.md?guide": { file: "assets/guide-1.js" },
      "src/lib/later.ts": { file: "assets/later-1.js" },
    }),
    ...changes,
  };
  for (const [name, text] of Object.entries(files)) {
    const target = join(dist, name);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
  return dist;
};

afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

describe("what a build's service worker keeps", () => {
  test("reads what a page loads by itself and nothing else", () => {
    expect(linkedFiles(page(...roomHead))).toEqual([
      "/manifest.webmanifest",
      "/favicon.ico",
      "/assets/app-1.css",
      "/assets/app-1.js",
      "/assets/entry-1.js",
    ]);
  });

  test("reads the files a stylesheet loads that are the site's own", () => {
    expect(
      stylesheetFiles(
        'a{background:url("/assets/a.woff2")} b{background:url( /assets/b.svg?x=1 )} c{background:url(data:image/png;base64,AAA)} d{background:url(https://x.example/y.png)}',
      ),
    ).toEqual(["/assets/a.woff2", "/assets/b.svg"]);
  });

  test("needs a room's pages, their files and the wasm before it installs", async () => {
    const precache = await precacheFor(build(), ROUTES);
    expect(precache.pages).toEqual([...ROUTES].sort());
    expect(precache.core).toEqual([
      "/",
      "/assets/app-1.css",
      "/assets/app-1.js",
      "/assets/entry-1.js",
      "/assets/font-1.woff2",
      "/favicon.ico",
      "/manifest.webmanifest",
      "/r/",
      "/vendor/p2party-1.2.3/libcrypto.wasm",
    ]);
    expect(precache.core).not.toContain("/wallet/assets/signer.js");
  });

  test("wants the rest of a room's code later, without the pages and text of the site", async () => {
    const { more, core } = await precacheFor(build(), ROUTES);
    // The entry lists the pages, their text and the room's code alike as
    // dynamic imports. The pages and text are left to the network.
    expect(more).toEqual([
      "/assets/later-1.js",
      "/assets/logo-1.svg",
      "/assets/room-1.css",
      "/assets/room-1.js",
      "/icons/192.png",
      "/icons/512.png",
    ]);
    expect(more.filter((path: string) => core.includes(path))).toEqual([]);
  });

  test("changes its version whenever a file it keeps does, even one that keeps its name", async () => {
    const first = await precacheFor(build(), ROUTES);
    expect((await precacheFor(build(), ROUTES)).version).toBe(first.version);
    expect(first.version).toMatch(/^[0-9a-f]{16}$/u);

    for (const changed of [
      { "icons/192.png": "another icon" },
      { "assets/app-1.js": "app, changed" },
      { "r/index.html": page("<title>changed</title>", ...roomHead) },
    ])
      expect((await precacheFor(build(changed), ROUTES)).version).not.toBe(
        first.version,
      );
    expect((await precacheFor(build(), [...ROUTES, "/new/"])).version).not.toBe(
      first.version,
    );
    // What it does not keep does not change it.
    expect(
      (
        await precacheFor(
          build({ "assets/blog-1.js": "blog, changed" }),
          ROUTES,
        )
      ).version,
    ).toBe(first.version);
  });

  test("stops the build when a page it needs or a file it would keep is missing", async () => {
    await expect(precacheFor(build(), ["/"])).rejects.toThrow("/r/");
    const missing = build();
    rmSync(join(missing, "assets", "font-1.woff2"));
    await expect(precacheFor(missing, ROUTES)).rejects.toThrow(
      "/assets/font-1.woff2",
    );
  });
});

describe("stamping the worker", () => {
  const source = readFileSync(
    new URL("../public/sw.js", import.meta.url),
    "utf8",
  );

  test("puts a build's lists in place of the empty ones, as many times as it is run", async () => {
    const precache = await precacheFor(build(), ROUTES);
    const stamped = stampWorker(source, precache);
    expect(stamped).not.toBe(source);
    expect(stampedPrecache(stamped)).toEqual(precache);
    expect(stampWorker(stamped, precache)).toBe(stamped);

    const next = await precacheFor(
      build({ "assets/app-1.js": "another build" }),
      ROUTES,
    );
    expect(stampedPrecache(stampWorker(stamped, next))).toEqual(next);
    // Everything but the lists is left as it was written.
    expect(
      stampWorker(stamped, next).replace(
        /\/\* precache:begin[^]*precache:end \*\//u,
        "",
      ),
    ).toBe(source.replace(/\/\* precache:begin[^]*precache:end \*\//u, ""));
  });

  test("is not a worker that can be published until it has been stamped", () => {
    expect(() => stampedPrecache(source)).toThrow("was not stamped");
    expect(() => stampedPrecache("self.nothing = true;")).toThrow(
      "precache markers",
    );
    expect(() =>
      stampedPrecache("/* precache:begin */ { oops /* precache:end */"),
    ).toThrow("cannot be read");
  });
});
