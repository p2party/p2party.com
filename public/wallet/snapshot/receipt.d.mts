export function publicReceipt(
  receipt: Record<string, unknown>,
  height: bigint,
): Promise<{
  kind: "claim" | "payment" | "legacy";
  suite: number;
  suiteOut: number;
  destination: string;
  weight: bigint;
  expiry: bigint;
  wireBytes: number;
}>;
