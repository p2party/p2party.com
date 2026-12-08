import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";

// The room packages share these four typed-array methods. Install only absent
// methods before loading them, including when opening a saved offline room.
function defineIfMissing(
  target: object,
  key: string,
  value: (...args: never[]) => unknown,
) {
  if (!(key in target))
    Object.defineProperty(target, key, {
      value,
      configurable: true,
      writable: true,
    });
}

type Alphabet = "base64" | "base64url";
function urlAlphabet(alphabet: Alphabet = "base64") {
  if (alphabet === "base64url") return true;
  if (alphabet === "base64") return false;
  throw new TypeError("Unknown base64 alphabet");
}

export function installRoomByteEncoding() {
  defineIfMissing(Uint8Array, "fromHex", (value: string) => {
    if (typeof value !== "string")
      throw new TypeError("Expected hexadecimal text");
    try {
      return hexToBytes(value);
    } catch {
      throw new SyntaxError("Invalid hexadecimal text");
    }
  });
  defineIfMissing(Uint8Array.prototype, "toHex", function (this: Uint8Array) {
    return bytesToHex(this);
  });
  defineIfMissing(
    Uint8Array,
    "fromBase64",
    (
      value: string,
      options: NonNullable<Parameters<typeof Uint8Array.fromBase64>[1]> = {},
    ) => {
      if (typeof value !== "string")
        throw new TypeError("Expected base64 text");
      let input = value.replace(/[\t\n\f\r ]/g, "");
      if (urlAlphabet(options.alphabet)) {
        if (/[+/]/.test(input)) throw new SyntaxError("Invalid base64url text");
        input = input.replace(/-/g, "+").replace(/_/g, "/");
      }
      const mode = options.lastChunkHandling ?? "loose";
      if (
        mode !== "loose" &&
        mode !== "strict" &&
        mode !== "stop-before-partial"
      )
        throw new TypeError("Unknown final chunk handling");
      if (!/^[A-Za-z0-9+/]*={0,2}$/.test(input))
        throw new SyntaxError("Invalid base64 text");
      if (mode === "stop-before-partial" && input.length % 4) {
        const tail = input.slice(input.length - (input.length % 4));
        if (tail.includes("=") && !/^[A-Za-z0-9+/]{2}=$/.test(tail))
          throw new SyntaxError("Invalid final base64 chunk");
        input = input.slice(0, input.length - tail.length);
      }
      let decoded: string;
      try {
        decoded = atob(input);
      } catch {
        throw new SyntaxError("Invalid base64 text");
      }
      if (mode === "strict" && btoa(decoded) !== input)
        throw new SyntaxError("Invalid final base64 chunk");
      return Uint8Array.from(decoded, (c) => c.charCodeAt(0));
    },
  );
  defineIfMissing(
    Uint8Array.prototype,
    "toBase64",
    function (
      this: Uint8Array,
      options: NonNullable<Parameters<Uint8Array["toBase64"]>[0]> = {},
    ) {
      const url = urlAlphabet(options.alphabet);
      const parts: string[] = [];
      // A multiple of three keeps padding confined to the last block.
      for (let i = 0; i < this.length; i += 0x6000)
        parts.push(btoa(String.fromCharCode(...this.subarray(i, i + 0x6000))));
      let result = parts.join("");
      if (options.omitPadding) result = result.replace(/=+$/, "");
      return url ? result.replace(/\+/g, "-").replace(/\//g, "_") : result;
    },
  );
}
