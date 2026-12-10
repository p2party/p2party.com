import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";

const root = join(import.meta.dir, "..", "..");

export interface BuiltSite {
  /** The client build after prerendering, as the bucket would receive it. */
  dist: string;
  /** The server bundle the prerenderer rendered with. */
  ssr: string;
  /** Every HTML file in `dist`, keyed by its path relative to `dist`. */
  html: Map<string, string>;
  read: (path: string) => string;
  /** Delete the build; call once every test that reads it has run. */
  remove: () => void;
}

let site: BuiltSite | undefined;

const run = (args: string[]) => {
  // bun test sets NODE_ENV=test, which would make Vite emit a development
  // build. The site is built exactly as `npm run build` builds it.
  const env = { ...process.env };
  delete env.NODE_ENV;
  const result = spawnSync("node", args, {
    cwd: root,
    env,
    encoding: "utf8",
    timeout: 180_000,
  });
  if (result.status !== 0)
    throw new Error(
      `node ${args.join(" ")} failed:\n${result.stdout}\n${result.stderr}`,
    );
};

const htmlFiles = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return htmlFiles(path);
    return entry.name.endsWith(".html") ? [path] : [];
  });

/**
 * Build and prerender the site once per test run, from the working tree.
 *
 * The output goes under node_modules/.cache rather than the system temporary
 * directory: the server bundle imports its dependencies by name, so it has to
 * sit inside the project for Node to find them. `dist/` is left alone, so a
 * test run never replaces what `npm run upload` would deploy.
 */
const scratchRoot = join(root, "node_modules", ".cache", "site-tests");

/** Whether a process with this ID is still running. */
const running = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
};

export const builtSite = (): BuiltSite => {
  if (site) return site;
  // One directory per test process, so two runs cannot overwrite each other;
  // directories of runs that have ended are removed here, since nothing runs
  // after the last test of a bun process to remove its own.
  if (existsSync(scratchRoot))
    for (const name of readdirSync(scratchRoot))
      if (!/^\d+$/u.test(name) || !running(Number(name)))
        rmSync(join(scratchRoot, name), { recursive: true, force: true });
  const scratch = join(scratchRoot, String(process.pid));
  rmSync(scratch, { recursive: true, force: true });
  mkdirSync(scratch, { recursive: true });

  const dist = join(scratch, "dist");
  const ssr = join(scratch, "dist-ssr");
  const vite = join("node_modules", "vite", "bin", "vite.js");
  run(["scripts/buildWallet.mjs"]);
  run([
    vite,
    "build",
    "--outDir",
    dist,
    "--emptyOutDir",
    "--logLevel",
    "error",
  ]);
  run([
    vite,
    "build",
    "--ssr",
    "src/entry-server.tsx",
    "--outDir",
    ssr,
    "--emptyOutDir",
    "--logLevel",
    "error",
  ]);
  run(["scripts/prerender.mjs", "--dist", dist, "--ssr", ssr]);
  run(["scripts/buildServiceWorker.mjs", "--dist", dist]);

  const html = new Map(
    htmlFiles(dist).map((file) => [
      relative(dist, file).split(sep).join("/"),
      readFileSync(file, "utf8"),
    ]),
  );
  site = {
    dist,
    ssr,
    html,
    read: (path) => readFileSync(join(dist, path), "utf8"),
    // Several test files read the build. The next one to ask after a file
    // has removed it builds again rather than reading a deleted directory.
    remove: () => {
      site = undefined;
      rmSync(scratch, { recursive: true, force: true });
    },
  };
  return site;
};

/** The file a route is served from, relative to `dist`. */
export const routeFile = (route: string) =>
  route === "/" ? "index.html" : `${route.replace(/^\/|\/$/gu, "")}/index.html`;

/** Import the server bundle the site was prerendered with. */
export const serverBundle = async (built: BuiltSite) => {
  const entry = join(built.ssr, "entry-server.js");
  if (!existsSync(entry)) throw new Error("The server bundle was not built");
  return (await import(pathToFileURL(entry).href)) as {
    render: (url: string) => Promise<string>;
  };
};
