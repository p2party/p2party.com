/**
 * Whether the public signaling service and testnet validator answer, asked
 * from the visitor's browser. Failures become "not reachable"; no browser
 * error text is ever shown.
 */
export const SIGNALING_HEALTH = "https://signaling.p2party.com/health";
export const VALIDATOR_HEALTH = "https://signaling.p2party.com/rpc/health";

export type Signaling =
  | { state: "checking" }
  | { state: "reachable"; protocol: number | null }
  | { state: "unreachable" };
export type Validator =
  | { state: "checking" }
  | { state: "reachable"; height: number | null }
  | { state: "unreachable" };

const options = (extra: RequestInit = {}): RequestInit => ({
  cache: "no-store",
  credentials: "omit",
  referrerPolicy: "no-referrer",
  signal: AbortSignal.timeout(10_000),
  ...extra,
});

/** A JSON object from a health endpoint, or null when it cannot be read. */
const readJson = async (url: string) => {
  const response = await fetch(url, options());
  if (!response.ok) return null;
  const body: unknown = await response.json();
  return typeof body === "object" && body !== null
    ? (body as Record<string, unknown>)
    : null;
};

/**
 * The signaling host answers /health without the header that lets another
 * site read it, so the browser hides the body. A request the page cannot
 * read still shows whether the host answered at all.
 */
export const checkSignaling = async (): Promise<Signaling> => {
  try {
    const body = await readJson(SIGNALING_HEALTH);
    if (body?.status === "ok")
      return {
        state: "reachable",
        protocol:
          typeof body.protocolVersion === "number"
            ? body.protocolVersion
            : null,
      };
  } catch {
    // Unreadable from this page, or not reachable: the next request tells.
  }
  try {
    await fetch(SIGNALING_HEALTH, options({ mode: "no-cors" }));
    return { state: "reachable", protocol: null };
  } catch {
    return { state: "unreachable" };
  }
};

export const checkValidator = async (): Promise<Validator> => {
  try {
    const body = await readJson(VALIDATOR_HEALTH);
    if (body?.status !== "ok") return { state: "unreachable" };
    const height =
      typeof body.height === "string" && /^0x[0-9a-f]+$/iu.test(body.height)
        ? Number.parseInt(body.height, 16)
        : null;
    return { state: "reachable", height };
  } catch {
    return { state: "unreachable" };
  }
};

export const signalingText = (status: Signaling) => {
  if (status.state === "checking") return "checking…";
  if (status.state === "unreachable") return "not reachable from your browser";
  return status.protocol === null
    ? "reachable (this page cannot read its protocol version)"
    : `reachable, speaking signaling protocol ${String(status.protocol)}`;
};

export const validatorText = (status: Validator) => {
  if (status.state === "checking") return "checking…";
  if (status.state === "unreachable") return "not reachable from your browser";
  return status.height === null
    ? "reachable"
    : `reachable, at ledger height ${String(status.height)}`;
};
