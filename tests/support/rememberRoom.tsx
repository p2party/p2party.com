import { createRoot } from "react-dom/client";
import { RememberRooms } from "../../src/components/RememberRooms";
import { GroupReload, ROLLING_VERSION } from "@p2party/rooms";
import { peerRoomEntry } from "../../src/lib/peerRoom";
import { reloadLifetime, saveGroupHandoff } from "../../src/lib/groupHandoff";
import { prepareRememberRoom } from "../../src/lib/rememberRoom";

export {
  prepareRememberRoom,
  rememberRoom,
  rememberRoomsEnabled,
  rememberedRooms,
  takeRememberedRoom,
} from "../../src/lib/rememberRoom";
export { peerRoomEntry };
export { takeGroupHandoff } from "../../src/lib/groupHandoff";

export function mount() {
  createRoot(document.getElementById("app")!).render(<RememberRooms />);
}

// Only the SDK vault and its single-use claim are exercised. Synthetic
// credentials avoid any account, invitation or network setup in the page.
export async function saveOnClose() {
  await prepareRememberRoom();
  const bytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));
  const certificate = await RTCPeerConnection.generateCertificate({
    name: "ECDSA",
    namedCurve: "P-256",
  });
  const vault = await GroupReload.create(
    {
      ed25519PublicKey: bytes(32),
      ed25519SecretKey: bytes(64),
      x25519PublicKey: bytes(32),
      x25519SecretKey: bytes(32),
      x25519CrossSignature: bytes(64),
    },
    certificate,
    reloadLifetime(true),
  );
  const state = {
    version: ROLLING_VERSION,
    groupId: "a".repeat(32),
    contact: { name: "Private room member" },
  };
  window.addEventListener("pagehide", () => {
    saveGroupHandoff(vault, {
      state,
      offlineTexts: true,
      discovery: "blind",
      recovery: true,
      lookup: false,
      inviterOnly: false,
    } as Parameters<typeof saveGroupHandoff>[1]);
    vault.close(true);
  });
}

export async function restore() {
  const request = peerRoomEntry().request;
  if (request?.kind !== "restore") throw Error("No saved room");
  const { vault } = await GroupReload.restore(
    request.handoff,
    reloadLifetime(true),
  );
  vault.close(true);
}
