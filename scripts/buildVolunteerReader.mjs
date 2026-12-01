import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { writeOfflinePage } from "./writeOfflinePage.mjs";

const scriptEntry = new URL(
  "../src/offline/volunteer-reader.ts",
  import.meta.url,
);
const target = new URL(
  "../dist/downloads/volunteer-invitation.html",
  import.meta.url,
);
const bundle = await build({
  entryPoints: [fileURLToPath(scriptEntry)],
  bundle: true,
  write: false,
  minify: true,
  legalComments: "none",
  format: "iife",
  target: "es2022",
});
const script = bundle.outputFiles[0].text.trim();
const css = `
*{box-sizing:border-box}body{margin:0;color:#101014;background:#faf9f7;font:17px/1.5 system-ui,sans-serif}
header{background:#101014;color:white;border-bottom:3px solid #ed6126;padding:.65rem max(1.25rem,calc((100vw - 42rem)/2));font-size:1.55rem;font-weight:850;letter-spacing:-.05em}
main{max-width:45rem;margin:clamp(1.75rem,7vw,5rem) auto;padding:0 1.25rem 3rem}
h1,h2{line-height:1.1;letter-spacing:-.045em}h1{font-size:clamp(2rem,7vw,3.8rem);margin:0}h2{font-size:1.4rem}
label,dt{font-weight:700}textarea,button{font:inherit;border:2px solid #17171b;border-radius:0}
textarea{display:block;width:100%;margin:.4rem 0 .8rem;padding:.65rem;resize:vertical;overflow-wrap:anywhere}
button{font-weight:750;background:#ef652d;color:#101014;box-shadow:3px 3px #101014;padding:.55rem 1rem;cursor:pointer}
:focus-visible{outline:3px solid #9a3300;outline-offset:3px}
section{margin-top:2rem;border-top:2px solid #17171b}section:has(h2:empty){border:0}
dl{line-height:1.5}dd{margin:0 0 .5rem}noscript{display:block;margin:1rem 0}
`.trim();
const body = `<header>p2party</header><main><h1>Read a volunteer invitation offline</h1>
<p>Open this saved file on your device. Paste the invitation to see when a volunteer offered to help two people connect and how much signaling data they agreed to carry.</p>
<noscript>Enable JavaScript in this file to read the invitation on your device.</noscript>
<label for="invitation">Private invitation link or code</label>
<textarea id="invitation" rows="2" spellcheck="false" autocorrect="off" autocomplete="off" autocapitalize="off"></textarea>
<button id="review" type="button">Read invitation</button>
<section aria-live="polite"><h2 id="title"></h2><p id="status"></p>
<dl id="details" hidden><dt>Offered at</dt><dd id="offered"></dd><dt>Expires at</dt><dd id="expires"></dd><dt>Forwarding limit</dt><dd id="budget"></dd></dl>
</section></main>`;
await writeOfflinePage({
  target,
  body,
  title: "Offline volunteer invitation reader · p2party",
  script,
  css,
});
