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
    deliveryProfile: "experimental-early-read-v1" | "experimental-compact-v1";
    deliveryWindowMs: bigint;
  },
): Promise<DiscoveryResult>;
export interface BrowserPeer {
  finishIntroduction(): void;
  send(bytes: Uint8Array): Promise<void>;
  receive(timeoutMs: number): Promise<Uint8Array>;
  stop(): Promise<unknown> | undefined;
}
export function connectBrowserPeer(options: {
  wasm: ArrayBuffer;
  capability: Uint8Array;
  origins: readonly [string, string];
  storeTickets?: readonly [string, string];
  discoveryTimeoutMs?: number;
  windowMs: number;
  rtcConfig: RTCConfiguration;
  signal: AbortSignal;
  onMeasurement?: (
    event:
      | import("p2party/session").IceObservation
      | { stage: "store-clock"; detail: { offsetMs: number; rttMs: number } }
      | {
          stage: "store-checkin";
          detail: {
            scannedWindows: number;
            missedWindows: number;
            bytesDownloaded: number;
          };
        },
  ) => void;
  onProgress: (
    stage:
      | "discovery"
      | "identity"
      | "exchange"
      | "route"
      | "certificate"
      | "handshake"
      | "authenticated",
  ) => void;
}): Promise<BrowserPeer>;

export function inspectBrowserStores(
  wasm: ArrayBuffer,
  origins: readonly [string, string],
  signal: AbortSignal,
): Promise<number>;
