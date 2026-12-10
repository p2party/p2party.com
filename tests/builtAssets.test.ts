import { afterAll, describe, expect, test } from "bun:test";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

import { builtSite, routeFile } from "./support/site";
import { NOT_FOUND, ROUTES, WALLET_ROUTE } from "../scripts/siteRoutes.mjs";
import { loaders, PAGE_MODULES } from "../src/pages/registry";
import { pagesForPath } from "../src/pages/routeTable";
import { ROUTE_CHUNKS_ID } from "../src/lib/routePrefetch";

import type { PageKey } from "../src/pages/registry";

/**
 * What the built site makes a browser download, read from the output the
 * bucket would receive. Byte limits are named here so a change that grows a
 * download past them has to change the limit, in review.
 */
const site = builtSite();
afterAll(() => site.remove());

const file = (path: string) => join(site.dist, path.replace(/^\//u, ""));

/** Width and height from a PNG's IHDR chunk. */
const pngSize = (bytes: Buffer) => {
  expect(bytes.subarray(0, 8)).toEqual(
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  );
  expect(bytes.subarray(12, 16).toString("latin1")).toBe("IHDR");
  return `${bytes.readUInt32BE(16).toString()}x${bytes.readUInt32BE(20).toString()}`;
};

describe("the web manifest's icons", () => {
  // Chrome downloads one manifest icon on every first visit to judge whether
  // the site can be installed, so the icons are as small as their sizes allow.
  // The pair Chrome and Android ask for; Chrome wants at least 144 px.
  const ICON_LIMIT_BYTES: Record<string, number> = {
    "192x192": 40_000,
    "512x512": 130_000,
  };
  const manifest = JSON.parse(
    readFileSync(file("manifest.webmanifest"), "utf8"),
  ) as {
    icons: { src: string; type: string; sizes: string; purpose?: string }[];
  };

  const offered = (purpose: string) =>
    manifest.icons.filter((icon) => (icon.purpose ?? "any") === purpose);

  // The "any" icons are the cat on a transparent ground. The maskable ones are
  // the app icon's orange tile, which a phone's launcher cuts to its own shape.
  test.each(["any", "maskable"])(
    "offer a 192 and a 512 px PNG for %s use, each under its limit",
    (purpose) => {
      const icons = offered(purpose);
      expect(icons.map((icon) => icon.sizes).sort()).toEqual(
        Object.keys(ICON_LIMIT_BYTES).sort(),
      );
      for (const icon of icons) {
        const bytes = readFileSync(file(icon.src));
        expect({
          src: icon.src,
          type: icon.type,
          size: pngSize(bytes),
        }).toEqual({
          src: icon.src,
          type: "image/png",
          size: icon.sizes,
        });
        expect(statSync(file(icon.src)).size).toBeLessThan(
          ICON_LIMIT_BYTES[icon.sizes],
        );
      }
    },
  );

  test("name no purpose but any and maskable", () => {
    expect(offered("any").length + offered("maskable").length).toBe(
      manifest.icons.length,
    );
  });

  test("keep the maskable icons opaque, as a launcher fills their corners itself", () => {
    for (const icon of offered("maskable"))
      // PNG colour type 2 is RGB without an alpha channel.
      expect({
        src: icon.src,
        colourType: readFileSync(file(icon.src))[25],
      }).toEqual({ src: icon.src, colourType: 2 });
  });
});

describe("the favicon files", () => {
  // Google Search shows ICO and PNG favicons of at least 48 px, and a browser
  // without SVG icons asks for /favicon.ico by itself on every first visit.
  test("favicon.ico holds square 16, 32 and 48 px frames and stays small", () => {
    const bytes = readFileSync(file("favicon.ico"));
    // The header: reserved 0, type 1 for icons, then the number of frames.
    expect([bytes.readUInt16LE(0), bytes.readUInt16LE(2)]).toEqual([0, 1]);
    const frames = Array.from({ length: bytes.readUInt16LE(4) }, (_, index) => {
      const entry = 6 + index * 16;
      return {
        size: `${(bytes[entry] || 256).toString()}x${(bytes[entry + 1] || 256).toString()}`,
        length: bytes.readUInt32LE(entry + 8),
        offset: bytes.readUInt32LE(entry + 12),
      };
    });
    expect(frames.map((frame) => frame.size)).toEqual([
      "16x16",
      "32x32",
      "48x48",
    ]);
    for (const { length, offset } of frames)
      expect(offset + length).toBeLessThanOrEqual(bytes.length);
    expect(bytes.length).toBeLessThan(20_000);
  });

  test("the apple-touch-icon is a 180 px PNG without transparency", () => {
    const bytes = readFileSync(file("apple-touch-icon.png"));
    expect(pngSize(bytes)).toBe("180x180");
    // iOS paints transparent pixels black; colour type 2 is RGB without alpha.
    expect(bytes[25]).toBe(2);
    expect(bytes.length).toBeLessThan(40_000);
  });
});

/** One chunk of Vite's build manifest (dist/.vite/manifest.json). */
interface Chunk {
  file: string;
  isEntry?: boolean;
  isDynamicEntry?: boolean;
  imports?: string[];
  dynamicImports?: string[];
}

const viteManifest = (): Record<string, Chunk> =>
  JSON.parse(readFileSync(file(".vite/manifest.json"), "utf8")) as Record<
    string,
    Chunk
  >;

describe("each prerendered page preloads its own route's chunks", () => {
  const chunks = viteManifest();
  const entry = Object.values(chunks).find((chunk) => chunk.isEntry === true);

  /** A chunk and every chunk it imports statically, by manifest key. */
  const statically = (key: string, seen = new Set<string>()): Set<string> => {
    if (seen.has(key)) return seen;
    seen.add(key);
    for (const imported of chunks[key].imports ?? [])
      statically(imported, seen);
    return seen;
  };
  /** What the route's own modules need before they can render. */
  const needed = (route: string) =>
    [
      ...new Set([
        ...statically("index.html"),
        ...pagesForPath(route).flatMap((page) => [
          ...statically(PAGE_MODULES[page]),
        ]),
      ]),
    ]
      .map((key) => `/${chunks[key].file}`)
      .filter((path) => path !== `/${entry?.file ?? ""}`)
      .sort();

  const preloaded = (html: string) =>
    [
      ...html.matchAll(
        /<link rel="modulepreload" crossorigin href="([^"]+)"\s*\/?>/gu,
      ),
    ].map(([, href]) => href);

  const pages = [
    ...ROUTES.filter((route) => route !== WALLET_ROUTE).map((route) => [
      route,
      routeFile(route),
    ]),
    [NOT_FOUND.render, NOT_FOUND.file],
  ];

  test("the build manifest names the entry and every page module", () => {
    expect(entry?.file).toMatch(/^assets\/index-[\w-]+\.js$/u);
    for (const page of Object.keys(PAGE_MODULES) as PageKey[])
      expect({
        page,
        dynamic: chunks[PAGE_MODULES[page]]?.isDynamicEntry,
      }).toEqual({
        page,
        dynamic: true,
      });
  });

  test("each page module is the one its loader imports", () => {
    for (const [page, load] of Object.entries(loaders)) {
      const specifier = /import\(\s*["']([^"']+)["']\s*\)/u.exec(
        load.toString(),
      )?.[1];
      const module = new URL(specifier ?? "", "file:///src/pages/").pathname;
      expect({ page, module }).toEqual({
        page,
        module: `/${PAGE_MODULES[page as PageKey].replace(/\.tsx?$/u, "")}`,
      });
    }
  });

  test.each(pages)("%s, exactly, after the stylesheet", (route, path) => {
    const html = site.read(path);
    expect(preloaded(html).sort()).toEqual(needed(route));
    expect(preloaded(html).length).toBeGreaterThan(0);
    const stylesheet = html.indexOf('<link rel="stylesheet"');
    expect(stylesheet).toBeGreaterThan(0);
    expect(html.indexOf('<link rel="modulepreload"')).toBeGreaterThan(
      stylesheet,
    );
  });
});

describe("a cold room page asks for its scripts at once", () => {
  const PEER_ROOM_CODE = "src/lib/peerRoomCode.ts";
  const chunks = viteManifest();
  const entry = Object.keys(chunks).find((key) => chunks[key].isEntry);
  const pageModules = new Set(Object.values(PAGE_MODULES));

  const statically = (keys: string[]) => {
    const seen = new Set<string>();
    const visit = (key: string) => {
      if (seen.has(key)) return;
      seen.add(key);
      for (const imported of chunks[key].imports ?? []) visit(imported);
    };
    keys.forEach(visit);
    return seen;
  };

  /**
   * Every script a cold visit to the route can request before anyone clicks:
   * the entry and what it imports, the route's own chunks, and whatever those
   * chunks import lazily (a lazy component rendered on the page is a request
   * that starts only after its parent has run, one more round trip each). The
   * entry's own lazy imports are the other routes, not this one's, with one
   * exception: once idle, a room page fetches the code of a room kept by its
   * members, on every visit, so until Join the files a visit asks for do not
   * say whether a room link was opened.
   */
  const scripts = (route: string) => {
    const atOnce = statically([entry ?? "", ...routeModulesOf(route)]);
    // The idle fetch brings that code and what it imports; what the code
    // would load later waits for someone to open such a room.
    const later = new Set<string>(
      [...statically([PEER_ROOM_CODE])].filter((key) => !atOnce.has(key)),
    );
    let frontier = [...atOnce].filter((key) => key !== entry);
    while (frontier.length > 0) {
      const next: string[] = [];
      for (const key of frontier)
        for (const lazy of chunks[key].dynamicImports ?? [])
          // The manifest keeps a dynamic import the build then removed as
          // unreachable (the apps' branches in the web build); one the chunk
          // can still make names the target's file in its code.
          if (
            !pageModules.has(lazy) &&
            site
              .read(chunks[key].file)
              .includes(chunks[lazy].file.replace(/^assets\//u, ""))
          )
            for (const reached of statically([lazy]))
              if (!atOnce.has(reached) && !later.has(reached)) {
                later.add(reached);
                next.push(reached);
              }
      frontier = next;
    }
    return {
      atOnce: atOnce.size,
      later: [...later].map((key) => chunks[key].file),
    };
  };

  const routeModulesOf = (route: string) =>
    pagesForPath(route).map((page) => PAGE_MODULES[page]);

  // Measured when the room components became static imports: /rooms 20
  // scripts at once and /r 21, then two Capacitor plugins' web code (55 and
  // 59 scripts before, 30 and 32 of them lazy); since Capacitor left the web
  // build, 18 and 20 and nothing after. Two of headroom on the first count.
  // Since 5 December 2026 both pages also fetch the peer room's code when
  // idle: 10 more scripts on /rooms and 8 on /r, about 94 and 86 KB with
  // Brotli. That is the price of the website not learning, before Join,
  // whether a visit opened a room link, and it is most of what comes later.
  // With the words-and-PIN rooms retired (6 December 2026): 31 on /rooms and
  // 30 on /r, everything counted, and two of headroom on each.
  const SCRIPT_BUDGET = { "/r": 32 };

  test.each(Object.entries(SCRIPT_BUDGET))(
    "%s: at most %d",
    (route, budget) => {
      const { atOnce, later } = scripts(route);
      expect({ route, scripts: atOnce + later.length, later }).toEqual({
        route,
        scripts: expect.any(Number) as number,
        later,
      });
      expect(atOnce + later.length).toBeLessThanOrEqual(budget);
    },
  );
});

describe("each prerendered page carries the chunk map links fetch ahead from", () => {
  const chunks = viteManifest();
  const statically = (key: string, seen = new Set<string>()): Set<string> => {
    if (seen.has(key)) return seen;
    seen.add(key);
    for (const imported of chunks[key].imports ?? [])
      statically(imported, seen);
    return seen;
  };
  const entry = Object.keys(chunks).find((key) => chunks[key].isEntry) ?? "";
  const entryFiles = new Set(
    [...statically(entry)].map((key) => chunks[key].file),
  );
  const expected = Object.fromEntries(
    (Object.keys(PAGE_MODULES) as PageKey[]).map((page) => [
      page,
      [...statically(PAGE_MODULES[page])]
        .map((key) => chunks[key].file)
        .filter((file) => !entryFiles.has(file))
        .map((file) => `/${file}`)
        .sort(),
    ]),
  );
  const map = (html: string) => {
    const found = new RegExp(
      `<script type="application/json" id="${ROUTE_CHUNKS_ID}">([^<]*)</script>`,
      "u",
    ).exec(html);
    return found === null ? null : (JSON.parse(found[1]) as unknown);
  };

  test.each([
    ...ROUTES.filter((route) => route !== WALLET_ROUTE),
    NOT_FOUND.render,
  ])("%s: every page's chunks, from the build manifest", (route) => {
    const path = route === NOT_FOUND.render ? NOT_FOUND.file : routeFile(route);
    expect(map(site.read(path))).toEqual(expected);
  });
});

describe("the entry carries only what every page uses", () => {
  const modules = JSON.parse(
    readFileSync(file(".vite/chunk-modules.json"), "utf8"),
  ) as Record<string, string[]>;
  const chunks = viteManifest();
  const entry =
    Object.values(chunks).find((chunk) => chunk.isEntry)?.file ?? "";

  test("the Markdown parser runs only at build time", () => {
    const parsers = Object.values(modules)
      .flat()
      .filter((id) =>
        /node_modules\/(?:react-markdown|remark-|micromark|mdast-|unified)/u.test(
          id,
        ),
      );
    expect(parsers).toEqual([]);
  });

  test("no Headless UI or Capacitor module is in it", () => {
    expect(modules[entry].length).toBeGreaterThan(50);
    expect(
      modules[entry].filter((id) =>
        /node_modules\/(?:@headlessui|@floating-ui|@react-aria|react-aria|@capacitor|@capawesome)/u.test(
          id,
        ),
      ),
    ).toEqual([]);
  });

  // Measured when Headless UI, Capacitor and framer-motion left the entry:
  // 283.5 KB, 90.6 KB at gzip level 9 (372.5 KB and 120.8 KB before). About 5 %
  // of headroom; growing past it is a decision for review, not an accident.
  // 93.9 KB with the words-and-PIN rooms retired (6 December 2026).
  // 94.7 KB before the install offer and 95.6 KB with it (9 December 2026).
  // Chrome sends `beforeinstallprompt` once, soon after load, so the offer's
  // store is in the entry; the bar and its dialog load only for a visitor who
  // is offered one.
  // 97.0 KB with short invitations and guide names derived from the shared
  // metadata instead of a second route list (10 December).
  const ENTRY_GZIP_BUDGET = 98_000;

  test(`the entry is under ${String(ENTRY_GZIP_BUDGET)} bytes compressed`, () => {
    const compressed = gzipSync(readFileSync(file(entry)), { level: 9 });
    expect(compressed.length).toBeLessThan(ENTRY_GZIP_BUDGET);
  });
});

describe("a field note ships as HTML, with only its own diagrams", () => {
  const posts = (
    JSON.parse(
      readFileSync(
        new URL("../src/content/blog/index.json", import.meta.url),
        "utf8",
      ),
    ) as { posts: { slug: string; href: string; file: string }[] }
  ).posts;
  const diagramDirectory = new URL(
    "../src/content/blog/diagrams/",
    import.meta.url,
  );
  // A string each post's first diagram carries and no other file does: its
  // source hash, which renderDiagrams.mjs writes into the SVG.
  const diagramMarker = (post: { file: string }) => {
    const name = post.file.replace(/\.md$/u, "-1.svg");
    try {
      return /data-source-sha512="([0-9a-f]{128})"/u.exec(
        readFileSync(new URL(name, diagramDirectory), "utf8"),
      )?.[1];
    } catch {
      return undefined;
    }
  };
  const withDiagrams = posts.filter((post) => diagramMarker(post));

  /** Every script a post page loads before anyone clicks: its preloads. */
  const loads = (post: { href: string }) => {
    const html = site.read(routeFile(post.href));
    const entry = /<script type="module" crossorigin src="\/([^"]+)"/u.exec(
      html,
    )?.[1];
    return [
      entry ?? "",
      ...[
        ...html.matchAll(
          /<link rel="modulepreload" crossorigin href="\/([^"]+)"/gu,
        ),
      ].map(([, path]) => path),
    ];
  };

  test("the diagrams used to look for are there", () => {
    expect(withDiagrams.length).toBeGreaterThanOrEqual(6);
  });

  test.each(posts.map((post) => [post.slug, post] as const))(
    "%s: no other post's text or diagram",
    (_, post) => {
      const files = loads(post);
      expect(files.length).toBeGreaterThan(1);
      const code = files.map((path) => site.read(path)).join("\n");
      for (const other of withDiagrams.filter((entry) => entry !== post))
        expect({
          other: other.slug,
          found: code.includes(diagramMarker(other)!),
        }).toEqual({
          other: other.slug,
          found: false,
        });
      // No other post's text either: the first sentence-long line of each.
      for (const other of posts.filter((entry) => entry !== post)) {
        const line = readFileSync(
          new URL(`../src/content/blog/${other.file}`, import.meta.url),
          "utf8",
        )
          .split("\n")
          .find((text) => /^[A-Z][^#|`*>-].{60,}/u.test(text));
        if (line !== undefined)
          expect({
            other: other.slug,
            found: code.includes(line.slice(0, 50)),
          }).toEqual({
            other: other.slug,
            found: false,
          });
      }
    },
  );
});
