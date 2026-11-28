/**
 * Whether the public signaling service and testnet validator answer, asked
 * from the visitor's browser. The line states only what the page could read:
 * no browser error text, and no guess where the answer could not be read.
 */
export const SIGNALING_HEALTH = "https://signaling.p2party.com/health";
export const VALIDATOR_HEALTH = "https://signaling.p2party.com/rpc/health";

export type Signaling =
  { state: "reachable"; protocol: number | null } | { state: "unknown" };
export type Validator =
  { state: "reachable"; height: number | null } | { state: "unreachable" };

/** One readable request; nothing here asks for an answer it cannot read. */
const readHealth = async (url: string) => {
  const response = await fetch(url, {
    cache: "no-store",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) return null;
  const body: unknown = await response.json();
  return typeof body === "object" && body !== null
    ? (body as Record<string, unknown>)
    : null;
};

/**
 * The signaling host's /health does not yet allow other sites to read it, so
 * today the browser refuses the answer and this reports "unknown": the page
 * cannot tell a running service from a stopped one. Once the host allows
 * p2party.com to read it, the same request shows the protocol version.
 */
export const checkSignaling = async (): Promise<Signaling> => {
  try {
    const body = await readHealth(SIGNALING_HEALTH);
    if (body?.status !== "ok") return { state: "unknown" };
    return {
      state: "reachable",
      protocol:
        typeof body.protocolVersion === "number" ? body.protocolVersion : null,
    };
  } catch {
    return { state: "unknown" };
  }
};

/** The validator allows any site to read /rpc/health, so a failure is real. */
export const checkValidator = async (): Promise<Validator> => {
  try {
    const body = await readHealth(VALIDATOR_HEALTH);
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

/**
 * What the page says until both answers are in, prerendered included: true
 * whether a script never runs or is still checking.
 */
export const NOT_CHECKED =
  "With JavaScript on, this line checks from your browser whether the signaling service and the testnet validator answer.";

const signalingText = (status: Signaling) => {
  if (status.state === "unknown") return "this page cannot check it";
  return status.protocol === null
    ? "reachable"
    : `reachable, speaking signaling protocol ${String(status.protocol)}`;
};

const validatorText = (status: Validator) => {
  if (status.state === "unreachable") return "not reachable from your browser";
  return status.height === null
    ? "reachable"
    : `reachable, at ledger height ${String(status.height)}`;
};

/** The line once both answers are in. */
export const statusSentence = (signaling: Signaling, validator: Validator) =>
  `Signaling service: ${signalingText(signaling)}. Testnet validator: ${validatorText(validator)}.`;
