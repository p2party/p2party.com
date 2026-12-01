import pilot from "../../vendor/rendezvous-pilot.json";

export const hostedStores: [string, string] = [
  pilot.stores[0],
  pilot.stores[1],
];
export { pilot };
export const passPattern = /^[A-Za-z0-9_-]{43}$/;
export function checkoutKey() {
  return encodePass(crypto.getRandomValues(new Uint8Array(32)));
}
export function encodePass(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}
class HostedServiceError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly retryAfter: number,
    readonly code?: string,
  ) {
    super(message);
  }
}
export function waitForService(delay: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const cancel = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    }, delay);
    signal.addEventListener("abort", cancel, { once: true });
  });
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
    throw new HostedServiceError(
      response.status,
      typeof result.error === "string"
        ? result.error
        : "The operator is unavailable.",
      Number(response.headers.get("retry-after")) || 0,
      typeof result.code === "string" ? result.code : undefined,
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
export async function waitingSeats(key: string, signal: AbortSignal) {
  let waitSeconds: number | undefined;
  for (;;) {
    const result = await call("pending", key, signal, undefined, waitSeconds);
    if (
      typeof result.host === "string" &&
      passPattern.test(result.host) &&
      typeof result.guest === "string" &&
      passPattern.test(result.guest) &&
      result.host !== result.guest
    )
      return { host: result.host as string, guest: result.guest as string };
    if (result.waiting !== true)
      throw Error("The service returned an invalid reservation.");
    waitSeconds =
      Number.isSafeInteger(result.waitSeconds) &&
      result.waitSeconds > 0 &&
      result.waitSeconds <= 6
        ? result.waitSeconds
        : undefined;
    if (!waitSeconds) await waitForService(1800, signal);
  }
}
export function dailyAllowanceReset(error: unknown) {
  if (
    !(error instanceof HostedServiceError) ||
    error.status !== 429 ||
    (error.code !== "daily_allowance" &&
      error.message !==
        "Today's introduction allowance has been used. Try again after midnight UTC.")
  )
    return;
  if (
    Number.isSafeInteger(error.retryAfter) &&
    error.retryAfter > 0 &&
    error.retryAfter <= 86400
  )
    return Date.now() + error.retryAfter * 1000;
  // Older gateways advertise midnight UTC in the response without Retry-After.
  return new Date(Date.now()).setUTCHours(24, 0, 0, 0);
}
/** Queue only sponsored joins that are waiting for an active seat to expire. */
export async function reserveSponsored(
  key: string,
  signal: AbortSignal,
  onWaiting?: () => void,
  claim?: string,
) {
  for (;;) {
    try {
      return await reserveHosted(key, 0, 0, signal, claim);
    } catch (error) {
      if (
        !(error instanceof HostedServiceError) ||
        error.status !== 429 ||
        dailyAllowanceReset(error) !== undefined ||
        (error.retryAfter <= 0 &&
          error.message !==
            "All introductions are in use. Try again when a place opens.")
      )
        throw error;
      onWaiting?.();
      await waitForService(Math.min(error.retryAfter || 5, 60) * 1000, signal);
    }
  }
}
export async function reserveHosted(
  key: string,
  price: number,
  maxCharge: number,
  signal: AbortSignal,
  claim?: string,
) {
  if (
    !passPattern.test(key) ||
    ![0, pilot.price].includes(price) ||
    !Number.isSafeInteger(maxCharge) ||
    maxCharge < price
  )
    throw Error("The price exceeds your maximum charge.");
  const result = await call("reserve", key, signal, {
    price,
    maxCharge,
    ...(claim && { claim }),
  });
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
export const openingOccupied = (e: unknown) =>
  e instanceof HostedServiceError &&
  (e.status === 410 ||
    (e.status === 409 &&
      e.message === "This introduction is already claimed."));
export async function groupOpeningStatus(
  key: string,
  signal: AbortSignal,
  wait = true,
) {
  let result = await call("group-pending", key, signal);
  if (wait && result.waiting === true) {
    if (
      Number.isSafeInteger(result.waitSeconds) &&
      result.waitSeconds > 0 &&
      result.waitSeconds <= 6
    )
      result = await call(
        "group-pending",
        key,
        signal,
        undefined,
        result.waitSeconds,
      );
    if (result.waiting === true && !result.waitSeconds)
      await waitForService(1800, signal);
  }
  if (result.waiting === true) return "waiting";
  if (typeof result.available === "boolean")
    return result.available ? "ready" : "closed";
  throw Error("The introduction service returned an invalid opening.");
}
export async function finishGroupOpening(
  key: string,
  claim: string,
  signal: AbortSignal,
) {
  await call("group-finish", key, signal, { claim });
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
    await waitForService(1000, signal);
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
