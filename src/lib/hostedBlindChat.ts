import pilot from "../../vendor/rendezvous-pilot.json";

export const hostedStores: [string, string] = [
  pilot.stores[0],
  pilot.stores[1],
];
export { pilot };
export const passPattern = /^[A-Za-z0-9_-]{43}$/;
export function checkoutKey() {
  return btoa(
    String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))),
  )
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}
async function call(
  path: string,
  key: string,
  signal: AbortSignal,
  body?: object,
  waitSeconds?: number,
) {
  const response = await fetch(hostedStores[0] + "/service/" + path, {
    method: "POST",
    headers: {
      authorization: "Bearer " + key,
      ...(waitSeconds ? { prefer: "wait=" + waitSeconds } : {}),
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    credentials: "omit",
    referrerPolicy: "no-referrer",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  });
  const result = await response.json();
  if (!response.ok)
    throw new Error(
      typeof result.error === "string"
        ? result.error
        : "The operator is unavailable.",
    );
  return result;
}
export interface PaidRequest {
  type: "p2party.payment-request";
  version: 2;
  chainId: string;
  genesis: string;
  weight: "0x1";
  recipient: { suite: number; commitment: string };
}
export async function reserveHosted(
  key: string,
  price: number,
  maxCharge: number,
  signal: AbortSignal,
) {
  if (
    !passPattern.test(key) ||
    ![0, pilot.price].includes(price) ||
    !Number.isSafeInteger(maxCharge) ||
    maxCharge < price
  )
    throw Error("The price exceeds your maximum charge.");
  const result = await call("reserve", key, signal, { price, maxCharge });
  if (result.price !== price || result.price > maxCharge)
    throw Error("The operator returned different terms.");
  if (
    result.participants &&
    passPattern.test(result.participants.host) &&
    passPattern.test(result.participants.guest) &&
    result.participants.host !== result.participants.guest
  )
    return {
      host: result.participants.host as string,
      guest: result.participants.guest as string,
    };
  const r = result.paymentRequest;
  if (
    price === pilot.price &&
    r?.type === "p2party.payment-request" &&
    r.version === 2 &&
    r.chainId === pilot.chainId &&
    r.genesis === pilot.genesisFileSha256 &&
    r.weight === "0x1" &&
    [1, 2, 3, 4].includes(r.recipient?.suite) &&
    /^0x[0-9a-f]{128}$/.test(r.recipient?.commitment)
  )
    return { paymentRequest: r as PaidRequest };
  throw Error("The operator returned an invalid introduction.");
}
export async function activateHosted(key: string, signal: AbortSignal) {
  let result = await call("meet", key, signal);
  while (result.waiting === true) {
    if (!Number.isSafeInteger(result.startBy))
      throw Error("Invalid invitation window.");
    // Older gateways answer immediately. New gateways advertise a bounded
    // wait and wake the request when the other seat activates on any worker.
    const wait = result.waitSeconds;
    if (Number.isSafeInteger(wait) && wait > 0 && wait <= 6) {
      result = await call("meet", key, signal, undefined, wait);
      continue;
    }
    await new Promise<void>((resolve, reject) => {
      signal.throwIfAborted();
      const cancel = () => {
        clearTimeout(timer);
        reject(signal.reason);
      };
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", cancel);
        resolve();
      }, 1000);
      signal.addEventListener("abort", cancel, { once: true });
    });
    result = await call("meet", key, signal);
  }
  if (
    !Number.isSafeInteger(result.endsAt) ||
    !Array.isArray(result.tickets) ||
    result.tickets.length !== 2 ||
    !result.tickets.every(
      (t: unknown) => typeof t === "string" && passPattern.test(t),
    ) ||
    result.tickets[0] === result.tickets[1]
  )
    throw Error("Invalid access pass.");
  return {
    endsAt: result.endsAt as number,
    tickets: result.tickets as [string, string],
  };
}
