import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import discovery from "../vendor/blind-rendezvous/provenance.json";

/**
 * public/vendor/ is copied into every build and uploaded. A directory there
 * that no source file loads is an old SDK build still being published, so
 * each one must be named by the source.
 */
const root = join(import.meta.dir, "..");

const files = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? files(join(directory, entry.name))
      : [join(directory, entry.name)],
  );

test("every vendored directory is loaded by the site's source", () => {
  let source = files(join(root, "src"))
    .filter((file) => /\.(?:ts|tsx|css|json|md)$/u.test(file))
    .map((file) => readFileSync(file, "utf8"))
    .join("\n");
  // The discovery module fetches the WASM its provenance names.
  if (
    source.includes(
      'import("../../vendor/blind-rendezvous/provenance.json")',
    ) &&
    source.includes("fetch(wasmPath, { integrity: wasmIntegrity })")
  )
    source += "\n" + discovery.wasmPath;
  const vendored = readdirSync(join(root, "public", "vendor"), {
    withFileTypes: true,
  })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  expect(vendored.length).toBeGreaterThan(0);
  expect(
    vendored.filter((name) => !source.includes(`/vendor/${name}/`)),
  ).toEqual([]);
});
