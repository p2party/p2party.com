import type {
  BrowserPeer,
  connectBrowserPeer,
} from "../../vendor/blind-rendezvous/trial.mjs";
import { loadSessionWasmBinary } from "../protocol/wasm";
import { type BlindChatInvite } from "./blindChatInvite";
import { activateHosted, pilot } from "./hostedBlindChat";
import { roomCryptoEnabled } from "./inviteProblems";
import { DEFAULT_STUN_URLS, roomIceConfig } from "./roomConnection";

type Stage = Parameters<
  Parameters<typeof connectBrowserPeer>[0]["onProgress"]
>[0];
const introductionProgress: Record<Exclude<Stage, "authenticated">, string> = {
  discovery: "Looking for the other browser’s introduction…",
  identity: "Found the other browser’s introduction. Checking the invitation…",
  exchange: "Invitation verified. Exchanging connection details…",
  route: "Opening the connection between your browsers…",
  certificate: "Connection open. Checking its certificate…",
  handshake: "Certificate verified. Setting up encryption…",
};
type Options = {
  invite: BlindChatInvite;
  seat?: string;
  lookup?: boolean;
  signal: AbortSignal;
  onAdmission?: (end: number) => void;
  onProgress?: (message: string) => void;
  onIntroductionEnd?: (connected: boolean) => void;
};

/** Both blind chat and private groups use the same booking, encrypted discovery,
 * live certificate check, suite policy and cover-traffic deadline. */
export async function connectBlindPeer(options: Options): Promise<BrowserPeer> {
  const { invite, signal } = options;
  const [sdk, wasm] = await Promise.all([
    import("../../vendor/blind-rendezvous/trial.mjs"),
    loadSessionWasmBinary(),
  ]);
  signal.throwIfAborted();
  if (!roomCryptoEnabled(sdk.trialRoomPolicy, undefined, "Ed25519"))
    throw Error(
      "This release has retired an algorithm required by blind chat.",
    );
  if (typeof RTCPeerConnection !== "function")
    throw Error("This browser cannot open a WebRTC data channel.");
  const seat = options.seat ?? invite.guestPass;
  const access = seat ? await activateHosted(seat, signal) : undefined;
  signal.throwIfAborted();
  const rtc = roomIceConfig(options.lookup === false ? [] : DEFAULT_STUN_URLS);
  const end = access?.endsAt ?? Date.now() + pilot.seconds * 1000;
  options.onAdmission?.(end);
  const deadline = new AbortController();
  let peer: BrowserPeer | undefined;
  const timer = setTimeout(
    () => {
      if (peer) peer.finishIntroduction();
      else
        deadline.abort(
          Error(
            "The introduction ended before a direct connection opened. Keep both tabs online, or try a different network.",
          ),
        );
      options.onIntroductionEnd?.(!!peer);
    },
    Math.max(0, end - Date.now()),
  );
  try {
    peer = await sdk.connectBrowserPeer({
      wasm,
      signal: AbortSignal.any([signal, deadline.signal]),
      capability: invite.secret.slice(),
      origins: invite.origins,
      windowMs: invite.windowMs,
      storeTickets: access?.tickets,
      rtcConfig: rtc,
      onProgress: (stage) => {
        if (!signal.aborted && stage !== "authenticated")
          options.onProgress?.(introductionProgress[stage]);
      },
    });
    const connected = peer;
    return {
      ...connected,
      stop: () => {
        clearTimeout(timer);
        return connected.stop();
      },
    };
  } catch (error) {
    clearTimeout(timer);
    throw error;
  }
}
