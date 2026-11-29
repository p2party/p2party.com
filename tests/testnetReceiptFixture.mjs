import { createHash } from "node:crypto";
const chain = Buffer.from(
  "09a0ffa8e6af6aeb11d26671c6c76648965d60509cc3b7a1a4b454b6ec73c760",
  "hex",
);
const genesis = Buffer.from(
  "6bd2366c1034c93827cb1a79118f3cd18d403a35865e4baed5f2d3b3f6adab21",
  "hex",
);
const width = [null, [1952, 3309], [48, 16224]];
const tag = (name, ...fields) =>
  createHash("sha512")
    .update(
      Buffer.concat([Buffer.from([name.length]), Buffer.from(name), ...fields]),
    )
    .digest();
const hex = (b) => "0x" + b.toString("hex");
// Public metadata fixtures. Signature validation has independent tests with real keys.
export function upgradedReceipt(height, suite, suiteOut, input, commitment) {
  const claim = height === 4,
    [pk, sig] = width[suite];
  const body = Buffer.alloc((claim ? 212 : 259) + pk);
  if (claim) {
    body.set([80, 67, 2]);
    body.set(chain, 3);
    body.set(genesis, 35);
    body.writeBigUInt64BE(4n, 67);
    body.set(input, 75);
    body[139] = suite;
    body.writeBigUInt64BE(1n, 140);
    body.set(commitment, 148);
  } else {
    body.set([80, 76, 2, 1]);
    body.set(chain, 4);
    body.writeBigUInt64BE(BigInt(height + 100) * 1000n, 36);
    body.set([1, 1], 52);
    body.set(input, 56);
    body[120] = suite;
    const to = 185 + pk;
    body.set([1, suiteOut], to);
    body.set(commitment, to + 2);
    body.writeBigUInt64BE(1n, to + 66);
  }
  const id = tag(
    claim ? "p2party/ledger/v2/claim-id" : "p2party/ledger/v2/move-id",
    body,
  );
  return {
    height: "0x" + height.toString(16),
    id: hex(id),
    inputId: hex(input),
    outputId: hex(tag("p2party/ledger/v2/output-id", id, Buffer.alloc(2))),
    wire: hex(Buffer.concat([body, Buffer.alloc(sig)])),
  };
}
