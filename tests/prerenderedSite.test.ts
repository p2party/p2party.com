import { afterAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { parse } from "parse5";

import { builtSite, routeFile, serverBundle } from "./support/site";
import releases from "../src/content/releases.json";
import directory from "../src/content/server-directory.json";
import { fillTwoBrowserExample } from "../src/lib/twoBrowserExample";
import {
  capabilities as capabilitiesAll,
  capabilitiesIn,
  STATE_LABELS,
  STATES,
} from "../src/lib/status";
import { NOT_CHECKED } from "../src/lib/serviceStatus";
import {
  DIAGRAM_DIRECTORY,
  diagrams,
  storedWidth,
} from "../scripts/diagrams.mjs";
import { faviconUrl } from "../scripts/siteLogo.mts";
import {
  ORIGIN,
  PRERENDERED_ROUTE,
  ROUTE_META,
  ROUTES,
  WALLET_ROUTE,
  renderFailure,
} from "../scripts/siteRoutes.mjs";

/**
 * Checks over the real build: the client bundle, the server bundle and the
 * prerenderer, run from the working tree into a scratch directory. Every page
 * the bucket would serve is read back and parsed.
 */
const site = builtSite();
afterAll(() => site.remove());

interface Element {
  nodeName: string;
  tagName?: string;
  attrs?: { name: string; value: string }[];
  childNodes?: Element[];
  value?: string;
  content?: Element;
}

const elements = (node: Element): Element[] => [
  ...(node.tagName ? [node] : []),
  ...(node.childNodes ?? []).flatMap(elements),
  ...(node.content ? elements(node.content) : []),
];
const attribute = (element: Element, name: string) =>
  element.attrs?.find((attr) => attr.name === name)?.value;
const text = (element: Element): string =>
  element.value ??
  (element.childNodes ?? []).map((child) => text(child)).join("");

const head = (html: string): Element[] => {
  const document = parse(html) as unknown as Element;
  const root = document.childNodes?.find((node) => node.tagName === "html");
  const headElement = root?.childNodes?.find((node) => node.tagName === "head");
  if (!headElement) throw new Error("The page has no head element");
  return elements(headElement).slice(1);
};

/** The head elements a page's identity lives in, by a stable key. */
const identity = (element: Element) => {
  if (element.tagName === "title") return "title";
  if (element.tagName === "link" && attribute(element, "rel") === "canonical")
    return "canonical";
  if (element.tagName !== "meta") return undefined;
  return attribute(element, "name") ?? attribute(element, "property");
};

const IDENTITY = [
  "title",
  "description",
  "canonical",
  "og:title",
  "og:description",
  "og:url",
  "og:image",
  "twitter:title",
  "twitter:description",
  "twitter:image",
] as const;

const tags = (html: string) => {
  const found = new Map<string, Element[]>();
  for (const element of head(html)) {
    const key = identity(element);
    if (key === undefined) continue;
    found.set(key, [...(found.get(key) ?? []), element]);
  }
  return found;
};

const value = (element: Element) =>
  element.tagName === "title"
    ? text(element)
    : (attribute(element, "content") ?? attribute(element, "href"));

const PAGES = ROUTES.filter((route) => route !== WALLET_ROUTE);

const digestOf = (content: string) =>
  createHash("sha512").update(content).digest("hex").slice(0, 20);

/**
 * Whether robots.txt keeps a crawler from a path, by RFC 9309: the longest
 * matching rule decides, and an Allow wins a tie.
 */
const blockedByRobots = (robots: string, path: string) => {
  let best = { length: -1, allow: true };
  for (const [, kind, pattern] of robots.matchAll(
    /^(allow|disallow):[ \t]*(\S+)$/gimu,
  )) {
    const matcher = new RegExp(
      "^" +
        pattern
          .replace(/[.+?^${}()|[\]\\]/gu, "\\$&")
          .replace(/\*/gu, ".*")
          .replace(/\\\$$/u, "$"),
      "u",
    );
    const allow = kind.toLowerCase() === "allow";
    if (
      matcher.test(path) &&
      (pattern.length > best.length ||
        (pattern.length === best.length && allow))
    )
      best = { length: pattern.length, allow };
  }
  return !best.allow;
};

describe("the favicons", () => {
  const links = (file: string, rel: string) =>
    elements(parse(site.read(file)) as unknown as Element)
      .filter(
        (element) =>
          element.tagName === "link" && attribute(element, "rel") === rel,
      )
      .map((element) => attribute(element, "href"));

  test("the site and hosted wallet use one content-addressed favicon; the offline wallet embeds it", () => {
    const favicon = site.read(faviconUrl.slice(1));
    // The name carries the file's own digest, whatever drew the file.
    expect(faviconUrl).toBe(`/wallet/assets/favicon-${digestOf(favicon)}.svg`);
    // The logo's cat on the orange tile of the native app icon.
    const logo = site.read("logo-cat.svg");
    expect(favicon).toContain(logo.slice(logo.indexOf(">") + 1));
    expect(favicon).toContain('fill="#e76f20"');
    // A browser takes the last icon it can use, so the SVG follows the ICO.
    expect(links("index.html", "icon")).toEqual(["/favicon.ico", faviconUrl]);
    expect(links("wallet/index.html", "icon")).toEqual([faviconUrl]);
    expect(links("wallet/restore-wallet.html", "icon")[0]).toMatch(
      /^data:image\/svg\+xml;base64,/u,
    );
    // The logo keeps its own copy, for the header and the share image.
    expect(site.read(`wallet/assets/cat-${digestOf(logo)}.svg`)).toBe(logo);
  });

  // Google Search shows ICO and PNG favicons, not SVG, from an address that
  // stays the same, so those two are linked by name from the home page.
  test("the home page links icons in the formats Google Search shows", () => {
    expect(links("index.html", "icon")).toContain("/favicon.ico");
    expect(links("index.html", "apple-touch-icon")).toEqual([
      "/apple-touch-icon.png",
    ]);
  });

  test("robots.txt keeps no crawler from the favicons, the app icon or the manifest", () => {
    const robots = site.read("robots.txt");
    for (const path of [
      "/",
      "/favicon.ico",
      faviconUrl,
      "/apple-touch-icon.png",
      "/manifest.webmanifest",
    ])
      expect({ path, blocked: blockedByRobots(robots, path) }).toEqual({
        path,
        blocked: false,
      });
    // The check does block what robots.txt names.
    expect(blockedByRobots(robots, "/r/abc")).toBe(true);
  });
});

describe("the install offer", () => {
  // The offer is made to some visitors, after the page has loaded. It is not
  // part of the page a search engine reads, which is the same for everyone.
  test.each(PAGES)("%s prerenders no banner", (route) => {
    const markup = parse(site.read(routeFile(route))) as unknown as Element;
    expect(
      elements(markup).some((element) =>
        (attribute(element, "class") ?? "")
          .split(/\s+/u)
          .includes("install-banner"),
      ),
    ).toBe(false);
  });
});

describe("each prerendered page describes itself once", () => {
  test.each(PAGES)("%s has exactly one of each identity tag", (route) => {
    const found = tags(site.read(routeFile(route)));
    for (const key of IDENTITY)
      expect({ route, key, count: found.get(key)?.length ?? 0 }).toEqual({
        route,
        key,
        count: 1,
      });
  });

  test.each(PAGES)("%s carries its own description", (route) => {
    const expected = ROUTE_META.get(route)?.description ?? "";
    const found = tags(site.read(routeFile(route)));
    for (const key of ["description", "og:description", "twitter:description"])
      expect({ route, key, text: value(found.get(key)![0]) }).toEqual({
        route,
        key,
        text: expected,
      });
  });

  test("no two pages share a description unless their sources do", () => {
    const owners = (describe: (route: string) => string) => {
      const byText = new Map<string, string[]>();
      for (const route of PAGES) {
        const description = describe(route);
        byText.set(description, [...(byText.get(description) ?? []), route]);
      }
      return [...byText.values()].filter((routes) => routes.length > 1);
    };
    const published = owners((route) =>
      value(tags(site.read(routeFile(route))).get("description")![0])!,
    );
    const sourced = owners((route) => ROUTE_META.get(route)?.description ?? "");
    expect(published).toEqual(sourced);
  });
});

/** The path the host answers 200 for, which is the route plus a slash. */
const served = (route: string) => (route === "/" ? "/" : `${route}/`);
const routeOf = (pathname: string) =>
  pathname.length > 1 ? pathname.replace(/\/+$/u, "") : pathname;
const ROUTE_SET = new Set<string>(ROUTES);

/** The URL a built HTML file is served at. */
const pageUrl = (file: string) =>
  new URL(
    `/${file.replace(/(?:^|\/)index\.html$/u, "/")}`.replace(/\/+/gu, "/"),
    ORIGIN,
  );

describe("each page's headings form an outline", () => {
  // One h1, and no level skipped on the way down: a screen reader's heading
  // list is the page's table of contents. The room view (/r) has no h1 before
  // a room is open; the room client is reworked separately.
  test.each(PAGES.filter((route) => route !== "/r"))(
    "%s has one h1 and headings in order",
    (route) => {
      const document = parse(site.read(routeFile(route))) as unknown as Element;
      const main = elements(document).find(
        (element) => element.tagName === "main",
      );
      const levels = elements(main ?? document).flatMap((element) =>
        /^h[1-6]$/u.test(element.tagName ?? "")
          ? [Number(element.tagName!.slice(1))]
          : [],
      );
      const skips = levels.flatMap((level, index) =>
        index > 0 && level > levels[index - 1] + 1
          ? [`h${levels[index - 1]} to h${level}`]
          : [],
      );
      expect({
        route,
        h1: levels.filter((level) => level === 1).length,
        skips,
      }).toEqual({ route, h1: 1, skips: [] });
    },
  );
});

describe("website navigation and external references", () => {
  test.each([...site.html.keys()])("links in %s", (file) => {
    const base = pageUrl(file);
    const document = parse(site.html.get(file)!) as unknown as Element;
    for (const anchor of elements(document)) {
      const href =
        anchor.tagName === "a" ? attribute(anchor, "href") : undefined;
      if (href === undefined) continue;
      const url = new URL(href, base);
      if (
        (url.protocol === "https:" || url.protocol === "http:") &&
        url.hostname !== "p2party.com" &&
        !url.hostname.endsWith(".p2party.com")
      ) {
        expect({ file, href, target: attribute(anchor, "target") }).toEqual({
          file,
          href,
          target: "_blank",
        });
        const rel = attribute(anchor, "rel")?.split(/\s+/u) ?? [];
        expect(rel).toContain("noopener");
        expect(rel).toContain("noreferrer");
      }
      if (url.origin !== ORIGIN || !ROUTE_SET.has(routeOf(url.pathname)))
        continue;
      expect({ file, href, path: url.pathname }).toEqual({
        file,
        href,
        path: served(routeOf(url.pathname)),
      });
    }
  });

  test.each(PAGES)("%s names its served URL as canonical", (route) => {
    const found = tags(site.read(routeFile(route)));
    expect(value(found.get("canonical")![0])).toBe(ORIGIN + served(route));
    expect(value(found.get("og:url")![0])).toBe(ORIGIN + served(route));
  });

  // Every address on this site that any built file names, page or not: the
  // JSON-LD a post describes itself with, the manifest, the robots file and
  // every script. The one exception is the invitation link, /r#…: the iOS and
  // Android app-link files match that path exactly, so the host's redirect to
  // /r/ is removed at the edge rather than by changing every invitation.
  test("every address any built file names is served without a redirect", () => {
    const textFiles = (directory: string): string[] =>
      readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const path = join(directory, entry.name);
        if (entry.isDirectory())
          return entry.name === ".vite" ? [] : textFiles(path);
        return /\.(?:html|xml|txt|json|webmanifest|m?js)$/u.test(entry.name)
          ? [path]
          : [];
      });
    const found: string[] = [];
    for (const path of textFiles(site.dist))
      for (const [address] of readFileSync(path, "utf8").matchAll(
        /https:\/\/p2party\.com\/[^\s"'`<>)\\]*/gu,
      )) {
        const url = new URL(address);
        if (url.pathname === "/r" && url.hash.startsWith("#")) continue;
        if (
          ROUTE_SET.has(routeOf(url.pathname)) &&
          url.pathname !== served(routeOf(url.pathname))
        )
          found.push(`${relative(site.dist, path)}: ${address}`);
      }
    expect(found).toEqual([]);
  });

  test("a post's structured data names its served URL", () => {
    for (const route of PAGES.filter((page) => page.startsWith("/blog/"))) {
      const data = [
        ...site
          .read(routeFile(route))
          .matchAll(/<script type="application\/ld\+json">([^<]*)<\/script>/gu),
      ].map(([, json]) => JSON.parse(json) as Record<string, unknown>);
      const post = data.find((entry) => entry["@type"] === "BlogPosting");
      expect({ route, url: post?.url, page: post?.mainEntityOfPage }).toEqual({
        route,
        url: ORIGIN + served(route),
        page: ORIGIN + served(route),
      });
    }
  });

  test("every sitemap entry is a served URL", () => {
    const locations = [
      ...site.read("sitemap.xml").matchAll(/<loc>([^<]*)<\/loc>/gu),
    ].map(([, location]) => location);
    expect(locations.length).toBeGreaterThan(20);
    for (const location of locations) {
      const url = new URL(location);
      expect(url.origin).toBe(ORIGIN);
      expect(ROUTES.map(served)).toContain(url.pathname);
    }
  });
});

describe("rendered Markdown carries only real attributes", () => {
  // react-markdown hands each custom component its syntax-tree node. Spread
  // onto an element, it became node="[object Object]" on every link.
  test.each(PAGES)("%s has no element with a node attribute", (route) => {
    const document = parse(site.read(routeFile(route))) as unknown as Element;
    const stray = elements(document)
      .filter((element) => attribute(element, "node") !== undefined)
      .map((element) => element.tagName);
    expect({ route, stray }).toEqual({ route, stray: [] });
  });
});

describe("diagrams are prerendered as SVG", () => {
  const byPost = Map.groupBy(diagrams(), (diagram) => diagram.post.href);
  test.each([...byPost.keys()])(
    "%s shows each diagram as an image",
    (route) => {
      const document = parse(site.read(routeFile(route))) as unknown as Element;
      const all = elements(document);
      const figures = all.filter(
        (element) =>
          element.tagName === "figure" &&
          attribute(element, "class")?.split(" ").includes("blog-diagram"),
      );
      expect(
        figures.map((figure) => {
          const inside = elements(figure);
          const svg = inside.find((element) => element.tagName === "svg");
          const summary = inside.find(
            (element) => element.tagName === "summary",
          );
          const hint = inside.find(
            (element) => attribute(element, "class") === "blog-diagram-hint",
          );
          return {
            hash: svg && attribute(svg, "data-source-sha512"),
            role: svg && attribute(svg, "role"),
            // The stylesheet shows the scroll hint only while the figure is
            // narrower than this width.
            width: /--diagram-width:\s*([0-9]+)px/u.exec(
              attribute(figure, "style") ?? "",
            )?.[1],
            hint: hint && [text(hint).trim(), attribute(hint, "aria-hidden")],
            caption: text(
              inside.find((element) => element.tagName === "figcaption") ?? {
                nodeName: "#text",
                value: "",
              },
            ),
            disclosure: summary && text(summary),
          };
        }),
      ).toEqual(
        byPost.get(route)!.map((diagram) => ({
          hash: diagram.hash,
          role: "img",
          width: String(
            storedWidth(
              readFileSync(new URL(diagram.file, DIAGRAM_DIRECTORY), "utf8"),
            ),
          ),
          hint: ["Scroll sideways for more →", "true"],
          caption: diagram.title!,
          disclosure: "Diagram source",
        })),
      );
      // No Mermaid source is left as a code block outside the disclosure.
      expect(
        all.some((element) =>
          /\b(?:language-mermaid|blog-mermaid)\b/u.test(
            attribute(element, "class") ?? "",
          ),
        ),
      ).toBe(false);
    },
  );
});

describe("an address with no page says so", () => {
  const visible = (html: string) =>
    html
      .replace(/<[^>]+>/gu, " ")
      .replace(/\s+/gu, " ")
      .trim();
  const hrefs = (html: string) =>
    elements(parse(html) as unknown as Element)
      .filter((element) => element.tagName === "a")
      .map((element) => attribute(element, "href"));

  test("an unknown path renders the not-found view in the site frame", async () => {
    const { render } = await serverBundle(site);
    const html = await render("/this-does-not-exist-xyz");
    expect(visible(html)).toContain("Page not found");
    expect(visible(html)).not.toContain("Privacy That Fights Back");
    expect(html).toContain('class="site-frame"');
    expect(hrefs(html)).toEqual(
      expect.arrayContaining(["/", "/r/", "/blog/", "/protocol/"]),
    );
    // Every link to the blog calls it "Blog", as the navbar does; its own
    // heading names the series, Field notes.
    const document = parse(html) as unknown as Element;
    const blogLinks = elements(document)
      .filter(
        (element) =>
          element.tagName === "a" && attribute(element, "href") === "/blog/",
      )
      .map((element) => text(element).replace("→", "").trim());
    expect(blogLinks.length).toBeGreaterThan(1);
    expect(new Set(blogLinks)).toEqual(new Set(["Blog"]));
  });

  test("the removed rooms route has no page or alternate room behavior", async () => {
    expect(ROUTES).not.toContain("/rooms");
    const { render } = await serverBundle(site);
    expect(await render("/rooms/")).toContain("Page not found");
  });

  test("an unknown field note renders the field-note view", async () => {
    const { render } = await serverBundle(site);
    const html = await render("/blog/nonexistent-post");
    expect(visible(html)).toContain("Field note not found");
    expect(visible(html)).not.toContain("Privacy That Fights Back");
  });

  test("404.html is the not-found page, unindexed and with no canonical URL", () => {
    const html = site.read("404.html");
    const found = tags(html);
    expect(visible(html)).toContain("Page not found");
    expect(found.get("robots")?.map(value)).toEqual(["noindex"]);
    expect(found.has("canonical")).toBe(false);
    expect(found.has("og:url")).toBe(false);
    expect(found.get("title")?.map(value)).toEqual([
      "Page not found · p2party",
    ]);
  });

  test.each(PAGES)("%s records the route it was rendered for", (route) => {
    expect(
      tags(site.read(routeFile(route)))
        .get("p2party-route")
        ?.map(value),
    ).toEqual([route]);
  });

  // public/route-guard.js reads the marker when it runs, so the marker has to
  // be parsed first or the guard sees no route at all.
  test.each([...PAGES.map(routeFile), "404.html"])(
    "%s names its route before the route guard runs",
    (file) => {
      const order = head(site.read(file)).flatMap((element) =>
        element.tagName === "meta" &&
        attribute(element, "name") === PRERENDERED_ROUTE
          ? ["marker"]
          : element.tagName === "script" &&
              attribute(element, "src") === "/route-guard.js"
            ? ["guard"]
            : [],
      );
      expect({ file, order }).toEqual({ file, order: ["marker", "guard"] });
    },
  );

  test("the prerenderer refuses a route that renders the not-found view", async () => {
    const { render } = await serverBundle(site);
    for (const unknown of ["/this-does-not-exist-xyz", "/blog/nonexistent"]) {
      const html = await render(unknown);
      expect({ unknown, refused: renderFailure(unknown, html) }).toEqual({
        unknown,
        refused: expect.stringContaining("not-found view"),
      });
    }
    // A published page passes. Every other route passed when this build ran:
    // the prerenderer exits non-zero on the first refusal.
    expect(renderFailure("/protocol", await render("/protocol"))).toBeNull();
    // And the not-found page has to be that view.
    expect(
      renderFailure("/404", await render("/protocol"), { notFound: true }),
    ).toContain("should render the not-found view");
  });
});

describe("link previews have an image they can show", () => {
  // Link-preview services do not render SVG.
  const png = readFileSync(join(site.dist, "share-preview.png"));

  test("the preview is a 1200x630 PNG", () => {
    expect(png.subarray(1, 4).toString("latin1")).toBe("PNG");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  });

  test.each([...PAGES.map(routeFile), "404.html"])(
    "%s names the PNG with its size and a text alternative",
    (file) => {
      const found = tags(site.read(file));
      const one = (key: string) => found.get(key)?.map(value);
      expect(one("og:image")).toEqual([`${ORIGIN}/share-preview.png`]);
      expect(one("twitter:image")).toEqual([`${ORIGIN}/share-preview.png`]);
      expect(one("og:image:width")).toEqual(["1200"]);
      expect(one("og:image:height")).toEqual(["630"]);
      expect(one("og:image:alt")?.[0]?.length ?? 0).toBeGreaterThan(20);
      expect(one("twitter:image:alt")).toEqual(one("og:image:alt"));
      expect(one("twitter:card")).toEqual(["summary_large_image"]);
    },
  );
});

describe("pages call themselves one thing", () => {
  test("a blind-chat form can only be submitted after its browser checks are ready", () => {
    const all = elements(
      parse(site.read(routeFile("/blind-chat"))) as unknown as Element,
    );
    const form = all.find(
      (el) =>
        el.tagName === "form" &&
        attribute(el, "class")?.includes("blind-store-form"),
    );
    expect(form).toBeDefined();
    const controls = elements(form!).filter(
      (el) => el.tagName === "input" || el.tagName === "button",
    );
    expect(controls.length).toBe(3);
    for (const control of controls)
      expect(attribute(control, "disabled")).toBeDefined();
  });

  test("the crypto lab has one name in its title, heading and footer link", () => {
    const html = site.read(routeFile("/session-lab"));
    const document = parse(html) as unknown as Element;
    const all = elements(document);
    const heading = text(all.find((element) => element.tagName === "h1")!);
    const footerLink = all.find(
      (element) =>
        element.tagName === "a" &&
        attribute(element, "href") === "/session-lab/",
    );
    expect(heading).toBe("Crypto lab");
    expect(value(tags(html).get("title")![0])).toBe(`${heading} · p2party`);
    expect(text(footerLink!)).toBe(heading);
  });
});

describe("search and reading paths", () => {
  test("the homepage connects the site name to its official publisher", () => {
    const data = head(site.read("index.html")).find(
      (element) =>
        element.tagName === "script" &&
        attribute(element, "type") === "application/ld+json",
    );
    const graph = JSON.parse(text(data!))["@graph"] as Array<{
      "@type": string;
      "@id": string;
      url: string;
      sameAs?: string[];
      publisher?: { "@id": string };
    }>;
    const website = graph.find((entry) => entry["@type"] === "WebSite")!;
    const organization = graph.find(
      (entry) => entry["@id"] === website.publisher?.["@id"],
    );
    expect(website.url).toBe(ORIGIN + "/");
    expect(organization?.sameAs).toContain("https://github.com/p2party");
  });

  test("the blog recommends working links to both cryptography and representation articles", () => {
    const document = parse(site.read(routeFile("/blog"))) as unknown as Element;
    const aside = elements(document).find(
      (element) => element.tagName === "aside",
    )!;
    const links = elements(aside)
      .filter((element) => element.tagName === "a")
      .map((a) => attribute(a, "href"));
    for (const article of [
      "/blog/the-64-kib-lie/",
      "/blog/how-to-delegate-one-vote/",
    ]) {
      expect(links).toContain(article);
      expect(site.read(routeFile(routeOf(article)))).toContain(
        'property="og:type" content="article"',
      );
    }
  });
});

describe("guides date themselves from their own metadata", () => {
  const guides = JSON.parse(
    readFileSync(
      join(import.meta.dir, "..", "src", "content", "guides.json"),
      "utf8",
    ),
  ) as Record<string, { updated?: string }>;
  const MONTHS = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];

  test.each(["protocol", "roadmap", "whitepaper"])(
    "/%s shows the date in guides.json",
    (page) => {
      const updated = guides[page].updated;
      expect(updated).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
      const [year, month, day] = updated!.split("-").map(Number);
      const document = parse(
        site.read(routeFile(`/${page}`)),
      ) as unknown as Element;
      const meta = elements(document).find(
        (element) =>
          element.tagName === "p" &&
          attribute(element, "class") === "site-meta" &&
          text(element).startsWith("Updated"),
      )!;
      const time = elements(meta).find(
        (element) => element.tagName === "time",
      )!;
      expect(attribute(time, "datetime")).toBe(updated);
      expect(text(time)).toBe(`${day} ${MONTHS[month - 1]} ${year}`);
    },
  );
});

describe("the footer states the licences", () => {
  const read = (...path: string[]) =>
    readFileSync(join(import.meta.dir, "..", ...path), "utf8");
  // Each identifier is confirmed from a file before the footer may state it.
  const website = (JSON.parse(read("package.json")) as { license: string })
    .license;
  const sdk = (
    JSON.parse(read("node_modules", "@p2party", "rooms", "package.json")) as {
      license: string;
    }
  ).license;

  test("the licence files say what the footer says", () => {
    expect(read("LICENSE.md")).toContain("GNU AFFERO GENERAL PUBLIC LICENSE");
    expect(read("LICENSE.md")).toContain("Version 3, 19 November 2007");
    expect(website).toBe("AGPL-3.0-only");
    expect(read("node_modules", "@p2party", "rooms", "LICENSE.md")).toContain(
      "Apache License",
    );
    expect(sdk).toBe("Apache-2.0");
  });

  test.each(PAGES.filter((route) => route !== "/r"))(
    "%s links each licence to its repository's licence file",
    (route) => {
      const document = parse(site.read(routeFile(route))) as unknown as Element;
      const footer = elements(document).find(
        (element) => element.tagName === "footer",
      )!;
      const links = elements(footer)
        .filter((element) => element.tagName === "a")
        .map((element) => [text(element), attribute(element, "href")]);
      expect(links).toEqual(
        expect.arrayContaining([
          [
            website,
            "https://github.com/p2party/p2party.com/blob/master/LICENSE.md",
          ],
          [sdk, "https://github.com/p2party/p2party-js/blob/master/LICENSE.md"],
          [
            "Apache-2.0",
            "https://github.com/p2party/p2party-server/blob/master/LICENSE.md",
          ],
        ]),
      );
    },
  );
});

describe("the landing page claims what was tested", () => {
  test("the file card gives the ceiling and the largest verified transfers", () => {
    const evidence = readFileSync(
      join(
        import.meta.dir,
        "..",
        "src",
        "content",
        "blog",
        "09-rooms-after-signaling-v5.md",
      ),
      "utf8",
    );
    const document = parse(site.read("index.html")) as unknown as Element;
    const card = elements(document).find(
      (element) =>
        element.tagName === "div" &&
        (element.childNodes ?? []).some(
          (child) => child.tagName === "h3" && /file/iu.test(text(child)),
        ),
    )!;
    const heading = text(
      (card.childNodes ?? []).find((child) => child.tagName === "h3")!,
    );
    // Sizes are written with no-break spaces so a number keeps its unit.
    const body = text(card).replaceAll("\u00a0", " ");
    // The SDK's ceiling is configuration, not a measurement.
    expect(heading).not.toContain("64 GiB");
    for (const [figure, where] of [
      ["64 MiB", "local signaling server"],
      ["32 KiB", "public site"],
    ]) {
      expect(body).toContain(figure);
      expect(evidence).toContain(figure);
      expect(evidence).toContain(where);
    }
    // In a visitor's words: where it was tested, not on which server role.
    expect(body).toContain("The file limit is 64 GiB;");
    // Resuming needs a prepared file, as the field note says.
    expect(evidence).toContain(
      "If a file send finished preparation before the sender reloaded, it can resume",
    );
    expect(body).toContain(
      "the sender retains the file, the recipient retains its progress and they can reconnect.",
    );
    expect(body).toContain(
      "Tested so far: 64 MiB on our own test setup, 32 KiB on the public service.",
    );
    expect(body).not.toMatch(/Merkle|SDK|signaling server/u);
  });
});

describe("the landing page says what p2party is before anything else", () => {
  const document = parse(site.read("index.html")) as unknown as Element;
  const main = elements(document).find(
    (element) => element.tagName === "main",
  )!;
  const inMain = elements(main);

  test("the hero opens rooms and links each protocol claim to its evidence", () => {
    const hero = inMain.find(
      (element) => attribute(element, "aria-labelledby") === "home-title",
    )!;
    const content = elements(hero);
    expect(text(content.find((element) => element.tagName === "h1")!)).toBe(
      "Privacy that fights back.",
    );
    const intro = content.find((element) => element.tagName === "p")!;
    expect(text(intro)).toBe(
      "Chat and send files straight from one browser to another. No account, nothing to install, and encryption built to make watching expensive.",
    );
    const cards = content.find(
      (element) => attribute(element, "class") === "home-protocols",
    )!;
    expect(
      elements(cards)
        .filter((element) => element.tagName === "strong")
        .map(text),
    ).toEqual([
      "How browsers find each other",
      "How a wallet verifies a payment",
    ]);
    expect(elements(cards).some((element) => element.tagName === "span")).toBe(
      false,
    );
    expect(
      content.some(
        (item) =>
          item.tagName === "figure" &&
          /interrupted file transfer/.test(attribute(item, "aria-label") ?? ""),
      ),
    ).toBe(true);
    const links = content.filter((element) => element.tagName === "a");
    const actions = links.slice(1, 3);
    expect(
      actions.map((link) => [text(link).trim(), attribute(link, "href")]),
    ).toEqual([
      ["Open rooms", "/r/"],
      ["Your identity", "/r/#chat-identity"],
    ]);
    expect(content.indexOf(intro)).toBeLessThan(content.indexOf(actions[0]));
    expect(links.slice(3).map((link) => attribute(link, "href"))).toEqual([
      "/protocol/#private-groups",
      "/protocol/#the-public-testnet",
    ]);
    for (const link of [links[0], ...links.slice(3)]) {
      const [path, fragment] = attribute(link, "href")!.split("#");
      const targetDoc = parse(
        site.read(path.slice(1) + "index.html"),
      ) as unknown as Element;
      if (!fragment) {
        expect(
          elements(targetDoc).some(
            (item) =>
              item.tagName === "h1" &&
              text(item) ===
                (path === "/blind-chat/" ? "Blind chat" : "Testnet"),
          ),
        ).toBe(true);
        continue;
      }
      expect(
        elements(targetDoc).some((item) => attribute(item, "id") === fragment),
      ).toBe(true);
    }
  });

  test("the research and audit status precede the room features, voting and the testnet", () => {
    const groups = inMain.filter(
      (element) =>
        element.tagName === "section" &&
        ["home-goals", "home-economy", "home-voting"].includes(
          attribute(element, "aria-labelledby") ?? "",
        ),
    );
    expect(
      groups.map(
        (group) =>
          elements(group).filter((child) => child.tagName === "li").length,
      ),
    ).toEqual([4, 3, 3]);
    expect(groups.map((group) => attribute(group, "aria-labelledby"))).toEqual([
      "home-goals",
      "home-voting",
      "home-economy",
    ]);
    expect(text(groups[0])).toContain(
      "Nothing here has been independently audited yet.",
    );
    expect(text(groups[0])).toContain(
      "Live texts and files use fixed-size encrypted cells",
    );
    expect(text(groups[0])).toContain(
      "Each reachable server deletes its encrypted copy immediately after verified pickup",
    );
    expect(text(groups[0])).toContain("Offline texts are unpadded");
    expect(text(groups[0])).toContain("link a deletion request’s IP address");
    expect(
      elements(groups[0]).find((item) => item.tagName === "a")?.attrs,
    ).toContainEqual({ name: "href", value: "/security/" });
    expect(text(groups[1])).toContain("Community ballots are a proposed use");
    expect(text(groups[2])).toContain("Its test units have no value.");
    expect(text(groups[2])).toContain("the guest needs no wallet.");
    expect(text(groups[2])).toContain("In local trials");
  });

  test("three steps: start a room, send the link, talk", () => {
    const steps = inMain.find(
      (element) =>
        element.tagName === "ol" &&
        attribute(element, "aria-label") === "How to use p2party",
    );
    expect(
      (steps?.childNodes ?? [])
        .filter((child) => child.tagName === "li")
        .map((li) => text(elements(li).find((e) => e.tagName === "h3")!)),
    ).toEqual(["Create a room", "Invite someone", "Talk and send files"]);
  });

  test("it names the engine the automated browser tests run in", () => {
    expect(text(main).replace(/\s+/gu, " ")).toContain(
      "Rooms are tested automatically in Chromium.",
    );
  });

  test("the practical guide links directly to the live roadmap and file evidence", () => {
    const guide = inMain.find(
      (element) => attribute(element, "aria-labelledby") === "meet-in-a-room",
    );
    const links = elements(guide!)
      .filter((element) => element.tagName === "a")
      .map((element) => attribute(element, "href"));
    expect(links).toContain("/roadmap/");
    expect(links).toContain("/blog/rooms-after-signaling-v5/");
  });

  test("the versions it states are the current release's", () => {
    expect(text(main).replace(/\s+/gu, " ")).toContain(
      `This site runs @p2party/rooms ${releases.sdk.version} with a local patch for offline text delivery and signaling server ${releases.signaling.server}.`,
    );
  });
});

describe("guides read versions and states from one place", () => {
  const visibleText = (route: string) =>
    text(
      elements(parse(site.read(routeFile(route))) as unknown as Element).find(
        (element) => element.tagName === "main",
      )!,
    ).replace(/\s+/gu, " ");

  test.each(PAGES)("%s has no unfilled {{value}}", (route) => {
    expect({ route, braces: visibleText(route).includes("{{") }).toEqual({
      route,
      braces: false,
    });
  });

  test.each([
    ["when-everyone-else-is-offline", "Stored for pickup", "Resume room"],
    ["a-smaller-room-qr", "816", "400"],
  ])(
    "readers can find the field note %s from the room guides",
    (slug, a, b) => {
      const url = `/blog/${slug}/`;
      for (const route of ["/blog", "/protocol", "/roadmap", "/changelog"]) {
        expect(site.read(routeFile(route))).toContain(`href="${url}"`);
      }
      expect(site.read("sitemap.xml")).toContain(`${url}</loc>`);
      const article = visibleText(url);
      expect(article).toContain(a);
      expect(article).toContain(b);
    },
  );

  test.each(["/protocol", "/blog/when-everyone-else-is-offline/", "/security"])(
    "%s describes the privacy cost of clearing offline copies",
    (route) => {
      const guide = visibleText(route);
      expect(guide).toContain(
        "link the requesting IP address to the deleted copy",
      );
      expect(guide).toContain("without the message body");
      expect(guide).not.toContain("No targeted pickup");
      expect(guide).not.toContain("no receipt to the store");
    },
  );

  test("the developers guide lists every room capability under its state", () => {
    const document = parse(
      site.read(routeFile("/developers")),
    ) as unknown as Element;
    const listed = STATES.map((state) => {
      const section = elements(document).find(
        (element) =>
          element.tagName === "section" &&
          attribute(element, "aria-label") === STATE_LABELS[state],
      );
      return elements(section ?? { nodeName: "#none" })
        .filter((element) => element.tagName === "strong")
        .map((element) => text(element).replace(/\.$/u, ""));
    });
    expect(listed).toEqual(
      STATES.map((state) =>
        capabilitiesIn(state, ["rooms"]).map(({ title }) => title),
      ),
    );
  });

  test("the roadmap reads shipped, now, next and later", () => {
    const all = elements(
      parse(site.read(routeFile("/roadmap"))) as unknown as Element,
    );
    const article = all.find((element) => element.tagName === "article")!;
    const inArticle = elements(article);
    expect(
      inArticle
        .filter((element) => element.tagName === "h2")
        .map((element) => [attribute(element, "id"), text(element)]),
    ).toEqual([
      ["shipped-in-december", "Shipped in December"],
      ["now-one-room", "Now: one room"],
      ["next-milestones", "Next milestones"],
      ["later", "Later"],
    ]);
    // Every December release links to the field note that reports it.
    const notes = new Set(
      inArticle
        .filter((element) => element.tagName === "a")
        .map((element) => attribute(element, "href")),
    );
    for (const slug of [
      "fresh-post-quantum-key-every-message",
      "the-forwarder-was-reading",
      "faster-hqc-in-constant-time",
      "one-room-fewer-words",
      "how-many-people-one-server-holds",
      "a-phone-on-5g",
      "added-is-not-seated",
      "what-the-files-tell-the-website",
      "post-quantum-tls-on-our-servers",
    ])
      expect(notes).toContain(`/blog/${slug}/`);
    // What is not built says so.
    expect(visibleText("/roadmap")).toContain("Planned, not shipped.");
    expect(visibleText("/roadmap")).toContain(
      "Planned, in this order, after the one-room work:",
    );
  });

  test("the roadmap says it is direction, not a schedule", () => {
    expect(visibleText("/roadmap")).toContain(
      "Direction, not a schedule: nothing here is promised by a date.",
    );
  });

  test.each(["/roadmap", "/protocol"])(
    "%s states the current release",
    (route) => {
      const body = visibleText(route).toLowerCase();
      expect(body).toContain(`@p2party/rooms ${releases.sdk.version}`);
      expect(body).toContain(`signaling server ${releases.signaling.server}`);
      expect(body).toContain(
        `signaling v${String(releases.signaling.protocol)}`,
      );
      expect(body).toContain(
        `peer protocol v${String(releases.sdk.messageProtocol)}`,
      );
    },
  );
});

/** Every route reachable from the landing page within `clicks` links. */
const reachable = (clicks: number) => {
  const seen = new Set<string>(["/"]);
  let frontier = ["/"];
  for (let step = 0; step < clicks; step += 1) {
    const next: string[] = [];
    for (const route of frontier) {
      if (!site.html.has(routeFile(route))) continue;
      const document = parse(site.read(routeFile(route))) as unknown as Element;
      for (const anchor of elements(document)) {
        const href = anchor.tagName === "a" ? attribute(anchor, "href") : null;
        if (!href) continue;
        const url = new URL(href, ORIGIN + served(route));
        if (url.origin !== ORIGIN) continue;
        const target = routeOf(url.pathname);
        if (ROUTE_SET.has(target) && !seen.has(target)) {
          seen.add(target);
          next.push(target);
        }
      }
    }
    frontier = next;
  }
  return seen;
};

const NEW_PAGES = [
  "/developers",
  "/security",
  "/self-hosting",
  "/about",
  "/changelog",
  "/token",
];

describe("each new page is a guide a visitor can find", () => {
  test.each(NEW_PAGES)(
    "%s is at most two clicks from the landing page",
    (route) => {
      expect(reachable(2).has(route)).toBe(true);
    },
  );

  test.each(NEW_PAGES)(
    "%s is in the sitemap at its slashed address",
    (route) => {
      expect(site.read("sitemap.xml")).toContain(
        `<loc>${ORIGIN}${route}/</loc>`,
      );
    },
  );
});

describe("/developers/ shows what works today", () => {
  const html = site.read(routeFile("/developers"));
  const document = parse(html) as unknown as Element;
  const all = elements(document);
  const codeBlocks = all
    .filter((element) => element.tagName === "code")
    .map((element) => text(element));
  const source = readFileSync(
    join(
      import.meta.dir,
      "..",
      "src",
      "content",
      "developers",
      "two-browsers.html",
    ),
    "utf8",
  );
  const example = fillTwoBrowserExample(source, directory.instances);

  test("the npm install pins the room release", () => {
    expect(codeBlocks).toContain(
      `npm install --save-exact @p2party/rooms@${releases.sdk.version}\n`,
    );
  });

  test("the example on the page is the file, and it uses the one room", () => {
    expect(codeBlocks).toContain(example.trimEnd());
    expect(example).toContain('from "@p2party/rooms"');
    expect(example).toContain("createDynamicGroup(");
    expect(example).toContain("enterThroughDoor(");
    // The CDN bundle carries no p2party/room, and protocol 8 retired the
    // named rooms it does carry.
    expect(example).not.toMatch(/NamedRoom|cdn\.p2party\.com/u);
    // Our signaling server comes from the bundled directory, not a pin.
    expect(source).not.toMatch(/ed25519\./u);
    const ours = directory.instances.find((instance) => instance.roles.signal)!;
    expect(example).toContain(ours.operator.key);
    expect(example).toContain(ours.roles.signal!.url);
    expect(codeBlocks).toContain(
      `npm install --save-exact @p2party/rooms@${releases.sdk.version} @p2party/crypto@0.1.4 @p2party/ledger-client@0.7.2-testnet.2 vite\n`,
    );
  });

  test("the registry warning names no version it has not read", () => {
    const body = text(all.find((element) => element.tagName === "main")!);
    expect(body).toContain("This site uses the npm package @p2party/rooms");
    expect(body).not.toContain("registry's latest p2party is");
    expect(
      all.some(
        (element) =>
          element.tagName === "p" && attribute(element, "role") === "status",
      ),
    ).toBe(true);
  });

  test("the version table is releases.json's", () => {
    const rows = all
      .filter((element) => element.tagName === "tbody")[0]
      .childNodes!.filter((row) => row.tagName === "tr")
      .map((row) =>
        row.childNodes!.filter((cell) => cell.tagName === "td").map(text),
      );
    expect(rows).toEqual(
      releases.compatibility.map((row) => [
        row.package +
          " " +
          (row.sdk[0] === row.sdk[1]
            ? row.sdk[0]
            : `${row.sdk[0]} to ${row.sdk[1]}`),
        `v${String(row.messageProtocol)}`,
        `v${String(row.signalingProtocol)}`,
        (row.server[0] === row.server[1]
          ? row.server[0]
          : `${row.server[0]} to ${row.server[1]}`) +
          // The current row says when its server is not on our hosts yet.
          (row === releases.compatibility[0] && !releases.signaling.deployed
            ? " (ready, not deployed)"
            : ""),
      ]),
    );
  });

  test("raw sizes are exact and compressed sizes are rounded", () => {
    const sizes = JSON.parse(
      readFileSync(
        join(import.meta.dir, "..", "src", "content", "sdk-sizes.json"),
        "utf8",
      ),
    ) as { files: { bytes: number; gzip: number }[] };
    const rows = all
      .filter((element) => element.tagName === "tbody")[1]
      .childNodes!.filter((row) => row.tagName === "tr")
      .map((row) =>
        row.childNodes!.filter((cell) => cell.tagName === "td").map(text),
      );
    sizes.files.forEach((file, index) => {
      expect(rows[index][1]).toContain(
        `(${file.bytes.toLocaleString("en")} bytes)`,
      );
      const match = /^about ([\d.]+) KiB$/u.exec(rows[index][2]);
      expect(match).not.toBeNull();
      const shown = Number(match![1]);
      expect(shown).toBeGreaterThan(0);
      expect(Math.abs(shown - file.gzip / 1024)).toBeLessThanOrEqual(
        file.gzip < 10_240 ? 0.05 : 5,
      );
    });
  });

  test("it links the getting-started guide, tagged package references and the licence", () => {
    const hrefs = all
      .filter((element) => element.tagName === "a")
      .map((element) => attribute(element, "href"));
    for (const href of [
      "https://github.com/p2party/p2party-js/blob/master/docs/getting-started.md",
      "https://github.com/p2party/p2party-js/blob/crypto-v0.1.4/packages/crypto/README.md",
      "https://github.com/p2party/p2party-js/blob/session-v0.1.0/packages/session/API.md",
      `https://github.com/p2party/p2party-js/blob/rooms-v${releases.sdk.version}/packages/rooms/API.md`,
      "https://github.com/p2party/p2party-js/blob/master/LICENSE.md",
      releases.sdk.release,
    ])
      expect(hrefs).toContain(href);
  });
});

describe("/security/ says how to report and what is protected", () => {
  const document = parse(
    site.read(routeFile("/security")),
  ) as unknown as Element;
  const all = elements(document);
  const main = all.find((element) => element.tagName === "main")!;
  const body = text(main).replace(/\s+/gu, " ");

  test("the security page uses the SDK package's security contact", () => {
    const sdkPolicy = readFileSync(
      join(
        import.meta.dir,
        "..",
        "node_modules",
        "@p2party",
        "rooms",
        "package.json",
      ),
      "utf8",
    );
    // The SDK names its security contact as the package's author address.
    expect(sdkPolicy).toContain('"email": "security@p2party.com"');
    expect(
      all.some(
        (element) =>
          element.tagName === "a" &&
          attribute(element, "href") === "mailto:security@p2party.com",
      ),
    ).toBe(true);
    expect(body).toContain("Please do not open a public issue");
  });

  test("it states the audit status in those words", () => {
    expect(body).toContain("No independent audit has been completed.");
  });

  test("one threat-model table with the agreed rows", () => {
    const tables = all.filter((element) => element.tagName === "table");
    expect(tables.length).toBe(1);
    const rows = elements(tables[0])
      .filter((element) => element.tagName === "tr")
      .slice(1)
      .map((row) => {
        const cells = (row.childNodes ?? []).filter(
          (cell) => cell.tagName === "td",
        );
        return {
          what: text(cells[0]),
          protection: text(cells[1]),
          links: elements(row)
            .filter((element) => element.tagName === "a")
            .map((element) => attribute(element, "href")),
        };
      });
    expect(rows.map(({ what }) => what)).toEqual([
      "Message and file content",
      "Who is in a room with whom",
      "IP addresses",
      "Timing and sizes",
      "A compromised device or browser",
      "A quantum computer later: message content",
      "A quantum computer later: who you are talking to",
      "A quantum computer later: connections to our servers",
      "The signaling operator",
      "The STUN operator",
      "A room member",
    ]);
    for (const row of rows) {
      expect(["Protected", "Partly", "Not protected"]).toContain(
        row.protection,
      );
      expect({
        what: row.what,
        linked: row.links.some((href) =>
          /^\/(protocol|privacy-policy)\/#/u.test(href ?? ""),
        ),
      }).toEqual({ what: row.what, linked: true });
    }
  });

  /** The protection and the "Why" text of one threat-model row. */
  const securityRow = (what: string) => {
    const found = elements(all.find((element) => element.tagName === "table")!)
      .filter((element) => element.tagName === "tr")
      .map((tr) =>
        (tr.childNodes ?? [])
          .filter((cell) => cell.tagName === "td")
          .map((cell) => text(cell).replace(/\s+/gu, " ")),
      )
      .find((cells) => cells[0] === what)!;
    return { protection: found[1], why: found[2] };
  };

  /** The text of one numbered subsection of the privacy policy. */
  const policySection = (number: string) => {
    const article = elements(
      parse(site.read(routeFile("/privacy-policy"))) as unknown as Element,
    ).find((element) => element.tagName === "article")!;
    const children = (article.childNodes ?? []).filter(
      (child) => child.tagName,
    );
    const start = children.findIndex(
      (child) =>
        child.tagName === "h3" && text(child).trim().startsWith(number),
    );
    const end = children.findIndex(
      (child, index) => index > start && /^h[23]$/u.test(child.tagName ?? ""),
    );
    return children
      .slice(start + 1, end)
      .map((child) => text(child))
      .join(" ")
      .replace(/\s+/gu, " ");
  };

  const conditionTexts = () => ({
    contentRow: securityRow("Message and file content").why,
    operatorRow: securityRow("The signaling operator").why,
    "policy 3.1": policySection("3.1"),
    "policy 3.4": policySection("3.4"),
  });

  test("no row or policy section says a PIN stops a dishonest operator", () => {
    // No tracked document for the shipped protocol states that property.
    for (const [where, words] of Object.entries(conditionTexts()))
      expect({
        where,
        read: words.length > 200,
        pin: /\bPIN\b/u.test(words),
      }).toEqual({ where, read: true, pin: false });
  });

  test("nothing on the page says the app notices a changed key", () => {
    // The room client cannot: its key-change warning compares the presented
    // key with itself. Saying "does not warn" is allowed; claiming it is not.
    expect(body).not.toMatch(
      /\bwarns\b|\bflags?\b|\bnotices?\b|\balerts you\b/iu,
    );
    expect(body).not.toMatch(/\bthe app (?!does not)[a-z ]{0,20}warn/iu);
  });

  test("a comparison of keys covers one session and nothing more", () => {
    // Comparing a fingerprint is not a lasting key-change alert.
    for (const [where, words] of Object.entries(conditionTexts())) {
      const compares = /\bcompar/iu.test(words);
      expect({
        where,
        session:
          !compares || words.includes("in the session in which you compare"),
        noWarning: !compares || words.includes("does not warn you"),
        lasting:
          /\bprevents?\b|\bstops?\b|protects? against|rules? out|until you have compared|unless you have compared|have not compared|warns you/iu.test(
            words,
          ),
        // Nothing is pinned: no record of a person's key outlives a session.
        pinned: /\bpin(?:ned|ning|s)?\b|trust[- ]on[- ]first[- ]use/iu.test(
          words,
        ),
      }).toEqual({
        where,
        session: true,
        noWarning: true,
        lasting: false,
        pinned: false,
      });
    }
  });

  test("the privacy guide explains content protection and the signaling operator", () => {
    const { contentRow, operatorRow } = conditionTexts();
    expect(securityRow("Message and file content").protection).toBe("Partly");
    expect(securityRow("The signaling operator").protection).toBe("Partly");
    expect(contentRow).toContain(
      "anyone watching the network cannot read them",
    );
    expect(contentRow).toContain(
      "could swap in its own keys and read what you send",
    );
    expect(operatorRow).toContain(
      "could swap in its own keys and read what you send",
    );
    expect(operatorRow).toContain(
      "If it only watches, it cannot read messages",
    );
    expect(conditionTexts()["policy 3.4"]).toContain(
      "A network observer cannot read its content",
    );
    expect(conditionTexts()["policy 3.4"]).not.toContain(
      "have the ability to decrypt",
    );
  });

  test("the two rows stay as short as they were, with the term explained first", () => {
    // Lengths of the two "Why" cells, link text included, at 01ffc13.
    const { contentRow, operatorRow } = conditionTexts();
    expect(contentRow.length).toBeLessThanOrEqual(420);
    expect(operatorRow.length).toBeLessThanOrEqual(439);
    expect(body).toContain("compare eight words");
    expect(body).toContain("separate trusted channel");
  });

  test("the Terms no longer forbid the research the page invites", () => {
    const terms = text(
      elements(
        parse(site.read(routeFile("/terms-of-service"))) as unknown as Element,
      ).find((element) => element.tagName === "main")!,
    ).replace(/\s+/gu, " ");
    expect(terms).toContain(
      "Attempt to probe, scan, or test the vulnerability of the Service or circumvent any security measures, except good-faith security research that follows our security policy.",
    );
  });
});

describe("/self-hosting/ follows the server's own documents", () => {
  const document = parse(
    site.read(routeFile("/self-hosting")),
  ) as unknown as Element;
  const all = elements(document);
  const body = text(all.find((element) => element.tagName === "main")!).replace(
    /\s+/gu,
    " ",
  );

  test("the requirements and the setup steps, in order", () => {
    expect(body).toContain("Bun 1.4.5 or newer");
    expect(body).toContain("PostgreSQL 14 or newer");
    const steps = all
      .filter((element) => element.tagName === "ol")
      .flatMap((list) =>
        (list.childNodes ?? []).filter((li) => li.tagName === "li"),
      )
      .map((li) => text(li));
    const order = [
      "bun install --frozen-lockfile",
      "bun run db:generate",
      "bun run db:migrate",
      "bun run start",
    ].map((command) => steps.findIndex((step) => step.includes(command)));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  test("the variables that must be set, by name", () => {
    const names = all
      .filter((element) => element.tagName === "li")
      .flatMap((item) =>
        (item.childNodes ?? [])
          .filter((child) => child.tagName === "code")
          .slice(0, 1)
          .map((code) => text(code)),
      );
    for (const name of [
      "DATABASE_URL",
      "PORT",
      "SIGNALING_HOST",
      "P2PARTY_ROLES",
      "P2PARTY_ORIGIN",
      "P2PARTY_STATE_DIR",
      "DOOR_TAG_SECRET",
    ])
      expect(names).toContain(name);
    expect(names).not.toContain("COTURN_SECRET");
    expect(names).not.toContain("COTURN_URLS");
  });

  test("how to point the web client at another server, and the sources", () => {
    expect(body).not.toContain("Signaling server URL");
    expect(body).toContain("VITE_SERVER_DIRECTORY");
    const hrefs = all
      .filter((element) => element.tagName === "a")
      .map((element) => attribute(element, "href"));
    expect(hrefs).toContain("https://github.com/p2party/p2party-server");
    expect(body).toContain("P2PARTY_PEERS");
    expect(body).toContain("Check and use both operators");
  });
});

describe("/about/ says what the repositories publish about who runs p2party", () => {
  const document = parse(site.read(routeFile("/about"))) as unknown as Element;
  const all = elements(document);
  const body = text(all.find((element) => element.tagName === "main")!).replace(
    /\s+/gu,
    " ",
  );
  const hrefs = all
    .filter((element) => element.tagName === "a")
    .map((element) => attribute(element, "href"));

  test("the maintainer named in the SDK's package.json, spelled as it is there", () => {
    const sdk = JSON.parse(
      readFileSync(
        join(
          import.meta.dir,
          "..",
          "node_modules",
          "@p2party",
          "rooms",
          "package.json",
        ),
        "utf8",
      ),
    ) as { author: { name: string }; contributors: { name: string }[] };
    expect(body).toContain("Dimitris Karoukis");
    expect(body).toContain(sdk.author.name);
  });

  test("the contact addresses the legal pages and security policy publish", () => {
    for (const address of [
      "mailto:security@p2party.com",
      "mailto:privacy@p2party.com",
      "mailto:legal@p2party.com",
    ])
      expect(hrefs).toContain(address);
  });

  test("the three repositories and their licences", () => {
    for (const repository of ["p2party.com", "p2party-js", "p2party-server"])
      expect(hrefs).toContain(`https://github.com/p2party/${repository}`);
    expect(body).toContain("AGPL-3.0-only");
    expect(body).toContain("Apache-2.0");
  });

  test("nothing about funding or a legal entity that no file states", () => {
    expect(body).not.toMatch(/fund|grant|GmbH|Ltd|Inc\./iu);
  });
});

describe("the author's name has one spelling", () => {
  test.each([...site.html.keys()])("%s spells it as the SDK does", (file) => {
    const names =
      site.html.get(file)!.match(/\bD\p{L}{3,}\s+Karoukis\b/gu) ?? [];
    for (const name of names) expect(name).toBe("Dimitris Karoukis");
  });
});

describe("/changelog/ lists releases with a live status line on top", () => {
  const document = parse(
    site.read(routeFile("/changelog")),
  ) as unknown as Element;
  const all = elements(document);
  const article = all.find((element) => element.tagName === "article")!;

  test("the status line comes first and is announced politely", () => {
    const first = (article.childNodes ?? []).find((child) => child.tagName);
    expect(attribute(first!, "role")).toBe("status");
    expect(attribute(first!, "aria-live")).toBe("polite");
    // Prerendered, it claims nothing that needs a script or an answer.
    expect(text(first!).replace(/\s+/gu, " ").trim()).toBe(
      `Service status. ${NOT_CHECKED}`,
    );
  });

  test("each release has a date heading above it and three to six lines", () => {
    const children = (article.childNodes ?? [])
      .flatMap((child) =>
        attribute(child, "class") === "guide-prose-block"
          ? (child.childNodes ?? [])
          : [child],
      )
      .filter((child) => child.tagName);
    let date = "";
    const releases: { date: string; title: string; lines: number }[] = [];
    children.forEach((child, index) => {
      if (child.tagName === "h2") date = text(child);
      if (child.tagName !== "h3") return;
      const list = children[index + 1];
      releases.push({
        date,
        title: text(child),
        lines:
          list?.tagName === "ul"
            ? (list.childNodes ?? []).filter((li) => li.tagName === "li").length
            : 0,
      });
    });
    expect(releases.length).toBeGreaterThan(8);
    for (const release of releases) {
      expect(release.date).toMatch(/^\d{1,2} [A-Z][a-z]+ \d{4}$/u);
      expect({
        ...release,
        ok: release.lines >= 3 && release.lines <= 6,
      }).toEqual({
        ...release,
        ok: true,
      });
    }
    // Newest first.
    const dates = [...new Set(releases.map(({ date }) => Date.parse(date)))];
    expect([...dates].sort((a, b) => b - a)).toEqual(dates);
  });

  test("it links each repository's full changelog", () => {
    const hrefs = elements(article)
      .filter((element) => element.tagName === "a")
      .map((element) => attribute(element, "href"));
    for (const repository of ["p2party.com", "p2party-js", "p2party-server"])
      expect(hrefs).toContain(
        `https://github.com/p2party/${repository}/blob/master/CHANGELOG.md`,
      );
  });

  test("it reaches the release this site runs", () => {
    expect(text(article)).toContain(`@p2party/rooms ${releases.sdk.version}`);
    expect(text(article)).toContain(
      `signaling server ${releases.signaling.server}`,
    );
  });
});

test("every link into /protocol/ or /roadmap/ lands on an element", () => {
  // Built pages, field notes included, and the sources that name these
  // addresses outside a page: status lines, docs and browser tests.
  const sources = ["src", "docs", "e2e"].flatMap((directory) =>
    readdirSync(join(import.meta.dir, "..", directory), {
      recursive: true,
      encoding: "utf8",
    })
      .filter((file) => /\.(?:md|json|tsx?|mjs)$/u.test(file))
      .map((file) =>
        readFileSync(join(import.meta.dir, "..", directory, file), "utf8"),
      ),
  );
  const linked = new Set<string>();
  for (const words of [...site.html.values(), ...sources])
    for (const [, page, id] of words.matchAll(
      /(?:https:\/\/p2party\.com)?\/(protocol|roadmap)\/#([A-Za-z0-9_-]+)/gu,
    ))
      linked.add(`${page}#${id}`);
  expect(linked.size).toBeGreaterThan(20);
  const missing = [...linked].filter((target) => {
    const [page, id] = target.split("#");
    return !site.read(routeFile(`/${page}`)).includes(`id="${id}"`);
  });
  expect(missing).toEqual([]);
});

test("published guide links land on the matching headings", () => {
  for (const [route, id] of [
    ["/wallet/help", "upgrading-an-existing-unit"],
    ["/protocol", "testnet-1-upgrade-at-height-4"],
    ["/protocol", "what-hazel-still-needs"],
    ["/changelog", "november-30-a-second-validator-checks-hazel"],
    ["/protocol", "private-groups"],
    [
      "/blog/can-browsers-help-peers-reconnect",
      "three-people-can-also-share-the-conversation",
    ],
    ["/developers", "sign-an-upgraded-testnet-1-payment"],
  ] as const)
    expect(site.read(routeFile(route))).toContain(`id="${id}"`);
});

describe("/token/ says what P2PARTY is and is not", () => {
  const body = text(
    elements(parse(site.read(routeFile("/token"))) as unknown as Element).find(
      (element) => element.tagName === "main",
    )!,
  ).replace(/\s+/gu, " ");
  const whitepaper = readFileSync(
    join(import.meta.dir, "..", "src", "content", "whitepaper.md"),
    "utf8",
  );

  test("no value and no claim, in the whitepaper's words", () => {
    const words =
      "The testnet began with 128 valueless units. That allocation is a test fixture and gives no entitlement to future mainnet units.";
    expect(whitepaper).toContain(words);
    expect(body).toContain(words);
  });

  test("it says the site cannot give anyone a unit", () => {
    expect(body).toContain("There is no faucet");
  });

  test("what is undecided is the whitepaper's open list", () => {
    expect(whitepaper).toContain(
      "This proposal leaves mainnet supply, distribution, issuance, fee levels and validator selection open.",
    );
    expect(body).toContain(
      "supply, distribution, issuance, fee levels and validator selection",
    );
  });

  test.each([
    "/explorer",
    "/explorer/testnet",
    "/explorer/mainnet",
    "/wallet/help",
  ])("%s links it", (route) => {
    const hrefs = elements(
      parse(site.read(routeFile(route))) as unknown as Element,
    )
      .filter((element) => element.tagName === "a")
      .map((element) => attribute(element, "href"));
    expect(hrefs).toContain("/token/");
  });
});

describe("the policies cover the wallet, the explorer, the testnet and the install offer", () => {
  const visible = (route: string) =>
    text(
      elements(parse(site.read(routeFile(route))) as unknown as Element).find(
        (element) => element.tagName === "main",
      )!,
    ).replace(/\s+/gu, " ");

  test("the privacy policy says what the install offer and the service worker keep", () => {
    const policy = visible("/privacy-policy");
    expect(policy).toContain("keeps the time of your choice for 30 days");
    expect(policy).toContain("That time is never sent to a server.");
    expect(policy).toContain("a small service worker, /sw.js");
    expect(policy).toContain("copies of the site’s own public pages and files");
    expect(policy).toContain("Nothing it keeps leaves your device.");
    expect(policy).not.toContain("keeps no cache");
  });

  test("the privacy policy says what reaching the validator reveals", () => {
    const policy = visible("/privacy-policy");
    expect(policy).toContain("3.7 Testnet wallet, explorer and status checks");
    expect(policy).toContain(
      "the operator sees your IP address and the time of each request",
    );
    expect(policy).toContain("shares that handle with the operator");
    expect(policy).toContain("registry.npmjs.org");
  });

  test.each(["/privacy-policy", "/terms-of-service"])(
    "%s explains what offline copy deletion reveals and retains",
    (route) => {
      const policy = visible(route);
      expect(policy).toContain(
        "link the requesting IP address to the deleted copy",
      );
      expect(policy).toContain("marker without the message body");
      expect(policy).toContain("original expiry");
      expect(policy).not.toContain("even after pickup");
    },
  );

  test("the Terms say the testnet units have no value", () => {
    expect(visible("/terms-of-service")).toContain(
      "Its P2PARTY units have no monetary value and give no entitlement to units on any future network, and transfers you submit become part of its public history.",
    );
  });
});

describe("nothing in the built site points at github.io", () => {
  // The one citation allowed: a github.com address of a third party's
  // repository whose name ends in .github.io, cited in a field note.
  const ALLOWED =
    "https://github.com/nigelsmart/nigelsmart.github.io/blob/01eec435d81050f804c541369a5ce3dfef06c175/Sub-Exp-LWE/main.pdf";
  const files = (directory: string): string[] =>
    readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? files(join(directory, entry.name))
        : [join(directory, entry.name)],
    );

  test("no page, script, stylesheet or metadata names a github.io host", () => {
    const found = files(site.dist).flatMap((file) => {
      const content = readFileSync(file, "latin1").replaceAll(ALLOWED, "");
      return [
        ...content.matchAll(/[^\s"'<>()]{0,80}github\.io[^\s"'<>()]{0,80}/giu),
      ].map(([match]) => `${relative(site.dist, file)}: ${match}`);
    });
    expect(found).toEqual([]);
  });

  test("the allowed citation is the one in the field note", () => {
    expect(
      readFileSync(
        join(
          import.meta.dir,
          "..",
          "src",
          "content",
          "blog",
          "11-ai-math-and-p2party-keys.md",
        ),
        "utf8",
      ),
    ).toContain(ALLOWED);
  });
});

describe("no page says the app notices a changed key", () => {
  // The room client cannot: its key-change warning compares the presented key
  // with a contact found by that same key. A sentence that speaks of a key
  // changing and of being told is a claim unless it is negated.
  const claims = (words: string) =>
    words
      .split(/(?<=[.!?])\s+/u)
      .filter(
        (sentence) =>
          /\bkeys?\b[^.]{0,80}\b(?:changes?|changed|differs?|different)\b|\b(?:changed|different)\b[^.]{0,40}\bkeys?\b/iu.test(
            sentence,
          ) &&
          /\b(?:warns?|warning|flags?|flagged|notices?|alerts?|says so|tells you)\b/iu.test(
            sentence,
          ) &&
          !/\b(?:does not|do not|cannot|never)\b/iu.test(sentence),
      );

  test.each(PAGES)("%s", (route) => {
    const main = elements(
      parse(site.read(routeFile(route))) as unknown as Element,
    ).find((element) => element.tagName === "main");
    expect(main).toBeDefined();
    const words = text(main!).replace(/\s+/gu, " ");
    expect({ route, claims: claims(words) }).toEqual({ route, claims: [] });
  });

  test("status.json, whose lines render on several pages", () => {
    const found = capabilitiesAll.flatMap(({ id, description }) =>
      claims(description).map((sentence) => `${id}: ${sentence}`),
    );
    expect(found).toEqual([]);
  });
});

describe("the room pages are part of the same site", () => {
  // The rooms used to wear their own shell: no logo, no way to the site's
  // sections, and on a phone a row of unlabelled icons. They now render the
  // same header element as every content page.
  const header = (route: string) => {
    const all = elements(
      parse(site.read(routeFile(route))) as unknown as Element,
    );
    const nav = all.find(
      (element) =>
        element.tagName === "nav" &&
        attribute(element, "aria-label") === "Site navigation",
    );
    const links = nav ? elements(nav).filter((e) => e.tagName === "a") : [];
    return {
      route,
      inSiteHeader:
        all.find(
          (element) =>
            element.tagName === "header" &&
            (attribute(element, "class") ?? "")
              .split(" ")
              .includes("site-header"),
        ) !== undefined,
      brand: links
        .filter((a) =>
          (attribute(a, "class") ?? "").split(" ").includes("site-brand"),
        )
        .map((a) => [attribute(a, "href"), attribute(a, "aria-label")]),
      sections: links
        .filter(
          (a) =>
            !(attribute(a, "class") ?? "").split(" ").includes("site-brand"),
        )
        .map((a) => attribute(a, "href")),
    };
  };

  test.each(["/r"])(
    "%s has the site's logo linking home and its navigation",
    (route) => {
      expect(header(route)).toEqual({
        route,
        inSiteHeader: true,
        brand: [["/", "p2party home"]],
        sections: header("/protocol").sections,
      });
      expect(header(route).sections).toEqual([
        "/protocol/",
        "/roadmap/",
        "/blog/",
        "/r/",
      ]);
    },
  );
});

describe("the navbar names the blog; the footer holds the testnet pages", () => {
  const navLinks = (route: string, label: string) => {
    const nav = elements(
      parse(site.read(routeFile(route))) as unknown as Element,
    ).find(
      (element) =>
        element.tagName === "nav" && attribute(element, "aria-label") === label,
    );
    return elements(nav ?? { nodeName: "#none" })
      .filter((element) => element.tagName === "a")
      .map((element) => [text(element).trim(), attribute(element, "href")]);
  };

  test.each(["/", "/protocol", "/blog", "/explorer/testnet"])(
    "%s: Blog in the navbar, Whitepaper and Explorer only in the footer",
    (route) => {
      const navbar = navLinks(route, "Site navigation");
      const footer = navLinks(route, "More from p2party");
      expect(navbar).toContainEqual(["Blog", "/blog/"]);
      expect(footer).toContainEqual(["Whitepaper", "/whitepaper/"]);
      expect(footer).toContainEqual(["Explorer", "/explorer/"]);
      expect(navbar.map(([, href]) => href)).not.toContain("/whitepaper/");
      expect(navbar.map(([, href]) => href)).not.toContain("/explorer/");
      expect(footer.map(([, href]) => href)).not.toContain("/blog/");
    },
  );
});

describe("no shipped code can read or send the joiner's first address", () => {
  // A joiner's page was loaded from the invitation link, and a browser never
  // rewrites that document's navigation entry: after the address bar becomes
  // the room's local address, performance.getEntriesByType("navigation")[0]
  // still names the invitation, capability included. Only script in this
  // origin can read it, so nothing that ships may read timing entry names or
  // beacon data out of the page.
  const REASON =
    "the joiner's navigation entry holds the invitation link with the room capability";

  /**
   * Uses found and accepted, each with the exact text that is allowed. One:
   * React DOM estimates bandwidth from resource entries' sizes and durations,
   * after checking that the browser has getEntriesByType. A "resource" entry
   * is never the navigation entry, and React reads no entry's name.
   */
  const ALLOWED = [
    /typeof performance\.getEntriesByType\s*===?\s*[`'"]function[`'"]/gu,
    /performance\.getEntriesByType\(\s*[`'"]resource[`'"]\s*\)/gu,
  ];
  const FORBIDDEN = [
    /\bgetEntriesByType\b/u,
    /\bgetEntriesByName\b/u,
    /\bgetEntries\s*\(/u,
    /\bPerformanceObserver\b/u,
    /\bsendBeacon\b/u,
  ];

  const scripts = (directory: string): string[] =>
    readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) return scripts(path);
      return /\.(?:m?js|html)$/u.test(entry.name) ? [path] : [];
    });

  test("the built site and the vendored SDK", () => {
    const root = join(import.meta.dir, "..");
    const files = [
      ...scripts(site.dist),
      ...["crypto", "protocol", "session", "net", "rooms"].flatMap((name) =>
        scripts(join(root, "node_modules", "@p2party", name, "lib")),
      ),
    ];
    expect(files.length).toBeGreaterThan(50);
    const found = files.flatMap((file) => {
      const text = ALLOWED.reduce(
        (rest, allowed) => rest.replace(allowed, ""),
        readFileSync(file, "utf8"),
      );
      return FORBIDDEN.filter((pattern) => pattern.test(text)).map(
        (pattern) =>
          `${relative(root, file).replace(/^node_modules\/\.cache\/site-tests\/\d+\//u, "")} ${String(pattern)}`,
      );
    });
    expect({ reason: REASON, found }).toEqual({ reason: REASON, found: [] });
  });
});
