// The room view and the rooms list, rendered from their real components with
// a controlled room and SDK, in headless Chromium:
//
//   node e2e/room-wiring.mjs
//
// It checks that the room uses what tells a visitor about the connection, and
// the rooms list what tells them about a room's last message:
// - a room whose server refuses or never answers says so within five seconds,
//   says when it tries next, offers "Try now" (which starts an attempt), tries
//   again by itself, and clears when the connection succeeds;
// - the tab's title counts people as the room's menus do, alone and with one
//   other person;
// - a sender whose key was saved and one whose key was not: the sender menu
//   and the Verify dialog opened from it each say which of the two it is;
// - the rooms list shows a stored text message's words, a file as
//   "File: <name>", "No messages yet" for an empty room, and nothing for a
//   room whose last message the SDK cannot read in this page.
//
// No signaling server, database or network: the fixture serves its own page
// on a loopback port the system picks, and every other request is aborted.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright";

const root = new URL("../", import.meta.url);
const fixture = `
import React from "react";
import {createRoot} from "react-dom/client";
import {Provider} from "react-redux";
import {BrowserRouter} from "react-router";
import ChatPage from "./src/pages/chat";
import RoomsPage from "./src/pages/rooms";
import {RoomContext} from "./src/hooks/useRoom";
// The fixture's server is one this browser was told about, as a joined
// room's would be; otherwise the room waits on its join dialog.
localStorage.setItem("namedRoomServerConsent.v2", JSON.stringify(["wss://fixture.invalid/ws"]));
const roomPolicy = {version:2,messageSuite:"mlkem1024-hqc5-v510-v1",revision:0,wireVersion:4,authMode:"nopin",pqMode:"hybrid-mlkem1024",rendezvousMode:"legacy-signaling",coverMode:"immediate",coverCadenceMs:0,coverLanes:0,coverFramesPerCell:0,coverDurationEpochs:0};
// One state object: a selector given a new one on every read never settles.
const state = {keyPair:{peerId:"local-peer",publicKey:"11".repeat(32)}};
const store = {getState:()=>state,subscribe:()=>()=>{},dispatch:()=>{}};
window.calls = {connect:0, disconnect:0};
function Room() {
  const [signaling, setSignaling] = React.useState(window.initialSignaling);
  window.signaling = update => setSignaling(previous => ({...previous, ...update}));
  // Who else is here, when a case sets it: the roster and who is reachable.
  const [people, setPeople] = React.useState(window.initialPeople ?? null);
  window.people = setPeople;
  const value = {
    roomUrl:"fixture-room", roomId:"fixture-room-id", roomPolicy,
    signalingServerUrl:"wss://fixture.invalid/ws",
    signalingServerConnectionState:signaling,
    peers:people?people.peers:[{peerId:"remote-peer"}],
    reachablePeers:people?people.reachable:signaling.isVerified?[{peerId:"remote-peer"}]:[],
    channels:window.fixtureTransfer?["main"]:[], messages:window.fixtureMessages ?? [], selectedChannel:"main", handshakeStatusByPeer:{},
    // How a started attempt behaves: "refuse" ends it at once, "hang" never.
    connectToSignalingServer:async()=>{
      window.calls.connect++;
      window.signaling({isEstablishingConnection:true});
      if (window.attemptMode==="refuse") setTimeout(()=>window.signaling({isEstablishingConnection:false}),200);
    },
    disconnectFromSignalingServer:async()=>{window.calls.disconnect++;window.signaling({isEstablishingConnection:false});},
    disconnectFromRoom:async()=>{},
    sendMessage:()=>{
      if(!window.fixtureTransfer) throw new Error("unexpected send");
      const done = new Promise((resolve,reject)=>{window.failSend=()=>reject(new Error("No delivery receipt"));});
      return {transferId:"outbound-fixture", done, cancel:async()=>{window.cancelCalls=(window.cancelCalls??0)+1;throw new Error("storage unavailable");}};
    },
  };
  return <RoomContext.Provider value={value}><ChatPage/></RoomContext.Provider>;
}
const stored = [
  {roomId:"text0000-room", lastMessageMerkleRoot:"root-text", messageCount:2},
  {roomId:"file0000-room", lastMessageMerkleRoot:"root-file", messageCount:1},
  {roomId:"empty000-room", lastMessageMerkleRoot:"", messageCount:0},
  {roomId:"unread00-room", lastMessageMerkleRoot:"root-unread", messageCount:3},
].map((room, index) => ({...room, roomUrl:String(index).repeat(64), roomPolicy:new ArrayBuffer(32), createdAt:0, updatedAt:Date.now()}));
function Rooms() {
  const value = {getAllPastRooms:async()=>stored, identityBackupIsAvailable:()=>false};
  return <RoomContext.Provider value={value}><RoomsPage/></RoomContext.Provider>;
}
createRoot(document.getElementById("root")).render(
  <Provider store={store}><BrowserRouter>{location.pathname.startsWith("/rooms") ? <Rooms/> : <Room/>}</BrowserRouter></Provider>
);
`;

const bundle = await build({
  stdin: { contents: fixture, resolveDir: fileURLToPath(root), loader: "tsx" },
  bundle: true,
  write: false,
  format: "iife",
  jsx: "automatic",
  // Vite's import.meta.env does not exist in an esbuild bundle.
  define: {
    "process.env.NODE_ENV": '"production"',
    "import.meta.env": "undefined",
  },
  logLevel: "error",
  plugins: [
    {
      name: "controlled-room",
      setup(plugin) {
        // This fixture renders rooms only. Navigation intent is exercised on
        // the built site, where Vite provides its article and route manifests.
        plugin.onResolve({ filter: /\/routePrefetch$/ }, () => ({
          path: "navigation",
          namespace: "fixture",
        }));
        plugin.onLoad({ filter: /^navigation$/, namespace: "fixture" }, () => ({
          contents:
            "export const linkPath=(href)=>href; export const prefetchRoute=()=>0; export const scheduleLikelyRoutes=()=>()=>{};",
        }));
        plugin.onResolve({ filter: /(?:^|\/)useRoom$/ }, () => ({
          path: "room",
          namespace: "fixture",
        }));
        plugin.onResolve({ filter: /(?:^|\/)sdk$/ }, () => ({
          path: "sdk",
          namespace: "fixture",
        }));
        plugin.onLoad({ filter: /^room$/, namespace: "fixture" }, () => ({
          contents:
            'import {createContext,useContext} from "react";export const RoomContext=createContext(null);export const useRoom=()=>useContext(RoomContext);',
          loader: "js",
          resolveDir: fileURLToPath(root),
        }));
        // What readMessage answers: a text, a file, and, for a room that is
        // not loaded in the page, the SDK's own placeholder. A room alone
        // builds its invitation link from a fixed capability.
        plugin.onLoad({ filter: /^sdk$/, namespace: "fixture" }, () => ({
          contents: `const reads={
  "root-text":{message:"the latest words in this room",size:29,filename:"",category:"Text",extension:"txt",percentage:100,mimeType:"text/plain"},
  "root-file":{message:"",size:2048,filename:"report.pdf",category:"Document",extension:"pdf",percentage:100,mimeType:"application/pdf"},
  "root-saved":{message:"from a saved key",size:16,filename:"",category:"Text",extension:"txt",percentage:100,mimeType:"text/plain"},
  "root-unsaved":{message:"from a key not saved",size:20,filename:"",category:"Text",extension:"txt",percentage:100,mimeType:"text/plain"},
};
const placeholder={message:"No message",percentage:0,size:0,filename:"",mimeType:"text/plain",extension:"",category:"Text"};
export default {normalizeRoomCapability:value=>value,decodeRoomCapability:()=>new Uint8Array(32),encodeRoomInviteFragment:()=>"v5."+"A".repeat(43),decodeRoomPolicyV2:()=>(${"{"}version:2,messageSuite:"mlkem1024-hqc5-v510-v1",revision:0,wireVersion:4,authMode:"nopin",pqMode:"hybrid-mlkem1024",rendezvousMode:"legacy-signaling",coverMode:"immediate",coverCadenceMs:0,coverLanes:0,coverFramesPerCell:0,coverDurationEpochs:0${"}"}),WIRE_CHUNK_FRAME_LEN:65490,MAX_CHUNK_SIZE:61912,MessageCategory:{Text:"Text"},keyPairSelector:state=>state.keyPair,roomSelector:()=>window.fixtureRooms??[],store:{getState:()=>({})},readMessage:async root=>reads[root]??placeholder,getRoomStats:async()=>{throw new Error("no stats in this fixture")},getPeerAddressBookEntry:async key=>window.savedContacts?.[key],getPeerIsBlacklisted:async()=>false,listPendingMessages:async()=>[],cancelPendingMessage:async()=>{},getTransferAcks:()=>[]};`,
          loader: "js",
        }));
      },
    },
  ],
});

const page = `<!doctype html><html><head><meta charset="utf-8"><title>Room fixture</title></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>`;
const server = createServer((request, response) => {
  if (new URL(request.url, "http://x").pathname === "/fixture.js") {
    response.setHeader("content-type", "text/javascript");
    response.end(bundle.outputFiles[0].contents);
    return;
  }
  response.setHeader("content-type", "text/html");
  response.end(page);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
assert(port > 5000, "the fixture listens above port 5000");
const origin = `http://127.0.0.1:${port}`;

const report = { cases: {}, passed: false };
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext();
await context.route(
  (url) => url.origin !== origin,
  (route) => route.abort(),
);

/**
 * A room page whose connection starts as `initial`; `mode` shapes attempts;
 * `people`, when given, is the roster and who of it is reachable.
 */
const openRoom = async (initial, mode, people = null, extra = {}) => {
  const tab = await context.newPage();
  const errors = [];
  tab.on("pageerror", (error) => errors.push(error.message));
  await tab.addInitScript(
    ({ initial, mode, people, extra }) => {
      window.initialSignaling = initial;
      window.attemptMode = mode;
      window.initialPeople = people;
      Object.assign(window, extra);
    },
    { initial, mode, people, extra },
  );
  await tab.goto(`${origin}/r/`);
  return { tab, errors };
};
const notice = (tab) =>
  tab.getByRole("heading", { name: "Can’t reach the server", exact: true });
const nextTry = async (tab) =>
  Number(
    /Next try in (\d+) s\./u.exec(await tab.locator("body").innerText())?.[1],
  );
const calls = (tab) => tab.evaluate(() => ({ ...window.calls }));

try {
  // A server that refuses: every attempt ends at once.
  {
    const { tab, errors } = await openRoom(
      {
        isConnected: false,
        isEstablishingConnection: false,
        isVerified: false,
      },
      "refuse",
    );
    const started = Date.now();
    await notice(tab).waitFor({ timeout: 5000 });
    const shownAfter = Date.now() - started;
    const seconds = await nextTry(tab);
    // A refused attempt is counted at once: the wait is the short retry, not
    // the 10 s a hanging attempt gets.
    assert(
      seconds >= 1 && seconds <= 4,
      `the notice says when the next try is (${String(seconds)} s)`,
    );
    const tryNow = tab.getByRole("button", { name: "Try now", exact: true });
    assert(await tryNow.isVisible(), "the notice offers Try now");
    const before = await calls(tab);
    assert(before.connect >= 1, "the room tried again by itself");
    await tryNow.click();
    await tab.waitForFunction(
      (count) => window.calls.connect > count,
      before.connect,
      { timeout: 2000 },
    );
    await tab.evaluate(() =>
      window.signaling({
        isConnected: true,
        isVerified: true,
        isEstablishingConnection: false,
      }),
    );
    await notice(tab).waitFor({ state: "detached", timeout: 2000 });
    assert.deepEqual(errors, []);
    report.cases.refused = {
      passed: true,
      shownAfterMs: shownAfter,
      nextTrySeconds: seconds,
      connectCallsBeforeTryNow: before.connect,
    };
    await tab.close();
  }

  // A server that never answers: the attempt hangs until the room restarts it.
  {
    const { tab, errors } = await openRoom(
      { isConnected: false, isEstablishingConnection: true, isVerified: false },
      "hang",
    );
    const started = Date.now();
    await notice(tab).waitFor({ timeout: 5000 });
    const shownAfter = Date.now() - started;
    const seconds = await nextTry(tab);
    assert(seconds >= 1 && seconds <= 10, "the notice counts to the restart");
    await tab.waitForFunction(
      () => window.calls.disconnect >= 1 && window.calls.connect >= 1,
      null,
      { timeout: 12_000 },
    );
    const restartedAfter = Date.now() - started;
    await tab.evaluate(() =>
      window.signaling({
        isConnected: true,
        isVerified: true,
        isEstablishingConnection: false,
      }),
    );
    await notice(tab).waitFor({ state: "detached", timeout: 2000 });
    assert.deepEqual(errors, []);
    report.cases.silent = {
      passed: true,
      shownAfterMs: shownAfter,
      nextTrySeconds: seconds,
      restartedAfterMs: restartedAfter,
    };
    await tab.close();
  }

  // The tab's title: alone, then with one other person.
  {
    const { tab, errors } = await openRoom(
      { isConnected: true, isEstablishingConnection: false, isVerified: true },
      "refuse",
      { peers: [], reachable: [] },
    );
    const titled = (previous) =>
      tab.waitForFunction((was) => document.title !== was, previous, {
        timeout: 5000,
      });
    await titled("Room fixture");
    const alone = await tab.title();
    const other = { peerId: "remote-peer" };
    await tab.evaluate(
      (other) => window.people({ peers: [other], reachable: [other] }),
      other,
    );
    await titled(alone);
    const withOne = await tab.title();
    assert.deepEqual(
      { alone, withOne },
      {
        alone: "Room · Only you · p2party",
        withOne: "Room · You and 1 other · p2party",
      },
    );
    assert.deepEqual(errors, []);
    report.cases.title = { passed: true, alone, withOne };
    await tab.close();
  }

  // Item 12: a saved key and an unsaved one, in the sender menu and in the
  // Verify dialog opened from it. The contact is looked up by the key the
  // sender presents; both senders are authenticated in the room.
  {
    const senders = {
      saved: { peerId: "alice-peer-0001", peerPublicKey: "aa".repeat(32) },
      unsaved: { peerId: "bob-peer-0002", peerPublicKey: "bb".repeat(32) },
    };
    const message = ({ peerId, peerPublicKey }, root, index) => ({
      merkleRootHex: root,
      sha512Hex: root,
      fromPeerId: peerId,
      fromPeerPublicKey: peerPublicKey,
      channelLabel: "main",
      timestamp: 1_700_000_000_000 + index,
      totalSize: 16,
      savedSize: 16,
      totalChunks: 1,
      chunksCreated: 1,
      chunksReceivedReal: 1,
      chunksReceivedTotal: 1,
    });
    const peers = Object.values(senders);
    const { tab, errors } = await openRoom(
      { isConnected: true, isEstablishingConnection: false, isVerified: true },
      "refuse",
      { peers, reachable: peers },
      {
        fixtureMessages: [
          message(senders.saved, "root-saved", 0),
          message(senders.unsaved, "root-unsaved", 1),
        ],
        fixtureRooms: [
          {
            url: "fixture-room",
            id: "fixture-room-id",
            peers,
            handshakeStatusByPeer: Object.fromEntries(
              peers.map(({ peerId, peerPublicKey }) => [
                peerId,
                { status: "authenticated", peerPublicKey },
              ]),
            ),
          },
        ],
        savedContacts: {
          [senders.saved.peerPublicKey]: {
            username: "Alice",
            peerId: senders.saved.peerId,
            peerPublicKey: senders.saved.peerPublicKey,
          },
        },
      },
    );
    const NOTE = /^This person is shown as /u;
    const notes = async (name) => {
      await tab
        .getByRole("button", { name: `About ${name}`, exact: true })
        .click();
      const menu = tab.getByRole("menu");
      await menu.waitFor();
      const inMenu = await menu.getByText(NOTE).textContent();
      await menu.getByRole("menuitem", { name: "Verify identity" }).click();
      const dialog = tab.getByRole("dialog");
      await dialog.waitFor();
      const inDialog = await dialog.getByText(NOTE).textContent();
      const title = await dialog.getByRole("heading").first().textContent();
      await tab.keyboard.press("Escape");
      await dialog.waitFor({ state: "detached" });
      return { inMenu, inDialog, title };
    };
    const saved = await notes("Alice");
    const unsaved = await notes("unknown peer bob-peer");
    const SAVED =
      "This person is shown as Alice because they present the key you saved under that name.";
    const UNSAVED =
      "This person is shown as unknown because they present a key you have not saved.";
    assert.deepEqual(
      { saved, unsaved },
      {
        saved: { inMenu: SAVED, inDialog: SAVED, title: "Verify Alice" },
        unsaved: {
          inMenu: UNSAVED,
          inDialog: UNSAVED,
          title: "Verify unknown peer bob-peer",
        },
      },
    );
    assert.deepEqual(errors, []);
    report.cases.identityNotes = { passed: true, saved, unsaved };
    await tab.close();
  }

  // The actual send, rejected cancel and settlement handlers in ChatPage.
  {
    const mine = {
      merkleRootHex: "root-text",
      sha512Hex: "root-text",
      fromPeerId: "local-peer",
      fromPeerPublicKey: "11".repeat(32),
      transferId: "outbound-fixture",
      channelLabel: "main",
      timestamp: 1700000000000,
      totalSize: 29,
      savedSize: 0,
      totalChunks: 1,
      chunksCreated: 1,
    };
    const peers = [{ peerId: "remote", peerPublicKey: "aa".repeat(32) }];
    const { tab, errors } = await openRoom(
      { isConnected: true, isEstablishingConnection: false, isVerified: true },
      "refuse",
      { peers, reachable: peers },
      { fixtureTransfer: true, fixtureMessages: [mine] },
    );
    await tab
      .getByRole("textbox", { name: "Message", exact: true })
      .fill("local transfer");
    await tab.getByRole("button", { name: "Send message" }).click();
    const cancel = tab.getByRole("button", { name: /cancel/i }).last();
    await cancel.click();
    await tab.getByText("Could not cancel", { exact: true }).waitFor();
    assert.equal(await tab.evaluate(() => window.cancelCalls), 1);
    await tab.evaluate(() => window.failSend());
    await tab
      .getByText("No delivery receipt", { exact: true })
      .first()
      .waitFor();
    assert.equal(await cancel.count(), 0);
    await tab.reload();
    await tab.getByText("Not delivered", { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    report.cases.failedTransfer = { passed: true };
    await tab.close();
  }

  // The rooms list from stored rooms.
  {
    const tab = await context.newPage();
    const errors = [];
    tab.on("pageerror", (error) => errors.push(error.message));
    await tab.goto(`${origin}/rooms/`);
    await tab.locator("li").nth(3).waitFor();
    await tab.waitForFunction(
      () => document.body.innerText.includes("the latest words in this room"),
      null,
      { timeout: 5000 },
    );
    const previews = Object.fromEntries(
      await tab
        .locator("li")
        .evaluateAll((rows) =>
          rows.map((row) => [
            row.textContent.match(/(text|file|empty|unread)0+/u)?.[1] ?? "?",
            row.querySelector("p")?.textContent ?? null,
          ]),
        ),
    );
    assert.deepEqual(previews, {
      text: "the latest words in this room",
      file: "File: report.pdf",
      empty: "No messages yet",
      unread: "",
    });
    assert.deepEqual(errors, []);
    report.cases.roomsList = { passed: true, previews };
    await tab.close();
  }
  report.passed = true;
} finally {
  await mkdir(new URL("logs/room-wiring/", root), { recursive: true });
  await writeFile(
    new URL("logs/room-wiring/result.json", root),
    JSON.stringify(report, null, 2),
  );
  await browser.close();
  server.close();
}
console.log(JSON.stringify(report, null, 2));
