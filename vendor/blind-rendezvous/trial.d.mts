export const trialRoomPolicy: Readonly<
  typeof import("./profiles.json").roomPolicy
>;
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
      | import("@p2party/net").IceObservation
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
