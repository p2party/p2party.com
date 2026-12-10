// What the service worker (public/sw.js) keeps for a build, worked out from
// the build itself, so that it is never a list somebody has to remember to
// update: the pages a room starts from, everything those pages load, and the
// rest of what the room loads when it is used.
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { ROOM_PATH } from "../src/pages/routeTable.ts";

// The pages a visitor opens a room from, with everything they need to do it
// kept while the worker installs. "/" is the landing page and the address an
// installed app opens at.
export const CORE_PAGES = ["/", ROOM_PATH];

const WORKER_FILE = "sw.js";
const BEGIN = "/* precache:begin */";
const END = "/* precache:end */";

const isWallet = (path) => path === "/wallet" || path.startsWith("/wallet/");

/** The path of a same-site address, without a query or fragment; else null. */
const sitePath = (address) => {
  if (!address.startsWith("/") || address.startsWith("//")) return null;
  const path = address.replace(/[?#].*$/u, "");
  return isWallet(path) ? null : path;
};

const attribute = (tag, name) =>
  new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "iu")
    .exec(tag)
    ?.slice(2, 4)
    .find((value) => value !== undefined);

const LINKED = new Set([
  "stylesheet",
  "modulepreload",
  "manifest",
  "icon",
  "apple-touch-icon",
  "preload",
]);

/** What a page loads by itself: its scripts, styles, manifest and icons. */
export const linkedFiles = (html) => {
  const found = [];
  for (const [tag] of html.matchAll(/<(?:script|link)\b[^>]*>/giu)) {
    const rel = attribute(tag, "rel")?.toLowerCase().split(/\s+/u) ?? [];
    const address = tag.startsWith("<script")
      ? attribute(tag, "src")
      : rel.some((word) => LINKED.has(word))
        ? attribute(tag, "href")
        : undefined;
    const path = address && sitePath(address);
    if (path) found.push(path);
  }
  return found;
};

/** The files a stylesheet loads: its fonts and images. */
export const stylesheetFiles = (css) =>
  [...css.matchAll(/url\(\s*(["']?)([^)"']+)\1\s*\)/giu)]
    .map(([, , address]) => sitePath(address.trim()))
    .filter(Boolean);

const filesUnder = async (directory, dist, suffix) => {
  const found = [];
  const walk = async (path) => {
    for (const entry of await readdir(join(dist, path), {
      withFileTypes: true,
    })) {
      const child = `${path}/${entry.name}`;
      if (entry.isDirectory()) await walk(child);
      else if (entry.name.endsWith(suffix)) found.push(child);
    }
  };
  await walk(directory).catch((error) => {
    if (error?.code !== "ENOENT") throw error;
  });
  return found.sort();
};

// A page of the site and the text it shows are fetched when a visitor goes
// there. Everything else the entry loads lazily is the app itself (the room's
// code among it), and a room that has been opened once needs it offline.
const LEFT_TO_THE_NETWORK = ["src/pages/", "src/content/"];

/** The chunks a chunk can load, by the build's own record of them. */
const reachableFrom = (manifest, files) => {
  const byFile = new Map(
    Object.values(manifest).map((chunk) => [chunk.file, chunk]),
  );
  const seen = new Set();
  const visit = (chunk) => {
    if (seen.has(chunk)) return;
    seen.add(chunk);
    for (const key of chunk.imports ?? []) visit(manifest[key]);
    for (const key of chunk.dynamicImports ?? [])
      // The entry names every page of the site as a dynamic import; following
      // those would keep the whole site for a visitor who wanted a room.
      if (
        manifest[key] &&
        !(
          chunk.isEntry &&
          LEFT_TO_THE_NETWORK.some((dir) => key.startsWith(dir))
        )
      )
        visit(manifest[key]);
  };
  for (const file of files) {
    const chunk = byFile.get(file.slice(1));
    if (chunk) visit(chunk);
  }
  const reached = [];
  for (const chunk of seen) {
    reached.push("/" + chunk.file);
    for (const style of chunk.css ?? []) reached.push("/" + style);
    for (const asset of chunk.assets ?? []) reached.push("/" + asset);
  }
  return reached;
};

const hashOf = (bytes) => createHash("sha256").update(bytes).digest("hex");

/**
 * Work out what the worker keeps for the build in `dist`.
 *
 * Every file named here must be in the build: a worker that promised a file
 * the host does not have would never finish installing, so the build stops
 * instead.
 */
export const precacheFor = async (dist, routes) => {
  const pages = [...new Set(routes)].sort();
  const read = (path) =>
    readFile(join(dist, path.replace(/\/$/u, "/index.html")));
  const manifest = JSON.parse(
    await readFile(join(dist, ".vite", "manifest.json"), "utf8"),
  );

  const core = new Set();
  for (const page of CORE_PAGES) {
    if (!pages.includes(page))
      throw new Error(`The service worker's core page ${page} is not built`);
    core.add(page);
    for (const path of linkedFiles((await read(page)).toString("utf8")))
      core.add(path);
  }
  for (const wasm of await filesUnder("/vendor", dist, ".wasm")) core.add(wasm);
  for (const path of [...core].filter((path) => path.endsWith(".css")))
    for (const used of stylesheetFiles((await read(path)).toString("utf8")))
      core.add(used);

  const more = new Set();
  const icons = JSON.parse(
    (await read("/manifest.webmanifest")).toString("utf8"),
  ).icons;
  for (const { src } of icons ?? []) {
    const path = sitePath(src);
    if (path) more.add(path);
  }
  for (const path of reachableFrom(
    manifest,
    [...core].filter((path) => path.endsWith(".js")),
  ))
    more.add(path);
  for (const path of core) more.delete(path);

  const digest = createHash("sha256");
  for (const path of [...core, ...more].sort()) {
    let bytes;
    try {
      bytes = await read(path);
    } catch {
      throw new Error(
        `The service worker would keep ${path}, which is not built`,
      );
    }
    digest.update(path + "\0" + hashOf(bytes) + "\0");
  }
  digest.update(JSON.stringify(pages));

  return {
    version: digest.digest("hex").slice(0, 16),
    pages,
    core: [...core].sort(),
    more: [...more].sort(),
  };
};

/** The worker's source with a build's lists in place of the empty ones. */
export const stampWorker = (source, precache) => {
  const start = source.indexOf(BEGIN);
  const end = source.indexOf(END);
  if (start === -1 || end === -1 || end < start)
    throw new Error(`public/${WORKER_FILE} has lost its precache markers`);
  return (
    source.slice(0, start) +
    `${BEGIN}\nconst PRECACHE = ${JSON.stringify(precache, null, 2)};\n` +
    source.slice(end)
  );
};

/** The lists a built worker was stamped with. A worker that was never stamped
 * keeps nothing, so shipping one is a build that skipped its last step. */
export const stampedPrecache = (source) => {
  const start = source.indexOf(BEGIN);
  const end = source.indexOf(END);
  if (start === -1 || end === -1 || end < start)
    throw new Error(`${WORKER_FILE} has lost its precache markers`);
  // Between the markers is one statement, `const PRECACHE = {...};`. The
  // source's empty lists are formatted as code and a stamp as JSON, and both
  // are object literals, whatever a formatter does to the layout.
  let precache;
  try {
    precache = runInNewContext(
      `${source.slice(start + BEGIN.length, end)}\n;PRECACHE`,
      {},
      { timeout: 1000 },
    );
  } catch {
    throw new Error(`${WORKER_FILE} has precache lists that cannot be read`);
  }
  if (
    !precache?.version ||
    !Array.isArray(precache.pages) ||
    precache.pages.length === 0
  )
    throw new Error(
      `${WORKER_FILE} was not stamped: run node scripts/buildServiceWorker.mjs after the prerender`,
    );
  return precache;
};

/** Where a file of the site is in the build. */
export const builtFile = (path) => path.replace(/\/$/u, "/index.html").slice(1);

export { WORKER_FILE };
