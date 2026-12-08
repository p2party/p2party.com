import releases from "../../content/releases.json";
import sizes from "../../content/sdk-sizes.json";

const LABELS: Record<string, string> = {
  "rooms/lib/rooms.mjs": "Room module (rooms.mjs)",
  "crypto/lib/libcrypto.wasm": "Cryptography module (libcrypto.wasm)",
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
      <caption
        className={
          sizes.version === releases.sdk.version ? "sr-only" : undefined
        }
      >
        {sizes.version === releases.sdk.version
          ? "Sizes of SDK"
          : "Sizes in the room website’s release candidate"}{" "}
        {sizes.version}
      </caption>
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
      </tbody>
    </table>
  );
}
