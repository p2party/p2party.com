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
// Opening a same-origin child may copy sessionStorage, but must never supply
// the parent’s certified seat. Check two room claims coexisting in one tab.
async function navigationClaims(page, origin) {
  const links = ["A", "B"].map(
    (name) => "#p2party-group-blind-v3.fixture-" + name,
  );
  for (const fragment of links) {
    await page.goto(origin + "/room-" + fragment.slice(-1));
    await page.evaluate(async (fragment) => {
      const { GroupReload } = await import("/vault.js");
      const key = (n) => crypto.getRandomValues(new Uint8Array(n));
      const vault = await GroupReload.create(
        {
          ed25519PublicKey: key(32),
          ed25519SecretKey: key(64),
          x25519PublicKey: key(32),
          x25519SecretKey: key(32),
          x25519CrossSignature: key(64),
        },
        await RTCPeerConnection.generateCertificate({
          name: "ECDSA",
          namedCurve: "P-256",
        }),
      );
      await vault.put(["room-marker"], fragment);
      if (
        !vault.handoff({
          state: {
            version: 5,
            introduction: { link: "https://p2party.com/" + fragment },
          },
          discovery: "blind",
          recovery: true,
          lookup: false,
          inviterOnly: false,
          namedRoom: false,
        })
      )
        throw Error("handoff unavailable");
      vault.close(true);
    }, fragment);
  }
  await page.goto(origin + "/unrelated");
  const childPromise = page.waitForEvent("popup");
  await page.evaluate((fragment) => {
    window.open("/" + fragment, "_blank");
  }, links[0]);
  const child = await childPromise;
  await child.waitForLoadState();
  assert.equal(
    await child.evaluate(async () => {
      const { takeGroupHandoff } = await import("/vault.js");
      if (!sessionStorage.getItem("p2party.groupReload.v3"))
        throw Error("the child did not receive copied storage");
      return !!takeGroupHandoff();
    }),
    false,
  );
  await child.close();
  await page.goto(origin + "/#p2party-group-blind-v3.unfamiliar");
  assert.equal(
    await page.evaluate(
      async () => !!(await import("/vault.js")).takeGroupHandoff(),
    ),
    false,
  );
  for (const fragment of links.reverse()) {
    await page.goto(origin + "/" + fragment);
    const result = await page.evaluate(async () => {
      const { takeGroupHandoff, GroupReload } = await import("/vault.js");
      const claim = takeGroupHandoff();
      if (!claim || takeGroupHandoff())
        throw Error("this exact invitation must have one claim");
      const copies = await Promise.allSettled([
        GroupReload.restore(claim),
        GroupReload.restore(structuredClone(claim)),
      ]);
      const successes = copies.filter((r) => r.status === "fulfilled");
      if (successes.length !== 1)
        throw Error("a copied claim restored two voters");
      const vault = successes[0].value.vault;
      const marker = await vault.get(["room-marker"]);
      vault.close();
      return marker;
    });
    assert.equal(result, fragment);
  }
}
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
              state: { version: 5 },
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
        await navigationClaims(page, server.url.origin);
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
