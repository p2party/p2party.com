import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { compile } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";
import { chromium, firefox, webkit, expect } from "@playwright/test";

// The real room page, transcript rows, composer, shell and current Tailwind
// CSS. Only the room's session is synthetic: the page gets a RoomView built
// from fixture state, as PeerRoom builds one from its session. That state
// persists in this isolated local browser context, so reload exercises
// component mounting without real data.
const root = new URL("../", import.meta.url);
const out = new URL("../logs/chat-scroll/", import.meta.url);
const options = Object.fromEntries(
  process.argv.slice(2).map((arg) => arg.replace(/^--/, "").split("=")),
);
const label = options.label ?? process.env.CHAT_SCROLL_LABEL ?? "current";
const trace = options.trace ?? process.env.CHAT_SCROLL_TRACE;
const fixture = `
import React from "react";
import {createRoot} from "react-dom/client";
import {BrowserRouter} from "react-router";
import RoomPage from "./src/components/room/RoomPage";
import {PeerMessageRow} from "./src/components/room/PeerMessages";
import {SidebarLayout} from "./src/components/sidebar-layout";
import {roomStatus} from "./src/lib/roomStatus";
import {RoomNotice} from "./src/components/room/RoomNotice";
import {useVisualViewport} from "./src/hooks/useVisualViewport";
const vv = new EventTarget();
let visual = null;
for (const [key, getter] of Object.entries({height:()=>visual?.height??innerHeight,width:()=>innerWidth,offsetTop:()=>visual?.offsetTop??0,offsetLeft:()=>0,pageTop:()=>visual?.offsetTop??0,pageLeft:()=>0,scale:()=>1})) Object.defineProperty(vv,key,{get:getter});
Object.defineProperty(window,"visualViewport",{value:vv,configurable:true});
window.scrollTrace=[];
window.setFixtureViewport = value => {visual=value;vv.dispatchEvent(new Event("resize"));vv.dispatchEvent(new Event("scroll"));};
// A RoomMessage as the room's session keeps it. Yours carry a transfer id, so
// their caption shows delivery as a sent message's does.
function message(id, text, own=false) {
  return {id,from:own?"local-peer":"remote-peer",mine:own,text,time:1700000000000+(Number(id.slice(id.lastIndexOf("-")+1))||0),transferId:own?id:undefined};
}
function room(id) {return {roomId:id,messages:Array.from({length:50},(_,i)=>message("fixture-"+id+"-"+i,"fixture-"+id+"-"+i+" A readable message with wrapping text.",i%2===0))};}
function Fixture() {
  useVisualViewport();
  const [state,setState] = React.useState(()=>JSON.parse(sessionStorage.getItem("fixture-room")??"null")??room("a"));
  const change = update => setState(prev=>typeof update==="function"?update(prev):{...prev,...update});
  React.useEffect(()=>{sessionStorage.setItem("fixture-room",JSON.stringify(state));},[state]);
  window.payloads = Object.fromEntries(state.messages.map(m=>[m.id,m.text]));
  window.fixture = {
    append:(id,text="Arrived after existing history.",own=false)=>change(prev=>({...prev,messages:[...prev.messages,message(id,id+" "+text,own)]})),
    prepend:(id)=>change(prev=>({...prev,messages:[message(id,id+" Earlier message arrived out of order."),...prev.messages]})),
    replaceText:(id,text)=>change(prev=>({...prev,messages:prev.messages.map(m=>m.id===id?{...m,text:id+" "+text}:m)})),
    navigate:id=>change(room(id)),
    notice:text=>change({notice:text}),
    messages:()=>state.messages.map(m=>m.id),
  };
  const sendText = React.useCallback(text=>{
    change(prev=>({...prev,messages:[...prev.messages,message("fixture-sent-"+Date.now(),text,true)]}));
    return true;
  },[]);
  const view = {
    key:state.roomId,
    name:"Your room",
    tabTitle:"Fixture room",
    status:roomStatus(1),
    notices:state.notice && <RoomNotice key={state.notice}>{state.notice}</RoomNotice>,
    leave:()=>{},
    messages:state.messages.map(m=><PeerMessageRow key={m.id} message={m}/>),
    messageCount:state.messages.length,
    messagesLabel:"Messages in this room",
    composer:{canSend:true,allowDraft:true,sendText,sendFiles:()=>{},acceptsDrop:true},
  };
  return <BrowserRouter><SidebarLayout navbar={<span>Fixture room</span>} sidebar={<div>Fixture sidebar</div>}><RoomPage view={view}/></SidebarLayout></BrowserRouter>;
}
createRoot(document.getElementById("root")).render(<Fixture/>);
`;
// With --trace, RoomPage records each pin decision. A needle that no longer
// matches fails the build instead of tracing nothing.
const tracePatch = (source, needle, replacement) => {
  if (!source.includes(needle))
    throw new Error(`trace patch no longer matches RoomPage: ${needle}`);
  return source.replace(needle, replacement);
};
const bundle = await build({
  stdin: { contents: fixture, resolveDir: fileURLToPath(root), loader: "tsx" },
  bundle: true,
  write: false,
  format: "iife",
  jsx: "automatic",
  loader: { ".mp4": "dataurl" },
  // Vite's import.meta.env does not exist in an esbuild bundle.
  define: {
    "process.env.NODE_ENV": '"production"',
    "import.meta.env": "undefined",
  },
  // Nothing on the page reaches the SDK, so nothing is stubbed.
  plugins: trace
    ? [
        {
          name: "trace-room-scroll",
          setup(plugin) {
            plugin.onLoad(
              { filter: /\/src\/components\/room\/RoomPage\.tsx$/ },
              async (args) => {
                let contents = await readFile(args.path, "utf8");
                contents = tracePatch(
                  contents,
                  "const observer = new ResizeObserver(() => {",
                  'const observer = new ResizeObserver(() => { window.scrollTrace.push({kind:"resize",pin:stickToBottomRef.current,previous:observedMessageGeometryRef.current,top:messageList.scrollTop,height:messageList.clientHeight,extent:messageList.scrollHeight});',
                );
                contents = tracePatch(
                  contents,
                  "stickToBottomRef.current = isNearMessageBottom(messageList);",
                  'window.scrollTrace.push({kind:"scroll-intent",pin:stickToBottomRef.current,previous:previousGeometry,current:currentGeometry}); stickToBottomRef.current = isNearMessageBottom(messageList);',
                );
                return { contents, loader: "tsx" };
              },
            );
          },
        },
      ]
    : [],
});
const compiler = await compile(
  await readFile(new URL("src/index.css", root), "utf8"),
  { base: fileURLToPath(new URL("src/", root)), onDependency: () => {} },
);
const scanner = new Scanner({
  sources: [
    { base: fileURLToPath(root), pattern: "src/**/*.{ts,tsx}", negated: false },
  ],
});
const css = compiler.build(scanner.scan());
const html =
  '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,interactive-widget=resizes-content"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script src="/fixture.js" defer></script></body></html>';
const server = createServer((req, res) => {
  const pathname = new URL(req.url, "http://localhost").pathname;
  if (pathname === "/fixture.js") {
    res.setHeader("content-type", "text/javascript");
    res.end(bundle.outputFiles[0].contents);
  } else if (pathname === "/fixture.css") {
    res.setHeader("content-type", "text/css");
    res.end(css);
  } else if (pathname === "/") {
    res.setHeader("content-type", "text/html");
    res.end(html);
  } else res.writeHead(404).end();
});
await mkdir(out, { recursive: true });
await new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(0, "127.0.0.1", resolve);
});
const report = {
  started: new Date().toISOString(),
  label,
  sourceSha512: {},
  cases: [],
};
for (const file of [
  "src/components/room/RoomPage.tsx",
  "src/pages/chatScroll.ts",
  "src/components/room/MessageRow.tsx",
  "src/components/room/PeerMessages.tsx",
  "src/components/MessageInput/RoomComposer.tsx",
  "src/components/sidebar-layout.tsx",
  "src/hooks/useVisualViewport.ts",
])
  report.sourceSha512[file] = createHash("sha512")
    .update(await readFile(new URL(file, root)))
    .digest("hex");
const settle = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => setTimeout(resolve, 80)),
        ),
      ),
  );
const geometry = (page) =>
  page.getByRole("log").evaluate((log) => {
    const r = log.getBoundingClientRect();
    const vv = window.visualViewport;
    const visibleTop = Math.max(r.top, vv.offsetTop);
    const visibleBottom = Math.min(r.bottom, vv.offsetTop + vv.height);
    const input = document.querySelector('textarea[aria-label="Message"]');
    const composer = input.closest(".chat-composer");
    const inputBounds = input.getBoundingClientRect();
    const composerBounds = composer.getBoundingClientRect();
    const composerStyle = getComputedStyle(composer);
    const rows = [...log.firstElementChild.children].map((element) => {
      const b = element.getBoundingClientRect();
      return {
        id: element.textContent.match(/fixture-[a-z]+-\d+/)?.[0] ?? "unknown",
        top: b.top - r.top,
        bottom: b.bottom - r.top,
        height: b.height,
        visible: b.bottom > visibleTop && b.top < visibleBottom,
      };
    });
    return {
      height: log.clientHeight,
      top: r.top,
      bottom: r.bottom,
      scrollTop: log.scrollTop,
      scrollHeight: log.scrollHeight,
      gap: log.scrollHeight - log.clientHeight - log.scrollTop,
      anchor: rows.find((row) => row.visible),
      last: rows.at(-1),
      visible: rows.filter((row) => row.visible),
      count: rows.length,
      documentWidth: document.documentElement.scrollWidth,
      windowWidth: innerWidth,
      documentScroll: scrollY,
      visualViewport: { height: vv.height, top: vv.offsetTop },
      composer: {
        top: composerBounds.top,
        bottom: composerBounds.bottom,
        height: composerBounds.height,
        paddingBottom: parseFloat(composerStyle.paddingBottom),
        marginBottom: parseFloat(composerStyle.marginBottom),
        inputHeight: inputBounds.height,
      },
      keyboardBottomGap: vv.offsetTop + vv.height - composerBounds.bottom,
    };
  });
const assertBottom = async (page) => {
  await settle(page);
  const g = await geometry(page);
  assert(g.height >= 48, `message viewport collapsed to ${g.height}px`);
  assert(g.gap < 3, `latest message is ${g.gap}px below live edge`);
  assert(g.last.visible, "last message is clipped out of the message viewport");
  assert(g.visible.length > 0, "no visible messages");
  assert(
    g.composer.bottom <= g.visualViewport.top + g.visualViewport.height + 1,
    "composer is below the visible keyboard boundary",
  );
  assert(
    g.top >= g.visualViewport.top - 1,
    "message list is above the panned visual viewport",
  );
  assert(
    g.composer.marginBottom === 0,
    "composer accumulated a keyboard spacer",
  );
  return g;
};
const scrollUp = async (page) => {
  await page.getByRole("log").hover();
  let g;
  for (let step = 0; step < 4; step++) {
    await page.mouse.wheel(0, -1000);
    await settle(page);
    g = await geometry(page);
    if (g.gap > 200) break;
  }
  assert(g.gap > 200, "reader did not leave live edge");
  return g;
};
let browser;
try {
  for (const [browserName, browserType] of Object.entries({
    chromium,
    firefox,
    webkit,
  })) {
    if (
      (options.browser ?? process.env.CHAT_SCROLL_BROWSER) &&
      (options.browser ?? process.env.CHAT_SCROLL_BROWSER) !== browserName
    )
      continue;
    browser = await browserType.launch({ headless: true });
    for (const [width, height] of [
      [320, 640],
      [360, 740],
      [390, 844],
      [430, 932],
      [768, 1024],
      [1024, 768],
      [1440, 900],
      [740, 320],
    ]) {
      if (
        (options.width ?? process.env.CHAT_SCROLL_WIDTH) &&
        width !== Number(options.width ?? process.env.CHAT_SCROLL_WIDTH)
      )
        continue;
      const context = await browser.newContext({
        viewport: { width, height },
        hasTouch: width <= 430,
      });
      const page = await context.newPage();
      page.setDefaultTimeout(5000);
      const pageErrors = [];
      page.on("pageerror", (error) => pageErrors.push(error.message));
      const run = async (name, fn) => {
        if (options.case && options.case !== name) return;
        try {
          const detail = await fn();
          report.cases.push({
            browser: browserName,
            width,
            height,
            name,
            pass: true,
            detail,
          });
        } catch (error) {
          report.cases.push({
            browser: browserName,
            width,
            height,
            name,
            pass: false,
            error: error.message,
            geometry: await geometry(page).catch(() => null),
            trace: trace
              ? await page.evaluate(() => window.scrollTrace)
              : undefined,
          });
          await page.screenshot({
            path: fileURLToPath(
              new URL(`${label}-${browserName}-${width}-${name}.png`, out),
            ),
          });
        }
      };
      await page.goto(`http://127.0.0.1:${server.address().port}`);
      await expect(
        page.getByRole("textbox", { name: "Message", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("fixture-a-49 A readable message with wrapping text.", {
          exact: true,
        }),
      ).toHaveCount(1);
      await run("notice-keeps-transcript-still", async () => {
        await page.evaluate(() => {
          const log = document.querySelector('[role="log"]');
          const row = log.firstElementChild.lastElementChild;
          const box = () => [
            log.getBoundingClientRect().top,
            log.clientHeight,
            log.scrollTop,
            row.getBoundingClientRect().top,
          ];
          const initial = box();
          window.noticeTracking = { moved: false, replaced: false, frames: 0 };
          const watch = () => {
            const result = window.noticeTracking;
            result.frames++;
            result.replaced ||= !row.isConnected;
            result.moved ||= box().some(
              (value, i) => Math.abs(initial[i] - value) > 1,
            );
            window.noticeFrame = requestAnimationFrame(watch);
          };
          watch();
          window.fixture.notice("Hosting transferred automatically to you");
        });
        const notice = page.getByText(
          "Hosting transferred automatically to you",
          { exact: true },
        );
        await notice.waitFor();
        await notice.waitFor({ state: "hidden", timeout: 12_000 });
        const sample = await page.evaluate(() => {
          cancelAnimationFrame(window.noticeFrame);
          return window.noticeTracking;
        });
        assert(
          sample.frames > 2 && !sample.moved && !sample.replaced,
          JSON.stringify(sample),
        );
        await page.evaluate(() =>
          window.fixture.notice("A new room notification"),
        );
        await page
          .getByRole("button", { name: "Dismiss room notification" })
          .click();
        await expect(
          page.getByText("A new room notification", { exact: true }),
        ).toHaveCount(0);
        return sample;
      });
      await run("initial", async () => {
        const g = await assertBottom(page);
        assert(g.documentWidth <= width, "horizontal document overflow");
        if ([320, 390].includes(width))
          await page.screenshot({
            path: fileURLToPath(
              new URL(`${label}-${browserName}-${width}-closed.png`, out),
            ),
          });
        return g;
      });
      await run("arrival-bottom", async () => {
        await page.evaluate(() => window.fixture.append("fixture-arrival-50"));
        return assertBottom(page);
      });
      await run("async-body-growth", async () => {
        await page.evaluate(() =>
          window.fixture.replaceText(
            "fixture-arrival-50",
            "Longer text wraps as its async read completes. ".repeat(10),
          ),
        );
        return assertBottom(page);
      });
      await run("reader-arrival", async () => {
        const before = await scrollUp(page);
        await page.evaluate(() => window.fixture.append("fixture-arrival-51"));
        await settle(page);
        const after = await geometry(page);
        assert.equal(after.anchor.id, before.anchor.id);
        assert(
          Math.abs(after.anchor.top - before.anchor.top) < 3,
          "arrival moved reading position",
        );
        return { before: before.anchor, after: after.anchor };
      });
      await run("reader-out-of-order", async () => {
        const before = await geometry(page);
        await page.evaluate(() => window.fixture.prepend("fixture-older-0"));
        await settle(page);
        const after = await geometry(page);
        assert.equal(after.anchor.id, before.anchor.id);
        assert(
          Math.abs(after.anchor.top - before.anchor.top) < 3,
          "older insertion moved reading position",
        );
        return { before: before.anchor, after: after.anchor };
      });
      await run("room-navigation", async () => {
        await page.evaluate(() => window.fixture.navigate("b"));
        return assertBottom(page);
      });
      await run("reload", async () => {
        await page.reload();
        await expect(
          page.getByText(
            "fixture-b-49 A readable message with wrapping text.",
            { exact: true },
          ),
        ).toHaveCount(1);
        return assertBottom(page);
      });
      await run("keyboard-open-pan-close", async () => {
        const full = await assertBottom(page);
        for (const visual of [
          { height: Math.min(height - 100, 360), offsetTop: 0 },
          { height: Math.min(height - 100, 320), offsetTop: 40 },
          null,
        ]) {
          await page.evaluate((v) => window.setFixtureViewport(v), visual);
          await assertBottom(page);
        }
        return { full };
      });
      await run("composer-grow-shrink", async () => {
        const input = page.getByRole("textbox", {
          name: "Message",
          exact: true,
        });
        await input.fill(
          Array.from({ length: 18 }, (_, i) => `Line ${i}`).join("\n"),
        );
        const grown = await assertBottom(page);
        await input.fill("");
        const shrunk = await assertBottom(page);
        return { grown, shrunk };
      });
      await run("reader-keyboard", async () => {
        const before = await scrollUp(page);
        await page.evaluate(
          (h) =>
            window.setFixtureViewport({
              height: Math.min(h - 100, 360),
              offsetTop: 0,
            }),
          height,
        );
        await settle(page);
        const after = await geometry(page);
        assert(after.height >= 48, "keyboard collapsed message viewport");
        assert.equal(after.anchor.id, before.anchor.id);
        assert(
          Math.abs(after.anchor.top - before.anchor.top) < 3,
          "keyboard moved reading position",
        );
        await page.evaluate(() => window.setFixtureViewport(null));
        return { before: before.anchor, after: after.anchor };
      });
      await run("send-while-reading", async () => {
        const input = page.getByRole("textbox", {
          name: "Message",
          exact: true,
        });
        await input.fill("fixture-sent-123 Sent while reading history.");
        if (width <= 430)
          await page.getByRole("button", { name: "Send message" }).click();
        else await input.press("Enter");
        return assertBottom(page);
      });
      await run("keyboard-animation", async () => {
        const samples = [];
        const input = page.getByRole("textbox", {
          name: "Message",
          exact: true,
        });
        await input.fill(
          Array.from({ length: 18 }, (_, i) => `Line ${i}`).join("\n"),
        );
        await assertBottom(page);
        try {
          const target = Math.min(height - 100, 300);
          for (let step = 1; step <= 12; step++) {
            const progress = step <= 6 ? step / 6 : (12 - step) / 6;
            const visual = {
              height: height - (height - target) * progress,
              offsetTop: 35 * progress,
            };
            await page.evaluate(
              (value) => window.setFixtureViewport(value),
              visual,
            );
            await page.evaluate(
              () =>
                new Promise((resolve) =>
                  requestAnimationFrame(() => requestAnimationFrame(resolve)),
                ),
            );
            const g = await geometry(page);
            assert(g.height >= 48, `animation step ${step} collapsed history`);
            assert(
              g.composer.bottom <= visual.height + visual.offsetTop + 1,
              `animation step ${step} overshot keyboard boundary`,
            );
            assert(
              g.gap < 3,
              `animation step ${step} left live edge by ${g.gap}px`,
            );
            assert(g.last.visible, `animation step ${step} hid last message`);
            samples.push({
              step,
              height: g.height,
              gap: g.gap,
              composerBottom: g.composer.bottom,
              visualBottom: visual.height + visual.offsetTop,
            });
          }
          return samples;
        } finally {
          await input.fill("");
          await page.evaluate(() => window.setFixtureViewport(null));
          await settle(page);
        }
      });
      await run("keyboard-long-draft", async () => {
        const input = page.getByRole("textbox", {
          name: "Message",
          exact: true,
        });
        try {
          await page.evaluate(
            (h) =>
              window.setFixtureViewport({
                height: Math.min(h - 100, 300),
                offsetTop: 35,
              }),
            height,
          );
          await input.fill(
            Array.from({ length: 18 }, (_, i) => `Line ${i}`).join("\n"),
          );
          const result = await assertBottom(page);
          assert(
            result.composer.paddingBottom <= (width < 640 ? 6 : 12),
            "mobile composer retains excessive bottom padding",
          );
          return result;
        } finally {
          await input.fill("");
          await page.evaluate(() => window.setFixtureViewport(null));
          await settle(page);
        }
      });
      await run("reader-width-reflow", async () => {
        const before = await scrollUp(page);
        try {
          await page.setViewportSize({
            width: width === 320 ? 430 : 320,
            height,
          });
          await settle(page);
          const after = await geometry(page);
          assert.equal(
            after.anchor.id,
            before.anchor.id,
            "width reflow changed the visible message",
          );
          assert(
            Math.abs(after.anchor.top - before.anchor.top) < 3,
            "width reflow moved reading position",
          );
          return { before: before.anchor, after: after.anchor };
        } finally {
          await page.setViewportSize({ width, height });
          await settle(page);
        }
      });
      await run("width-reflow", async () => {
        await page.getByRole("log").evaluate((log) => {
          log.scrollTop = log.scrollHeight;
        });
        await settle(page);
        await page.setViewportSize({
          width: width === 320 ? 430 : 320,
          height,
        });
        const g = await assertBottom(page);
        await page.setViewportSize({ width, height });
        return g;
      });
      if (width <= 430)
        await run("iphone-safe-area-keyboard-draft", async () => {
          const input = page.getByRole("textbox", {
            name: "Message",
            exact: true,
          });
          try {
            await page.evaluate(() => {
              document.documentElement.style.setProperty(
                "--safe-area-inset-top",
                "47px",
              );
              document.documentElement.style.setProperty(
                "--safe-area-inset-bottom",
                "34px",
              );
              window.setFixtureViewport({ height: 300, offsetTop: 35 });
            });
            await input.fill("First line");
            await input.press("Enter");
            assert.equal(await input.inputValue(), "First line\n");
            await input.press("Enter");
            await input.press("x");
            const first = await input.evaluate((el) => {
              const style = getComputedStyle(el);
              return (
                (el.clientHeight -
                  parseFloat(style.paddingTop) -
                  parseFloat(style.paddingBottom)) /
                parseFloat(style.lineHeight)
              );
            });
            assert(
              first >= 2.95,
              "Three lines should be visible above the phone keyboard",
            );
            await input.fill("Long wrapped draft ".repeat(24));
            const overflow = await input.evaluate(
              (el) =>
                el.hasAttribute("data-multiline") &&
                el.scrollHeight > el.clientHeight &&
                getComputedStyle(el).overflowY === "auto",
            );
            assert(
              overflow,
              "Long wrapped text scrolls inside the expanded input",
            );
            await input.fill(
              Array.from({ length: 18 }, (_, i) => `Line ${i}`).join("\n"),
            );
            await input.press("End");
            await input.press("x");
            await settle(page);
            assert(
              await input.evaluate(
                (el) => el.scrollTop + el.clientHeight >= el.scrollHeight - 2,
              ),
              "The last line stays visible while typing at the end of a long draft",
            );
            const result = await assertBottom(page);
            if ([320, 390].includes(width))
              await page.screenshot({
                path: fileURLToPath(
                  new URL(
                    `${label}-${browserName}-${width}-keyboard-safe-area.png`,
                    out,
                  ),
                ),
              });
            assert(
              result.keyboardBottomGap <= 1,
              "home indicator inset remains as padding above the keyboard",
            );
            await input.fill("Short draft");
            const oneLine = await geometry(page);
            assert(
              oneLine.composer.height <= 64,
              "keep a single-line draft and Send in one row above the keyboard",
            );
            return result;
          } finally {
            await input.fill("");
            await page.evaluate(() => {
              document.documentElement.style.removeProperty(
                "--safe-area-inset-top",
              );
              document.documentElement.style.removeProperty(
                "--safe-area-inset-bottom",
              );
              window.setFixtureViewport(null);
            });
          }
        });
      await run("focus-history", async () => {
        const log = page.getByRole("log");
        await log.focus();
        // Safari's Tab skips buttons and links unless the visitor turns that
        // on; Option-Tab reaches them.
        await page.keyboard.press(browserName === "webkit" ? "Alt+Tab" : "Tab");
        await settle(page);
        const focused = await log.evaluate((element) => {
          const active = document.activeElement;
          const a = active.getBoundingClientRect();
          const b = element.getBoundingClientRect();
          return {
            inside: element.contains(active),
            visible: a.bottom > b.top && a.top < b.bottom,
            top: a.top,
            bottom: a.bottom,
            listTop: b.top,
            listBottom: b.bottom,
          };
        });
        assert(focused.inside, "Tab did not enter a message control");
        assert(
          focused.visible,
          "focused message control is clipped out of history",
        );
        return focused;
      });
      await run("find-history", async () => {
        const log = page.getByRole("log");
        await log.focus();
        await page.keyboard.press("End");
        await settle(page);
        await page.waitForTimeout(300);
        const result = await page.evaluate(() => {
          const id = window.fixture.messages()[0];
          const text = window.payloads[id];
          // Start a fresh document search. Gecko's window.find otherwise
          // inherits the collapsed caret that the preceding End key left.
          const selection = window.getSelection();
          if (selection?.isCollapsed) selection.removeAllRanges();
          return { text, found: window.find(text, false, false, true) };
        });
        assert(result.found, "browser Find failed to locate older message");
        // Chromium's window.find selects the match without revealing an
        // overflow ancestor in this headless fixture. Reveal that selected
        // range explicitly, as a browser/assistive navigation action would.
        await page.evaluate(() => {
          const selection = window.getSelection();
          if (!selection?.rangeCount)
            throw new Error("Find did not select a range");
          selection
            .getRangeAt(0)
            .startContainer.parentElement.scrollIntoView({ block: "center" });
        });
        await settle(page);
        const row = await page
          .getByText(result.text, { exact: true })
          .boundingBox();
        const rect = await log.boundingBox();
        assert(
          row.y + row.height > rect.y && row.y < rect.y + rect.height,
          "browser Find match was repinned out of view",
        );
        await page.evaluate(() => window.getSelection()?.removeAllRanges());
        return { row, viewport: rect };
      });
      report.cases.push({
        browser: browserName,
        width,
        height,
        name: "page-errors",
        pass: pageErrors.length === 0,
        pageErrors,
      });
      await context.close();
    }
    await browser.close();
    browser = undefined;
  }
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
  await writeFile(
    new URL(`${label}.json`, out),
    JSON.stringify(report, null, 2) + "\n",
  );
}
const failed = report.cases.filter((test) => !test.pass);
console.log(
  JSON.stringify(
    {
      label,
      passed: report.cases.length - failed.length,
      total: report.cases.length,
      failures: failed.map(({ browser, width, height, name, error }) => ({
        browser,
        width,
        height,
        name,
        error,
      })),
    },
    null,
    2,
  ),
);
process.exitCode = failed.length ? 1 : 0;
