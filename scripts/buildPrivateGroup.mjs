import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import {
  SELF_HOSTED_WASM_PATH,
  SELF_HOSTED_WASM_INTEGRITY,
} from "../src/protocol/wasm.ts";
import { writeOfflinePage } from "./writeOfflinePage.mjs";

// Use the very same dialogs, transport, cryptographic module and stylesheet
// as the site. The saved client only changes how the WASM bytes are loaded.
const dir = new URL("../", import.meta.url);
const wasm = await readFile(new URL("public" + SELF_HOSTED_WASM_PATH, dir));
if (
  "sha384-" + createHash("sha384").update(wasm).digest("base64") !==
  SELF_HOSTED_WASM_INTEGRITY
)
  throw Error(
    "The group client's embedded WASM differs from the SDK integrity pin",
  );
const loader = fileURLToPath(new URL("src/protocol/wasm", dir));
const scriptEntry = fileURLToPath(
  new URL("src/offline/private-group.tsx", dir),
);
const result = await build({
  entryPoints: [scriptEntry],
  bundle: true,
  minify: true,
  write: false,
  format: "iife",
  legalComments: "none",
  target: "es2022",
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [
    {
      name: "embedded-session-wasm",
      setup(builder) {
        builder.onResolve({ filter: /\/wasm(?:\.ts)?$/ }, (args) => {
          if (
            resolve(args.resolveDir, args.path).replace(/\.ts$/, "") === loader
          )
            return { path: "session", namespace: "embedded-wasm" };
        });
        builder.onLoad(
          { filter: /^session$/, namespace: "embedded-wasm" },
          () => ({
            contents: `let bytes;
          export function loadSessionWasmBinary() {
            bytes ??= Uint8Array.from(atob("${wasm.toString("base64")}"), c => c.charCodeAt(0)).buffer;
            return Promise.resolve(bytes);
          }`,
          }),
        );
      },
    },
  ],
});
const manifest = JSON.parse(
  await readFile(new URL("dist/.vite/manifest.json", dir), "utf8"),
);
const styles = await Promise.all(
  manifest["index.html"].css.map((file) =>
    readFile(new URL("dist/" + file, dir), "utf8"),
  ),
);
const css = styles.join("\n");
if (!css || /\burl\s*\(|@import\s/i.test(css))
  throw Error("The offline group stylesheet must be self-contained");
await writeOfflinePage({
  target: new URL("dist/downloads/private-group.html", dir),
  title: "Offline private group · p2party",
  body: '<div id="group"></div><noscript>Enable JavaScript in this file to host or join a private group.</noscript>',
  script: result.outputFiles[0].text
    .trim()
    .replace(/<\/script/gi, "<\\/script"),
  css,
  wasm: true,
});

// V2 groups need their original protocol and certificate checks. Preserve the
// exact standalone release so active invitations can still be used locally.
const v2 = gunzipSync(
  await readFile(new URL("vendor/private-group-v2.html.gz", dir)),
  { maxOutputLength: 947790 },
);
if (
  createHash("sha256").update(v2).digest("hex") !==
  "1fb30107e39b06c6eea84c2e4e6fbbd45e6677291dc14b3f30b73654be19a248"
)
  throw Error(
    "The archived private group client does not match the published v2 release.",
  );
await writeFile(new URL("dist/downloads/private-group-v2.html", dir), v2);
