import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium } from "playwright";

// Mount the actual call controls; no signaling server or capture device is needed.
const bundle = await build({
  stdin: {
    contents: `
      export { createElement } from "react";
      export { createRoot } from "react-dom/client";
      export { RoomCallPlayers } from "./src/components/room/RoomCall";
    `,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  format: "iife",
  globalName: "callUI",
  define: { "process.env.NODE_ENV": '"production"' },
  loader: { ".mp4": "dataurl" },
  jsx: "automatic",
});
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent('<main id="root"></main>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(() => {
    const listeners = new Set(),
      accepted = new Set();
    const counts = { audio: 0, video: 0 };
    let captures = 0,
      state = {
        audio: false,
        video: false,
        pending: [],
        streams: [],
        sendingTo: counts,
        playingFor: counts,
        offers: [
          { peer: "a", kind: "audio" },
          { peer: "a", kind: "video" },
          { peer: "b", kind: "video" },
        ],
      };
    const refresh = () => {
      state = { ...state };
      for (const listener of listeners) listener();
    };
    const session = {
      snapshot: () => state,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      receiving: () => true,
      listening: (kind, peer) => accepted.has(`${peer}/${kind}`),
      setListening(kind, peer, on) {
        if (on) accepted.add(`${peer}/${kind}`);
        else accepted.delete(`${peer}/${kind}`);
        refresh();
      },
      setEnabled: async () => {
        captures++;
      },
      setPlaying() {},
      bindPlayback() {},
      voiceLevel() {},
      declined: () => false,
    };
    window.readConsent = () => ({ accepted: [...accepted].sort(), captures });
    window.shareAudio = (on) => {
      state.audio = on;
      refresh();
    };
    const members = ["self", "a", "b"].map((id) => ({
      id,
      name: id,
      you: id === "self",
    }));
    window.callUI.createRoot(document.querySelector("#root")).render(
      window.callUI.createElement(window.callUI.RoomCallPlayers, {
        session,
        members,
        report: () => {},
      }),
    );
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const consent = () => page.evaluate(() => window.readConsent());
  await button("Watch · a").waitFor();
  assert.deepEqual(await consent(), { accepted: [], captures: 0 });
  await button("Watch · a").click();
  await button("Stop watching · a").waitFor();
  assert.deepEqual(await consent(), { accepted: ["a/video"], captures: 0 });
  await page.evaluate(() => window.shareAudio(true));
  await page.getByLabel("Microphone on", { exact: true }).waitFor();
  assert.deepEqual(await consent(), { accepted: ["a/video"], captures: 0 });
  await page.evaluate(() => window.shareAudio(false));
  await button("Listen · a").waitFor();
  await button("Auto-accept new peers (off)").click();
  await button("Stop listening · a").waitFor();
  await button("Stop watching · b").waitFor();
  assert.deepEqual(await consent(), {
    accepted: ["a/audio", "a/video", "b/video"],
    captures: 0,
  });
  await button("Stop watching · a").click();
  await button("Watch · a").waitFor();
  assert.deepEqual(await consent(), {
    accepted: ["a/audio", "b/video"],
    captures: 0,
  });
  console.log(
    "One click accepted only a/video; explicit auto-accept included the other offers; manual stop held. No capture started.",
  );
} finally {
  await browser.close();
}
