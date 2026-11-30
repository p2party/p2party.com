// Moving between routes, from the real route table, router and links, with
// pages whose code arrives when the test says so, in headless Chromium:
//
//   node e2e/route-loading.mjs
//
// It checks that
// - following a link to a room route whose code is still on its way leaves
//   the page it was on mounted and visible, and shows the room route once its
//   code has arrived; the same between two room routes;
// - pointing at, focusing or touching a link fetches each chunk of the route
//   it names once, however often the intent is repeated, and nothing for a
//   route whose chunks the page already has;
// - an idle page fetches the likeliest next routes' chunks only on a
//   connection that is not metered and not asking to save data.
//
// No server but the fixture's own, on a loopback port the system picks; every
// other request is aborted.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright";

const root = new URL("../", import.meta.url);

// The pages are stand-ins whose code "arrives" when window.release(name) is
// called; the route table, the frame, the router and the links are the site's.
const fixture = `
import React, {lazy} from "react";
import {createRoot} from "react-dom/client";
import {BrowserRouter, Outlet} from "react-router";
import {AppRoutes} from "./src/routes";
import {Link} from "./src/components/link";
import {scheduleLikelyRoutes} from "./src/lib/routePrefetch";
const waiting = {};
window.release = (name) => waiting[name]?.();
window.mounted = {};
const page = (name, body) => lazy(() => new Promise((resolve) => {
  waiting[name] = () => resolve({default: body});
}));
const Mounted = ({name, children}) => {
  React.useEffect(() => { window.mounted[name] = (window.mounted[name] ?? 0) + 1;
    return () => { window.mounted[name] -= 1; }; }, [name]);
  return children;
};
const Home = () => <Mounted name="Home"><main><h1>Home page</h1>
  <Link href="/rooms/">Rooms from home</Link> <Link href="/protocol/">Protocol from home</Link></main></Mounted>;
const pages = {
  Home,
  Rooms: page("Rooms", () => <Mounted name="Rooms"><main><h1>Rooms page</h1><Link href="/r/">A room</Link></main></Mounted>),
  Chat: page("Chat", () => <Mounted name="Chat"><main><h1>Chat page</h1></main></Mounted>),
  Guide: page("Guide", () => <main><h1>Guide page</h1></main>),
  ChatLayout: () => <div><Outlet/></div>,
  RoomProviders: ({children}) => children,
};
for (const name of ["TOS","Privacy","SessionLab","BlindChat","Explorer","Blog","BlogPost","NotFound"])
  pages[name] = page(name, () => <main><h1>{name}</h1></main>);
createRoot(document.getElementById("root")).render(<BrowserRouter><AppRoutes pages={pages}/></BrowserRouter>);
if (window.idleCase) scheduleLikelyRoutes(window.location.pathname);
`;

const bundle = await build({
  stdin: { contents: fixture, resolveDir: fileURLToPath(root), loader: "tsx" },
  bundle: true,
  write: false,
  format: "iife",
  jsx: "automatic",
  define: {
    "process.env.NODE_ENV": '"production"',
    "import.meta.env": "undefined",
  },
  logLevel: "error",
  plugins: [
    {
      // The registry's loaders import every page; the fixture supplies its
      // own pages and never calls them.
      name: "registry-pages-unbundled",
      setup(plugin) {
        plugin.onResolve({ filter: /.*/ }, (args) =>
          args.kind === "dynamic-import" &&
          args.importer.endsWith("/src/pages/registry.ts")
            ? { path: args.path, external: true }
            : undefined,
        );
      },
    },
  ],
});

// The chunk map a prerendered page carries: two chunks for each room page,
// one shared, and one for the guides.
const chunkMap = {
  RoomProviders: ["/assets/providers.js", "/assets/sdk.js"],
  ChatLayout: ["/assets/layout.js", "/assets/sdk.js"],
  Rooms: ["/assets/rooms.js"],
  Chat: ["/assets/chat.js"],
  Guide: ["/assets/guide.js"],
  Home: ["/assets/home.js"],
};
const html = `<!doctype html><html><head><meta charset="utf-8"><title>Route fixture</title>
<script type="application/json" id="p2party-route-chunks">${JSON.stringify(chunkMap)}</script>
<link rel="modulepreload" crossorigin href="/assets/home.js">
</head><body><div id="root"></div><script src="/fixture.js"></script></body></html>`;

const requests = [];
const server = createServer((request, response) => {
  const path = new URL(request.url, "http://x").pathname;
  if (path === "/fixture.js") {
    response.setHeader("content-type", "text/javascript");
    response.end(bundle.outputFiles[0].contents);
    return;
  }
  if (path.startsWith("/assets/")) {
    requests.push(path);
    response.setHeader("content-type", "text/javascript");
    response.end("export {};");
    return;
  }
  response.setHeader("content-type", "text/html");
  response.end(html);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
assert(port > 5000, "the fixture listens above port 5000");
const origin = `http://127.0.0.1:${port}`;

const browser = await chromium.launch({ headless: true });
const report = { cases: {}, passed: false };
const open = async (path, init = {}, options = {}) => {
  const context = await browser.newContext(options);
  await context.route(
    (url) => url.origin !== origin,
    (route) => route.abort(),
  );
  const tab = await context.newPage();
  const errors = [];
  tab.on("pageerror", (error) => errors.push(error.message));
  await tab.addInitScript((values) => Object.assign(window, values), init);
  requests.length = 0;
  await tab.goto(origin + path);
  await tab.getByRole("heading", { level: 1 }).first().waitFor();
  return { context, tab, errors };
};
const heading = (tab) =>
  tab.evaluate(() => document.querySelector("h1")?.textContent ?? "");
const counts = () =>
  requests.reduce(
    (all, path) => ({ ...all, [path]: (all[path] ?? 0) + 1 }),
    {},
  );

try {
  // 1. Home -> Rooms while the rooms page's code is on its way.
  {
    const { context, tab, errors } = await open("/");
    await tab.getByRole("link", { name: "Rooms from home" }).click();
    await tab.waitForURL(/\/rooms\/$/u);
    await tab.waitForTimeout(400);
    const during = {
      heading: await heading(tab),
      homeMounted: await tab.evaluate(() => window.mounted.Home),
      text: (await tab.locator("#root").innerText()).length,
    };
    await tab.evaluate(() => window.release("Rooms"));
    await tab.getByRole("heading", { name: "Rooms page" }).waitFor();
    const after = {
      heading: await heading(tab),
      homeMounted: await tab.evaluate(() => window.mounted.Home),
    };
    // 2. Rooms -> a room, between two room routes.
    await tab.getByRole("link", { name: "A room" }).click();
    await tab.waitForURL(/\/r\/$/u);
    await tab.waitForTimeout(400);
    const between = {
      heading: await heading(tab),
      roomsMounted: await tab.evaluate(() => window.mounted.Rooms),
    };
    await tab.evaluate(() => window.release("Chat"));
    await tab.getByRole("heading", { name: "Chat page" }).waitFor();
    report.cases.staysMounted = { during, after, between, errors };
    assert.deepEqual(
      { ...during, text: during.text > 40 },
      { heading: "Home page", homeMounted: 1, text: true },
      "the page stays while the next route's code loads",
    );
    assert.deepEqual(after, { heading: "Rooms page", homeMounted: 0 });
    assert.deepEqual(between, { heading: "Rooms page", roomsMounted: 1 });
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 3. Intent: each chunk of the named route once, however often.
  {
    const { context, tab, errors } = await open("/", {}, { hasTouch: true });
    const link = tab.getByRole("link", { name: "Rooms from home" });
    // What the page loaded for itself (its own modulepreload) is not intent.
    await tab.waitForTimeout(300);
    requests.length = 0;
    await link.hover();
    await tab.mouse.move(0, 0);
    await link.hover();
    await link.focus();
    await link.dispatchEvent("touchstart");
    await tab.waitForTimeout(500);
    const afterRooms = counts();
    // Home's own chunk is already in the page: pointing at the header's link
    // home fetches nothing.
    requests.length = 0;
    await tab.locator('header a[href="/"]').first().hover();
    await tab.getByRole("link", { name: "Protocol from home" }).hover();
    await tab.waitForTimeout(500);
    const afterGuide = counts();
    report.cases.intent = { afterRooms, afterGuide, errors };
    assert.deepEqual(afterRooms, {
      "/assets/providers.js": 1,
      "/assets/sdk.js": 1,
      "/assets/layout.js": 1,
      "/assets/rooms.js": 1,
    });
    assert.deepEqual(afterGuide, { "/assets/guide.js": 1 });
    assert.equal(
      await tab.evaluate(() => window.mounted.Home),
      1,
      "intent alone does not navigate",
    );
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 4. Idle: the likeliest next routes, only when the connection allows.
  {
    const connection = (value) =>
      `Object.defineProperty(navigator, "connection", { value: ${value}, configurable: true });`;
    const idle = async (label, value) => {
      const context = await browser.newContext();
      await context.route(
        (url) => url.origin !== origin,
        (route) => route.abort(),
      );
      const tab = await context.newPage();
      await tab.addInitScript(connection(value));
      await tab.addInitScript(() => {
        window.idleCase = true;
      });
      requests.length = 0;
      await tab.goto(origin + "/");
      await tab.getByRole("heading", { name: "Home page" }).waitFor();
      await tab.waitForTimeout(3500);
      // The page's own modulepreload is the page loading, not idle fetching.
      const { "/assets/home.js": own, ...seen } = counts();
      assert.equal(own, 1, "the page's own chunk, once");
      await context.close();
      return [label, seen];
    };
    const cases = Object.fromEntries([
      await idle("wifi", '{ type: "wifi", saveData: false }'),
      await idle(
        "unknown type, 4g",
        '{ effectiveType: "4g", saveData: false }',
      ),
      await idle("save data", '{ type: "wifi", saveData: true }'),
      await idle("cellular", '{ type: "cellular", saveData: false }'),
      await idle("no information", "undefined"),
    ]);
    report.cases.idle = cases;
    const likely = {
      "/assets/providers.js": 1,
      "/assets/sdk.js": 1,
      "/assets/layout.js": 1,
      "/assets/rooms.js": 1,
      "/assets/chat.js": 1,
      "/assets/guide.js": 1,
    };
    assert.deepEqual(cases.wifi, likely);
    assert.deepEqual(cases["unknown type, 4g"], likely);
    assert.deepEqual(cases["save data"], {});
    assert.deepEqual(cases.cellular, {});
    assert.deepEqual(cases["no information"], {});
  }

  report.passed = true;
} finally {
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
  server.close();
}
