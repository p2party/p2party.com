#!/usr/bin/env node
// ============================================================================
// Prerender the static routes into real HTML.
//
// The app is a client-rendered SPA, so `curl https://p2party.com` returned a
// bare <div id="root"></div>: zero words for any crawler that does not run
// JavaScript, which includes most social-preview fetchers and several search
// engines. The blog is entirely prose and was invisible to all of them.
//
// Each route is rendered with React in Node -- no browser -- by importing the
// SSR bundle (dist-ssr/entry-server.js) after stubbing the handful of browser
// globals the SDK touches at module scope, and the resulting HTML is written
// into dist/<route>/index.html. The script tags survive, so the SPA still
// boots and takes over on load; the difference is that the first response now
// contains the text.
//
// Room routes render their pre-connection chrome, with no private data. They
// carry noindex and stay out of the sitemap; the capability is a URL fragment.
// ============================================================================
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join, dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { link, metaName, metaProperty, setHead, title } from "./pageHead.mjs";
import { renderRobots } from "./renderRobots.mjs";
import { logoUrl } from "./siteLogo.mts";
import {
  ORIGIN,
  PRIVATE_ROUTES,
  ROUTE_META,
  ROUTES,
  NOT_FOUND,
  PRERENDERED_ROUTE,
  WALLET_ROUTE,
  manifest,
  renderFailure,
  servedPath,
} from "./siteRoutes.mjs";

// `npm run build` uses the defaults. The tests build the site into a scratch
// directory, so they always read output made from the current sources.
const { values: directories } = parseArgs({
  options: {
    dist: { type: "string", default: "dist" },
    ssr: { type: "string", default: "dist-ssr" },
  },
});
const DIST = directories.dist;

// A browser's worth of globals, for a build step that runs in Node.
//
// The room routes import the SDK, which reads localStorage and constructs its
// database Worker at module scope. Rendering them at all therefore needs those
// to exist. Nothing here has to behave -- the SDK's real work happens in
// effects, which server rendering never runs -- it only has to be present so
// the modules can be imported.
const memory = new Map();
globalThis.localStorage ??= {
  getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => void memory.set(key, String(value)),
  removeItem: (key) => void memory.delete(key),
  clear: () => void memory.clear(),
  key: () => null,
  length: 0,
};
globalThis.Worker ??= class {
  postMessage() {}
  terminate() {}
  addEventListener() {}
  removeEventListener() {}
};
globalThis.WebSocket ??= class {
  send() {}
  close() {}
  addEventListener() {}
  removeEventListener() {}
};
globalThis.indexedDB ??= {
  open: () => ({ addEventListener() {} }),
  databases: async () => [],
};

const { render, routeModules, pageModules } = await import(
  pathToFileURL(resolve(directories.ssr, "entry-server.js")).href
);

// Vite's build manifest: for each module, the chunk it is in and the chunks
// that chunk imports statically.
const chunks = JSON.parse(
  await readFile(join(DIST, ".vite", "manifest.json"), "utf8"),
);
const entryChunk = Object.values(chunks).find((chunk) => chunk.isEntry);
if (entryChunk === undefined)
  throw new Error("The build manifest names no entry chunk");

/** A module's chunk and every chunk it imports statically, by file. */
const staticChunks = (keys) => {
  const files = new Set();
  const visit = (key) => {
    const chunk = chunks[key];
    if (chunk === undefined)
      throw new Error(`The build manifest has no chunk for ${key}`);
    if (files.has(chunk.file)) return;
    files.add(chunk.file);
    for (const imported of chunk.imports ?? []) visit(imported);
  };
  keys.forEach(visit);
  return files;
};
const entryChunks = staticChunks([
  Object.keys(chunks).find((key) => chunks[key].isEntry),
]);

/**
 * Each page's chunks beyond the entry's, for src/lib/routePrefetch.ts to fetch
 * when a link to the page is pointed at or the page is a likely next one. The
 * same on every page, in an inert JSON element: no script runs from it, and it
 * names exactly this build's files.
 */
const routeChunkMap = Object.fromEntries(
  Object.entries(pageModules()).map(([page, module]) => [
    page,
    [...staticChunks([module])]
      .filter((file) => !entryChunks.has(file))
      .sort()
      .map((file) => `/${file}`),
  ]),
);
const ROUTE_CHUNKS_ID = "p2party-route-chunks";
const routeChunkScript = `<script type="application/json" id="${ROUTE_CHUNKS_ID}">${JSON.stringify(routeChunkMap).replace(/</gu, "\\u003c")}</script>`;

/**
 * `<link rel="modulepreload">` for every chunk the route's own modules import
 * statically. Without them the browser learns of those chunks only once the
 * entry has downloaded and run, a round trip after it could have; with them
 * they download beside the entry. The entry itself already has its script tag.
 */
const routePreloads = (route) => [
  ...[...new Set([...entryChunks, ...staticChunks(routeModules(route))])]
    .filter((file) => file !== entryChunk.file)
    .sort()
    .map((file) => `<link rel="modulepreload" crossorigin href="/${file}">`),
  routeChunkScript,
];

// Vite's own index.html: correct script and stylesheet tags, empty #root.
// Emit the entry and route preloads together, once, after the stylesheet.
const shellHtml = (await readFile(join(DIST, "index.html"), "utf8")).replace(
  /<link rel="modulepreload"[^>]*>/gu,
  "",
);
const ROOT_MARKER = '<div id="root"></div>';
if (!shellHtml.includes(ROOT_MARKER))
  throw new Error(`Could not find ${ROOT_MARKER} in the built index.html`);

let failures = 0;

/**
 * The route's markup and its visible text, or null when it failed. The
 * not-found page itself is the one render allowed to be a not-found view.
 */
const renderBody = async (route, { notFound = false } = {}) => {
  let rendered;
  try {
    rendered = await render(route);
  } catch (error) {
    console.error(`  FAILED ${route}: ${error.message}`);
    failures += 1;
    return null;
  }
  const failure = renderFailure(route, rendered, { notFound });
  if (failure !== null) {
    console.error(`  FAILED ${failure}`);
    failures += 1;
    return null;
  }
  const text = rendered
    .replace(/<[^>]+>/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
  return { rendered, text };
};

// A function replacement, so "$&" and friends in a page's text stay text.
const withBody = (html, rendered) =>
  html.replace(ROOT_MARKER, () => `<div id="root">${rendered}</div>`);

// JSON-LD is data inside a script element. A title must never close that element.
const jsonLd = (data) =>
  `<script type="application/ld+json">${JSON.stringify(data).replace(/</gu, "\\u003c")}</script>`;
const publisher = {
  "@type": "Organization",
  "@id": `${ORIGIN}/#organization`,
  name: "p2party",
  url: ORIGIN + "/",
  logo: ORIGIN + logoUrl,
  sameAs: ["https://github.com/p2party"],
};

// Browser navigations reuse the prerenderer's page identities. The same small,
// content-addressed asset serves every route, including private room paths.
const identities = Object.fromEntries(
  [...ROUTES.filter((r) => r !== WALLET_ROUTE), NOT_FOUND.route].map(
    (route) => {
      const meta = ROUTE_META.get(route);
      const canonical = meta ? `${ORIGIN}${servedPath(route)}` : undefined;

      // Titles come from the route table only. The app sets document.title in an
      // effect, and effects do not run during server rendering, so there is no
      // rendered title to fall back to -- and inventing one from the shell would
      // give every page the same one.
      const pageTitle = meta?.title ?? NOT_FOUND.title;
      const description = meta?.description ?? NOT_FOUND.description;

      const set = [
        title(pageTitle),
        metaName("description", description),
        ...(canonical
          ? [link("canonical", canonical), metaProperty("og:url", canonical)]
          : []),
        metaProperty("og:title", pageTitle),
        metaProperty("og:description", description),
        metaName("twitter:title", pageTitle),
        metaName("twitter:description", description),
        metaName(
          "robots",
          !meta
            ? "noindex"
            : meta.noindex
              ? "noindex, nofollow"
              : "index, follow",
        ),
        metaProperty("og:type", meta?.article ? "article" : "website"),
      ];
      let structured;
      if (route === "/") {
        structured = {
          "@context": "https://schema.org",
          "@graph": [
            publisher,
            {
              "@type": "WebSite",
              "@id": canonical + "#website",
              name: publisher.name,
              url: canonical,
              publisher: { "@id": publisher["@id"] },
            },
            {
              "@type": "WebApplication",
              name: publisher.name,
              url: canonical,
              description,
              applicationCategory: "CommunicationApplication",
              operatingSystem: "Web",
              isAccessibleForFree: true,
              publisher: { "@id": publisher["@id"] },
              license: "https://www.gnu.org/licenses/agpl-3.0.html",
            },
          ],
        };
      }
      if (meta?.article) {
        structured = {
          "@context": "https://schema.org",
          "@type": "BlogPosting",
          headline: meta.article.title,
          description: meta.article.description,
          datePublished: meta.article.date,
          dateModified: meta.article.updated ?? meta.article.date,
          author: meta.article.author
            ? { "@type": "Organization", name: meta.article.author }
            : { "@type": "Person", name: manifest.series.author.name },
          mainEntityOfPage: canonical,
          url: canonical,
          image: `${ORIGIN}/share-preview.png`,
          publisher,
        };
      }

      return [route, { set, structured }];
    },
  ),
);
const headBytes = JSON.stringify(identities);
const headName =
  "page-heads-" +
  createHash("sha512").update(headBytes).digest("hex").slice(0, 20) +
  ".json";
await writeFile(join(DIST, "assets", headName), headBytes);

const documentHead = (route, preloadRoute = route) => {
  const { set, structured } = identities[route];
  return setHead(shellHtml, {
    set: [
      ...set,
      metaName(PRERENDERED_ROUTE, route),
      metaName("p2party-page-heads", "/assets/" + headName),
    ],
    append: [
      ...routePreloads(preloadRoute),
      ...(structured ? [jsonLd(structured)] : []),
    ],
  });
};

for (const route of ROUTES) {
  // The wallet is a separate first-party document with its own restricted CSP.
  if (route === WALLET_ROUTE) {
    const wallet = await readFile(join(DIST, "wallet/index.html"), "utf8");
    if (!wallet.includes('id="restore-form"') || wallet.includes('id="root"'))
      throw new Error("The isolated wallet document is missing.");
    continue;
  }
  const body = await renderBody(route);
  if (body === null) continue;
  const { rendered, text } = body;

  const html = withBody(documentHead(route), rendered);
  const outPath =
    route === "/"
      ? join(DIST, "index.html")
      : join(DIST, route.replace(/^\//u, ""), "index.html");
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, html, "utf8");
  console.log(`  ${route.padEnd(34)} ${String(text.length).padStart(6)} chars`);
}

// 404.html: the not-found view, for the host to serve with its 404 status in
// place of the landing page. It names no canonical URL, because it is not the
// page at any one address, and it asks not to be indexed.
{
  const body = await renderBody(NOT_FOUND.render, { notFound: true });
  if (body !== null) {
    const html = documentHead(NOT_FOUND.route, NOT_FOUND.render);
    await writeFile(
      join(DIST, NOT_FOUND.file),
      withBody(html, body.rendered),
      "utf8",
    );
    console.log(
      `  ${NOT_FOUND.file.padEnd(34)} ${String(body.text.length).padStart(6)} chars`,
    );
  }
}

// The empty-shell pass that used to live here is gone: /r and /rooms are
// rendered like every other route now, minus anything device-specific, so the
// chrome is on screen immediately instead of after a third of a second of
// nothing.

// robots.txt and sitemap.xml describe exactly the routes that were rendered,
// so they cannot drift from what is actually crawlable.
await writeFile(
  join(DIST, "robots.txt"),
  renderRobots(PRIVATE_ROUTES, ORIGIN),
  "utf8",
);

// A route that carries noindex must never be advertised here. /r and /rooms are
// rendered for their chrome, not for crawlers, and listing them would both
// contradict their own robots meta and publish the shape of the private routes.
const INDEXABLE = ROUTES.filter((route) => !ROUTE_META.get(route)?.noindex);

const urls = INDEXABLE.map((route) => {
  const post = manifest.posts.find((entry) => entry.href === route);
  return [
    "  <url>",
    `    <loc>${ORIGIN}${servedPath(route)}</loc>`,
    post ? `    <lastmod>${post.updated ?? post.date}</lastmod>` : "",
    `    <changefreq>${route.startsWith("/blog/") ? "yearly" : "weekly"}</changefreq>`,
    `    <priority>${route === "/" ? "1.0" : route.startsWith("/blog") ? "0.8" : "0.5"}</priority>`,
    "  </url>",
  ]
    .filter(Boolean)
    .join("\n");
}).join("\n");

await writeFile(
  join(DIST, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
  "utf8",
);

console.log(
  `  robots.txt and sitemap.xml written (${String(INDEXABLE.length)} indexable of ${String(ROUTES.length)} rendered)`,
);
if (failures > 0) {
  console.error(`Prerender failed for ${failures} route(s)`);
  process.exit(1);
}
