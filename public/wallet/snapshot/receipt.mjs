// Public receipt metadata for the explorer and the download worker. The wallet
// separately verifies ownership, signatures, and the complete unspent set.
const chain =
  "0x09a0ffa8e6af6aeb11d26671c6c76648965d60509cc3b7a1a4b454b6ec73c760";
const genesis =
  "0x6bd2366c1034c93827cb1a79118f3cd18d403a35865e4baed5f2d3b3f6adab21";
export const testnet1Protocol = Object.freeze({
  chainId: chain,
  genesisHash: genesis,
  activationHeight: "0x4",
  directSpendHeight: "0x4",
  rulesDigest:
    "0x8da203c0ec75da7f6279683f2449abe69affd8b4634855ec217d0a12989fef66fe8e38fac7930fd1942a49c3e95479ba41661da2962fb9a49b6802e80a322b1d",
});
const widths = [null, [1952, 3309], [48, 16224]];
const lengths = new Set(
  widths
    .slice(1)
    .flatMap(([key, sig]) =>
      [244, 212, 259].map((fixed) => 2 + 2 * (fixed + key + sig)),
    ),
);
const byteHex = Array.from({ length: 256 }, (_, i) =>
  i.toString(16).padStart(2, "0"),
);
export const hexBytes = (a) =>
  "0x" + (a.toHex ? a.toHex() : Array.from(a, (n) => byteHex[n]).join(""));
export function wireBytes(text) {
  if (
    typeof text !== "string" ||
    !lengths.has(text.length) ||
    !/^0x[0-9a-f]+$/.test(text)
  )
    throw new Error("Invalid native wire");
  const body = text.slice(2);
  if (Uint8Array.fromHex) return Uint8Array.fromHex(body);
  const out = new Uint8Array(body.length / 2);
  const nibble = (c) => (c >= 97 ? c - 87 : c - 48);
  for (let i = 0; i < out.length; i++)
    out[i] =
      nibble(body.charCodeAt(2 * i)) * 16 + nibble(body.charCodeAt(2 * i + 1));
  return out;
}
const digest = async (data) =>
  new Uint8Array(await crypto.subtle.digest("SHA-512", data));
const labels = new Map();
async function hash(tag, ...fields) {
  let header = labels.get(tag);
  if (!header) {
    header = Uint8Array.of(tag.length, ...new TextEncoder().encode(tag));
    labels.set(tag, header);
  }
  const out = new Uint8Array(
    fields.reduce((n, f) => n + f.length, header.length),
  );
  out.set(header);
  let at = header.length;
  for (const f of fields) {
    out.set(f, at);
    at += f.length;
  }
  return digest(out);
}
export async function publicReceipt(r, height) {
  const fail = () => {
    throw new Error("Receipt and native signed bytes disagree");
  };
  if (!r || r.height !== "0x" + height.toString(16)) fail();
  const w = wireBytes(r.wire),
    view = new DataView(w.buffer, w.byteOffset, w.byteLength);
  const legacy = w[0] === 1,
    claim = !legacy && w[1] === 67;
  const inputAt = legacy ? 34 : claim ? 75 : 56,
    suite = w[legacy ? 114 : inputAt + 64],
    widthsForSuite = widths[suite];
  if (!widthsForSuite) fail();
  const [key, sig] = widthsForSuite,
    chainAt = legacy ? 2 : claim ? 3 : 4;
  const end = (legacy ? 244 : claim ? 212 : 185) + key,
    bodyEnd = legacy || claim ? end : end + 74;
  if (
    w.length !== bodyEnd + sig ||
    hexBytes(w.subarray(chainAt, chainAt + 32)) !== chain ||
    hexBytes(w.subarray(inputAt, inputAt + 64)) !== r.inputId
  )
    fail();
  let dest, suiteOut, weight, expiry;
  if (legacy) {
    if (w[1] !== 1 || height >= 4n) fail();
    dest = hexBytes(w.subarray(116, 180));
    suiteOut = w[115];
    weight = view.getBigUint64(98);
    expiry = view.getBigUint64(106);
  } else {
    if (height < 4n || w[0] !== 80 || w[2] !== 2) fail();
    if (claim) {
      if (
        hexBytes(w.subarray(35, 67)) !== genesis ||
        view.getBigUint64(67) !== 4n
      )
        fail();
      dest = hexBytes(
        await hash(
          "p2party/ledger/v2/owner",
          w.subarray(3, 35),
          w.subarray(139, 140),
          w.subarray(148, 212),
          await digest(w.subarray(212, end)),
        ),
      );
      suiteOut = suite;
      weight = view.getBigUint64(140);
      expiry = 0n;
    } else {
      if (
        w[1] !== 76 ||
        w[3] !== 1 ||
        view.getBigUint64(44) !== 0n ||
        view.getUint32(52) !== 0x01010000 ||
        w[end] !== 1
      )
        fail();
      const time = view.getBigUint64(36);
      if (
        time % 1000n ||
        time < height * 1000n ||
        time - height * 1000n > 86400000n
      )
        fail();
      dest = hexBytes(w.subarray(end + 2, end + 66));
      suiteOut = w[end + 1];
      weight = view.getBigUint64(end + 66);
      expiry = time / 1000n;
    }
    if (weight !== 1n) fail();
  }
  if (!widths[suiteOut] || (expiry !== 0n && height > expiry)) fail();
  const id = await hash(
    legacy
      ? "move/id"
      : claim
        ? "p2party/ledger/v2/claim-id"
        : "p2party/ledger/v2/move-id",
    legacy ? w : w.subarray(0, bodyEnd),
  );
  const output = await hash(
    legacy ? "unit/id" : "p2party/ledger/v2/output-id",
    id,
    new Uint8Array(legacy ? 4 : 2),
  );
  if (hexBytes(id) !== r.id || hexBytes(output) !== r.outputId) fail();
  return {
    kind: legacy ? "legacy" : claim ? "claim" : "payment",
    suite,
    suiteOut,
    destination: dest,
    weight,
    expiry,
    wireBytes: w.length,
  };
}
