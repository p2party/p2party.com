import type { GroupHandoff } from "./groupHandoff";
import { installRoomByteEncoding } from "./roomByteEncoding";

// Load synchronous pagehide encryption only for an opted-in browser.
// The standalone HTML file never opens hosted rooms.
declare const __OFFLINE_GROUP__: boolean | undefined;
function loadProtection() {
  if (typeof __OFFLINE_GROUP__ !== "undefined" && __OFFLINE_GROUP__)
    throw Error("Standalone room.");
  return import("./rememberRoomCrypto");
}

// The nonextractable device key stays in IndexedDB. Only an opt-in generation
// and encrypted records in transit to IndexedDB use synchronous storage.
const name = "p2party.remember-room.v1";
const pending = name + ".pending.";
const pendingKeys = () =>
  Object.keys(localStorage).filter((key) => key.startsWith(pending));
const lifetime = { lifetimeMs: 24 * 60 * 60_000 };
const encode = new TextEncoder();
const random = (size: number) => crypto.getRandomValues(new Uint8Array(size));
const generation = () => {
  try {
    return localStorage.getItem(name);
  } catch {
    return null;
  }
};
export const rememberRoomsEnabled = () => !!generation();
export function onRememberRooms(listener: () => void) {
  const changed = (event: StorageEvent) => {
    if (event.key === name || event.key === null) listener();
  };
  window.addEventListener(name, listener);
  window.addEventListener("storage", changed);
  return () => {
    window.removeEventListener(name, listener);
    window.removeEventListener("storage", changed);
  };
}

type Wrapped = { nonce: Uint8Array<ArrayBuffer>; wrapped: ArrayBuffer };
type Prepared = Wrapped & {
  protection: Awaited<ReturnType<typeof loadProtection>>;
  generation: string;
  key: Uint8Array<ArrayBuffer>;
};
export type RememberedRoom = {
  id: string;
  savedAt: number;
  expires: number;
  revision: string;
};
type Saved = RememberedRoom &
  Wrapped & {
    iv: Uint8Array<ArrayBuffer>;
    sealed: Uint8Array<ArrayBuffer>;
  };

// WebKit can abandon an IndexedDB transaction on pagehide, even after
// commit(). Keep a synchronous copy until the database confirms the write.
// No raw key, claim, invitation or member information goes into localStorage.
function stage(row: Saved, generation: string) {
  const { nonce, wrapped, iv, sealed, ...meta } = row;
  const key = pending + row.id;
  try {
    installRoomByteEncoding();
    const raw = JSON.stringify({
      ...meta,
      generation,
      nonce: nonce.toBase64(),
      wrapped: new Uint8Array(wrapped).toBase64(),
      iv: iv.toBase64(),
      sealed: sealed.toBase64(),
    });
    localStorage.setItem(key, raw);
    return () => removePending(key, raw);
  } catch {
    // An unusually large checkpoint can exceed the remaining quota.
  }
}
function removePending(key: string, raw: string) {
  try {
    if (localStorage.getItem(key) === raw) localStorage.removeItem(key);
  } catch {
    // A later visit can retry the same encrypted revision.
  }
}
function importPending(store: IDBObjectStore) {
  const done: (() => void)[] = [];
  for (const key of pendingKeys()) {
    const raw = localStorage.getItem(key);
    if (!raw) continue;
    done.push(() => removePending(key, raw));
    try {
      const {
        id,
        revision,
        expires,
        savedAt,
        generation: owner,
        nonce,
        wrapped,
        iv,
        sealed,
      } = JSON.parse(raw);
      if (
        key !== pending + id ||
        owner !== generation() ||
        typeof id !== "string" ||
        typeof revision !== "string" ||
        !Number.isSafeInteger(savedAt) ||
        !Number.isSafeInteger(expires) ||
        expires <= Date.now() ||
        expires > Date.now() + lifetime.lifetimeMs
      )
        continue;
      installRoomByteEncoding();
      store.put({
        id,
        revision,
        expires,
        savedAt,
        nonce: Uint8Array.fromBase64(nonce),
        wrapped: Uint8Array.fromBase64(wrapped).buffer,
        iv: Uint8Array.fromBase64(iv),
        sealed: Uint8Array.fromBase64(sealed),
      } satisfies Saved);
    } catch {
      // Discard damaged staging data without affecting other saved rooms.
    }
  }
  return done;
}
let prepared: Prepared | undefined;
let db: IDBDatabase | undefined;
let opening: Promise<IDBDatabase> | undefined;
const request = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
const committed = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? Error("Room storage unavailable."));
  });
function database() {
  return (opening ??= (async () => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore("keys");
      r.result.createObjectStore("rooms", { keyPath: "id" });
    };
    const opened = await request(r);
    opened.onversionchange = opened.onclose = () => {
      opened.close();
      db = opening = undefined;
    };
    db = opened;
    return opened;
  })().catch((error) => {
    opening = undefined;
    throw error;
  }));
}

export async function enableRememberedRooms() {
  if (rememberRoomsEnabled()) return;
  const id = crypto.randomUUID();
  const key = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  const tx = (await database()).transaction(["keys", "rooms"], "readwrite");
  tx.objectStore("rooms").clear();
  tx.objectStore("keys").clear();
  tx.objectStore("keys").put(key, id);
  await committed(tx);
  localStorage.setItem(name, id);
  window.dispatchEvent(new Event(name));
}

export async function purgeRememberedRooms() {
  if (typeof window === "undefined") return;
  prepared?.key.fill(0);
  prepared = undefined;
  try {
    localStorage.removeItem(name);
    for (const key of pendingKeys()) localStorage.removeItem(key);
    window.dispatchEvent(new Event(name));
  } finally {
    if (typeof indexedDB !== "undefined") {
      const tx = (await database()).transaction(["keys", "rooms"], "readwrite");
      tx.objectStore("rooms").clear();
      tx.objectStore("keys").clear();
      await committed(tx);
    }
  }
}

async function deviceKey(id: string): Promise<CryptoKey> {
  const store = (await database()).transaction("keys").objectStore("keys");
  const key = await request<CryptoKey | undefined>(store.get(id));
  if (!key || key.extractable) throw Error("The device key is unavailable.");
  return key;
}

/** Before opening a room, prepare a random tab key that the device can
 * recover. Never capture an intermediate membership or vote checkpoint. */
export async function prepareRememberRoom() {
  const id = generation();
  if (!id || (prepared?.generation === id && db)) return;
  const key = random(32);
  const nonce = random(12);
  try {
    const [protection, device] = await Promise.all([
      loadProtection(),
      deviceKey(id),
    ]);
    const wrapped = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce },
      device,
      key,
    );
    if (generation() !== id) return;
    prepared?.key.fill(0);
    prepared = { generation: id, key, nonce, wrapped, protection };
  } finally {
    if (prepared?.key !== key) key.fill(0);
  }
}

const associated = ({ id, savedAt, expires, revision }: RememberedRoom) =>
  encode.encode(JSON.stringify([name, id, savedAt, expires, revision]));

/** Explicit close requires a synchronous encrypted copy before stopping the
 * session. The saved-room list imports it in its next IndexedDB transaction.
 * On pagehide the tab also has a reload claim, so try IndexedDB either way. */
export function rememberRoom(entry: GroupHandoff, explicit = false): boolean {
  if (
    entry.offlineTexts !== true ||
    !prepared ||
    !db ||
    generation() !== prepared.generation ||
    entry.state?.version !== prepared.protection.ROLLING_VERSION ||
    !prepared.protection.readVaultClaim(entry, lifetime)
  )
    return false;
  try {
    const { key, nonce, wrapped, protection } = prepared;
    const meta = {
      id: entry.id,
      expires: entry.expires,
      savedAt: Date.now(),
      revision: crypto.randomUUID(),
    };
    const iv = random(12);
    const bytes = encode.encode(JSON.stringify(entry));
    try {
      const sealed = protection.gcm(key, iv, associated(meta)).encrypt(bytes);
      const row = {
        ...meta,
        nonce,
        wrapped,
        iv,
        sealed,
      } satisfies Saved;
      const clear = stage(row, prepared.generation);
      if (explicit) return !!clear;
      const tx = db.transaction("rooms", "readwrite");
      tx.objectStore("rooms").put(row);
      if (clear) tx.oncomplete = clear;
      tx.commit();
      return true;
    } finally {
      bytes.fill(0);
    }
  } catch {
    return false;
  }
}

export async function forgetRememberedRoom(id: string) {
  if (!rememberRoomsEnabled()) return;
  localStorage.removeItem(pending + id);
  const tx = (await database()).transaction("rooms", "readwrite");
  tx.objectStore("rooms").delete(id);
  await committed(tx);
}

export async function rememberedRooms(): Promise<RememberedRoom[]> {
  if (!rememberRoomsEnabled()) return [];
  const tx = (await database()).transaction("rooms", "readwrite");
  const store = tx.objectStore("rooms");
  const rooms: RememberedRoom[] = [];
  const imported = importPending(store);
  const cursor = store.openCursor();
  cursor.onsuccess = () => {
    const row = cursor.result;
    if (!row) return;
    const { id, savedAt, expires, revision } = row.value as Saved;
    if (
      !Number.isSafeInteger(expires) ||
      expires <= Date.now() ||
      expires > Date.now() + lifetime.lifetimeMs
    )
      row.delete();
    else rooms.push({ id, savedAt, expires, revision });
    row.continue();
  };
  await committed(tx);
  for (const clear of imported) clear();
  return rooms.sort((a, b) => b.savedAt - a.savedAt);
}

/** A deliberate click takes this version once, before unsealing it. The
 * room hook still consumes the SDK vault claim atomically across tabs. */
export async function takeRememberedRoom(room: RememberedRoom) {
  const id = generation();
  if (!id) return;
  const { gcm, ROLLING_VERSION, readVaultClaim } = await loadProtection();
  const tx = (await database()).transaction("rooms", "readwrite");
  const store = tx.objectStore("rooms");
  const result = store.get(room.id);
  let saved: Saved | undefined;
  result.onsuccess = () => {
    const row = result.result as Saved | undefined;
    if (row && row.revision === room.revision) {
      saved = row;
      store.delete(room.id);
    }
  };
  await committed(tx);
  if (!saved || saved.expires <= Date.now()) return;
  const key = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: saved.nonce },
    await deviceKey(id),
    saved.wrapped,
  );
  const secret = new Uint8Array(key);
  try {
    const plain = gcm(secret, saved.iv, associated(saved)).decrypt(
      saved.sealed,
    );
    try {
      const h = JSON.parse(new TextDecoder().decode(plain)) as GroupHandoff;
      if (
        generation() === id &&
        h.id === room.id &&
        h.expires === saved.expires &&
        h.offlineTexts === true &&
        h.state?.version === ROLLING_VERSION &&
        readVaultClaim(h, lifetime)
      )
        return h;
    } finally {
      plain.fill(0);
    }
  } finally {
    secret.fill(0);
  }
}

/** Forget only the revision the user confirmed. A different tab may already
 * own the vault, so only close it after spending this saved claim locally. */
export async function discardRememberedRoom(room: RememberedRoom) {
  const handoff = await takeRememberedRoom(room);
  if (!handoff) return false;
  const { GroupReload, wipeGroupIdentity } = await loadProtection();
  installRoomByteEncoding();
  const { vault, identity } = await GroupReload.restore(handoff, lifetime);
  wipeGroupIdentity(identity);
  vault.close();
  return true;
}
