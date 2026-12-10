#!/usr/bin/env node
// Stamp dist/sw.js with what this build's service worker keeps. It runs after
// the prerender, because the pages the worker starts from are written there,
// and it reads the build's own records, so a build that changes needs nothing
// changed here. Running it again on a stamped worker stamps it again.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { ROUTES, WALLET_ROUTE, servedPath } from "./siteRoutes.mjs";
import {
  WORKER_FILE,
  precacheFor,
  stampWorker,
} from "./serviceWorkerManifest.mjs";

const { values } = parseArgs({
  options: { dist: { type: "string", default: "dist" } },
});

const precache = await precacheFor(
  values.dist,
  ROUTES.filter((route) => route !== WALLET_ROUTE).map(servedPath),
);
const target = join(values.dist, WORKER_FILE);
await writeFile(target, stampWorker(await readFile(target, "utf8"), precache));
console.log(
  `  ${WORKER_FILE} stamped ${precache.version}: ${String(precache.core.length)} files to install, ${String(precache.more.length)} more, ${String(precache.pages.length)} pages`,
);
