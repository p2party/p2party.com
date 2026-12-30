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
export async function saveOnClose(explicit = false) {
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
  await vault.put(["sample"], "Saved history");
  const state = {
    version: ROLLING_VERSION,
    groupId: "a".repeat(32),
    contact: { name: "Private room member" },
  };
  const save = () => {
    const ok = saveGroupHandoff(
      vault,
      {
        state,
        offlineTexts: true,
        discovery: "blind",
        recovery: true,
        lookup: false,
        inviterOnly: false,
      } as Parameters<typeof saveGroupHandoff>[1],
      false,
      explicit,
    );
    vault.close(ok);
    return ok;
  };
  if (explicit) return save();
  window.addEventListener("pagehide", save);
}

export async function savedData(id: string) {
  const read = <T,>(request: IDBRequest<T>) =>
    new Promise<T>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  const db = await read(indexedDB.open("p2party-private-group-reload"));
  try {
    const tx = db.transaction(["vault", "data"]);
    return await Promise.all([
      read(tx.objectStore("vault").count(id)),
      read(tx.objectStore("data").count([id, "sample"])),
    ]);
  } finally {
    db.close();
  }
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
