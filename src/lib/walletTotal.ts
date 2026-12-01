export type PublicWalletTotal = { amount: string; height: string };

const storageKey = "p2party.testnet1.shared-balance.v1";
export const changedEvent = "p2party-shared-balance";
const maximumHeight = (1n << 64n) - 1n;

function hasKeys(
  value: unknown,
  keys: string[],
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}

function boundedDecimal(value: unknown, maximum: bigint): value is string {
  return (
    typeof value === "string" &&
    /^(0|[1-9][0-9]{0,19})$/u.test(value) &&
    BigInt(value) <= maximum
  );
}

function total(amount: unknown, height: unknown): PublicWalletTotal | null {
  return boundedDecimal(amount, 128n) && boundedDecimal(height, maximumHeight)
    ? { amount, height }
    : null;
}

export function snapshot(): string | null {
  try {
    return window.sessionStorage.getItem(storageKey);
  } catch {
    return null;
  }
}

export function parseTotal(value: string | null): PublicWalletTotal | null {
  if (!value || value.length > 100) return null;
  try {
    const stored: unknown = JSON.parse(value);
    return hasKeys(stored, ["amount", "height"])
      ? total(stored.amount, stored.height)
      : null;
  } catch {
    return null;
  }
}

export function forgetSharedWalletBalance(): boolean {
  try {
    sessionStorage.removeItem(storageKey);
    window.dispatchEvent(new Event(changedEvent));
    return true;
  } catch {
    return false;
  }
}

export function writeSharedWalletBalance(amount: string, height: string) {
  const value = total(amount, height);
  if (!value) throw Error("Invalid wallet total");
  sessionStorage.setItem(storageKey, JSON.stringify(value));
  window.dispatchEvent(new Event(changedEvent));
}
