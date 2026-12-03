// bun --no-env-file tests/groupReloadFiles.browser.mjs
import { webkit, chromium } from "playwright";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const entry = await Bun.build({
  entrypoints: [join(import.meta.dir, "../src/lib/groupReload.ts")],
  target: "browser",
  format: "esm",
  define: { "process.env": '{"NODE_ENV":"production"}' },
});
if (!entry.success)
  throw new Error("Could not bundle the group storage module");
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(req) {
    return new URL(req.url).pathname === "/vault.js"
      ? new Response(entry.outputs[0], {
          headers: { "content-type": "text/javascript" },
        })
      : new Response("<!doctype html><title>Group file fixture</title>", {
          headers: { "content-type": "text/html" },
        });
  },
});
try {
  for (const [engine, browser] of [
    ["webkit", webkit],
    ["chromium", chromium],
  ])
    for (const mode of ["private", "persistent"]) {
      const dir = await mkdtemp(join(tmpdir(), "group-vault-profile-"));
      const ephemeral = mode === "private" ? await browser.launch() : undefined;
      const context = ephemeral
        ? await ephemeral.newContext()
        : await browser.launchPersistentContext(dir);
      try {
        const page = await context.newPage();
        await page.goto(server.url.origin);
        await page.evaluate(async (profile) => {
          const { GroupReload } = await import("/vault.js");
          const key = (n) => crypto.getRandomValues(new Uint8Array(n));
          const cert = await RTCPeerConnection.generateCertificate({
            name: "ECDSA",
            namedCurve: "P-256",
          });
          const vault = await GroupReload.create(
            {
              ed25519PublicKey: key(32),
              ed25519SecretKey: key(64),
              x25519PublicKey: key(32),
              x25519SecretKey: key(32),
              x25519CrossSignature: key(64),
            },
            cert,
          );
          const data = new Uint8Array(1000000);
          for (let n = 0; n < data.length; n++) data[n] = n % 239;
          const file = new File([data], "group-fixture.bin", {
            lastModified: 1700000000000,
            type: "application/octet-stream",
          });
          await vault.saveFile(["outgoing", "source", "fixture"], file, [
            ["outgoing", "state"],
            { id: "fixture" },
          ]);
          await vault.append({
            id: 1,
            sender: "fixture",
            text: "",
            mine: true,
            attachment: { file, mimeType: file.type },
          });
          // Existing vaults keep the File inside the chat row.
          if (profile === "persistent")
            await vault.put(["chat", 2], {
              id: 2,
              sender: "fixture",
              text: "",
              mine: true,
              attachment: { file, mimeType: file.type },
            });
          if (
            !vault.handoff({
              state: {},
              discovery: "exchange",
              recovery: false,
              lookup: false,
              inviterOnly: false,
              namedRoom: false,
            })
          )
            throw Error("reload handoff was not saved");
          vault.close(true);
        }, mode);
        await page.reload();
        const result = await page.evaluate(async () => {
          const { GroupReload, takeGroupHandoff } = await import("/vault.js");
          const handoff = takeGroupHandoff();
          if (!handoff) throw Error("No saved handoff after refresh");
          const { vault } = await GroupReload.restore(handoff);
          const chats = await vault.messages();
          const source = await vault.readFile([
            "outgoing",
            "source",
            "fixture",
          ]);
          const verify = async (file) => {
            const data = new Uint8Array(await file.arrayBuffer());
            return (
              data.length === 1000000 &&
              data.every((v, n) => v === n % 239) &&
              file.name === "group-fixture.bin" &&
              file.type === "application/octet-stream" &&
              file.lastModified === 1700000000000
            );
          };
          const good = await Promise.all([
            verify(source),
            ...chats.map((chat) => verify(chat.attachment.file)),
          ]);
          await vault.drop("outgoing");
          const gone =
            (await vault.get(["outgoing", "source", "fixture"])) === undefined;
          vault.close();
          return { good, gone };
        });
        assert.deepEqual(result, {
          good: mode === "persistent" ? [true, true, true] : [true, true],
          gone: true,
        });
        console.log(
          engine,
          mode,
          "pass: source and chat after refresh, bytes/metadata and removal",
        );
      } finally {
        await context.close();
        await ephemeral?.close();
        await rm(dir, { recursive: true, force: true });
      }
    }
} finally {
  await server.stop(true);
}
