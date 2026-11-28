import sizes from "../../content/sdk-sizes.json";

const LABELS: Record<string, string> = {
  "lib/index.min.js": "Script-tag bundle (p2party.min.js on the CDN)",
  "lib/libcrypto.wasm": "Cryptography module (libcrypto.wasm)",
};

const kib = (bytes: number) =>
  `${Math.round(bytes / 1024).toLocaleString("en")} KiB`;

/**
 * Compressed sizes vary by a few hundred bytes with the zlib build that made
 * them, so they are shown to the nearest 10 KiB, which such a difference
 * cannot move.
 */
const aboutKib = (bytes: number) =>
  `about ${String(Math.round(bytes / 10_240) * 10)} KiB`;

/**
 * Sizes measured from the vendored release archive by scripts/sdkSizes.mjs;
 * a test fails when src/content/sdk-sizes.json no longer matches it: raw
 * sizes exactly, compressed sizes within the script's tolerance.
 */
export function SdkSizes() {
  return (
    <table>
      <caption className='sr-only'>Sizes of SDK {sizes.version}</caption>
      <thead>
        <tr>
          <th scope='col'>File</th>
          <th scope='col'>Size</th>
          <th scope='col'>Compressed with gzip</th>
        </tr>
      </thead>
      <tbody>
        {sizes.files.map((file) => (
          <tr key={file.path}>
            <td>{LABELS[file.path] ?? file.path}</td>
            <td>
              {kib(file.bytes)} ({file.bytes.toLocaleString("en")} bytes)
            </td>
            <td>{aboutKib(file.gzip)}</td>
          </tr>
        ))}
        <tr>
          <td>Release archive (.tgz)</td>
          <td>
            {kib(sizes.archive)} ({sizes.archive.toLocaleString("en")} bytes)
          </td>
          <td>Already compressed</td>
        </tr>
      </tbody>
    </table>
  );
}
