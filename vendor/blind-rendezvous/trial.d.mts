export const trialRoomPolicy: Readonly<import("p2party").RoomPolicyV1>;
export type DiscoveryStep = "discovery" | "identity" | "handoff";
export interface DiscoveryResult {
  milliseconds: number;
  requests: number;
  stores: number;
  sentBytes: number;
  receivedBytes: number;
  presenceMs: number;
  identityMs: number;
  firstPhaseMs: Record<string, number>;
  windowMs: number;
}
export function runBrowserTrial(
  wasm: ArrayBuffer,
  signal: AbortSignal,
  progress: (step: DiscoveryStep) => void,
  options?: {
    deliveryProfile: "experimental-early-read-v1";
    deliveryWindowMs: bigint;
  },
): Promise<DiscoveryResult>;
