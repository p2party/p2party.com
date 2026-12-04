import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";

export async function writeOfflinePage({
  target,
  title,
  body,
  script,
  css,
  wasm = false,
  localMedia = false,
  blobWorkers = false,
}) {
  if (/<\/script/i.test(script) || /<\/style/i.test(css))
    throw Error("Unexpected closing HTML element in offline client");
  const hash = (value) =>
    "'sha512-" + createHash("sha512").update(value).digest("base64") + "'";
  const policy = [
    "default-src 'none'",
    "connect-src 'none'",
    ...(localMedia ? ["media-src blob:"] : []),
    // The SDK starts its HQC worker from a Blob of its own bundled code.
    ...(blobWorkers ? ["worker-src blob:"] : []),
    "base-uri 'none'",
    "form-action 'none'",
    "script-src " + hash(script) + (wasm ? " 'wasm-unsafe-eval'" : ""),
    "style-src " + hash(css),
  ].join("; ");
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><style>${css}</style></head>
<body>${body}<script>${script}</script></body></html>\n`;
  await mkdir(new URL("./", target), { recursive: true });
  await writeFile(target, html);
}
