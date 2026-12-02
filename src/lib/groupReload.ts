import { contactSuites, isContactPqSuite } from "p2party/session";
import type { GroupIdentity } from "./groupSigningIdentity";
import type { GeneratedSessionIdentity } from "p2party/session";
import {
  freshRoomReload,
  isDocumentReload,
  roomReloadDeadline,
} from "../protocol/roomReload";
import type { GroupChatMessage } from "./privateGroupChatHistory";
import type { GroupCheckpoint } from "./dynamicGroupTransport";
import { hex, unhex } from "./volunteerChannels";
import { GROUP_HANDOFF_KEY as handoffKey } from "./privateGroupInviteRoute";

const fields = [
  "ed25519PublicKey",
  "ed25519SecretKey",
  "x25519PublicKey",
  "x25519SecretKey",
  "x25519CrossSignature",
] as const;
type VaultRow = {
  id: string;
  claim: string;
  expires: number;
  certificate: RTCCertificate;
  iv: Uint8Array<ArrayBuffer>;
  keys: ArrayBuffer;
};
export type GroupHandoff = {
  id: string;
  claim: string;
  key: string;
  path: string;
  expires: number;
  state: GroupCheckpoint;
  custom?: Extract<import("./roomConnection").BlindService, { kind: "custom" }>;
  discovery: "blind" | "exchange";
  recovery: boolean;
  lookup: boolean;
  inviterOnly: boolean;
  namedRoom: boolean;
};
let database: Promise<IDBDatabase> | undefined;
const request = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
function open() {
  return (database ??= (async () => {
    const r = indexedDB.open("p2party-private-group-reload", 1);
    r.onupgradeneeded = () => {
      r.result
        .createObjectStore("vault", { keyPath: "id" })
        .createIndex("expires", "expires");
      r.result.createObjectStore("data");
    };
    const db = await request(r);
    db.onversionchange = () => {
      db.close();
      database = undefined;
    };
    const tx = db.transaction(["vault", "data"], "readwrite");
    const expired = tx
      .objectStore("vault")
      .index("expires")
      .openCursor(IDBKeyRange.upperBound(Date.now()));
    expired.onsuccess = () => {
      const cursor = expired.result;
      if (!cursor) return;
      tx.objectStore("data").delete(keys(String(cursor.primaryKey)));
      cursor.delete();
      cursor.continue();
    };
    return db;
  })().catch((cause) => {
    database = undefined;
    throw cause;
  }));
}
const keys = (...prefix: string[]) =>
  IDBKeyRange.bound(prefix, [...prefix, []]);
const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () =>
      reject(tx.error ?? Error("Browser storage unavailable."));
  });
export function takeGroupHandoff(): GroupHandoff | undefined {
  try {
    const raw = sessionStorage.getItem(handoffKey);
    sessionStorage.removeItem(handoffKey);
    if (!raw || !isDocumentReload() || location.hash.startsWith("#p2party-"))
      return;
    const h = JSON.parse(raw) as GroupHandoff;
    if (
      h.path === location.pathname + location.search &&
      freshRoomReload(h.expires) &&
      /^[0-9a-f]{64}$/.test(h.key) &&
      typeof h.claim === "string" &&
      h.state
    )
      return h;
  } catch {
    /* An incomplete handoff cannot authorize a member. */
  }
}
export class GroupReload {
  private constructor(
    private db: IDBDatabase,
    private row: VaultRow,
    private secret: Uint8Array<ArrayBuffer>,
  ) {}
  static async create(identity: GroupIdentity, certificate: RTCCertificate) {
    const db = await open(),
      secret = crypto.getRandomValues(new Uint8Array(32)),
      iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await crypto.subtle.importKey("raw", secret, "AES-GCM", false, [
      "encrypt",
    ]);
    const plain = new TextEncoder().encode(
      JSON.stringify(
        "contact" in identity
          ? {
              suite: identity.contact.suite,
              fingerprint: identity.contact.fingerprint,
              seed: hex(identity.contact.seed),
              agreementPublic: hex(identity.x25519PublicKey),
              agreementSecret: hex(identity.x25519SecretKey),
            }
          : fields.map((f) => hex(identity[f])),
      ),
    );
    try {
      const sealed = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        key,
        plain,
      );
      const row = {
        id: crypto.randomUUID(),
        claim: crypto.randomUUID(),
        expires: roomReloadDeadline(),
        certificate,
        iv,
        keys: sealed,
      };
      const tx = db.transaction("vault", "readwrite");
      tx.objectStore("vault").add(row);
      await done(tx);
      return new GroupReload(db, row, secret);
    } finally {
      plain.fill(0);
    }
  }
  static async restore(h: GroupHandoff) {
    if (!freshRoomReload(h.expires))
      throw Error("The time to return to this group expired.");
    const db = await open(),
      tx = db.transaction("vault", "readwrite"),
      store = tx.objectStore("vault");
    const completion = done(tx),
      row = (await request(store.get(h.id))) as VaultRow | undefined;
    if (!row || row.claim !== h.claim || row.expires < Date.now())
      throw Error("This return to the group expired or was already used.");
    // Atomically consume the prior document's claim. A copied tab cannot become a second voter.
    row.claim = crypto.randomUUID();
    store.put(row);
    await completion;
    const secret = unhex(h.key),
      key = await crypto.subtle.importKey("raw", secret, "AES-GCM", false, [
        "decrypt",
      ]);
    const plain = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: row.iv },
        key,
        row.keys,
      ),
    );
    try {
      const values = JSON.parse(new TextDecoder().decode(plain)) as unknown;
      let identity: GroupIdentity;
      if (Array.isArray(values)) {
        const bytes = [32, 64, 32, 32, 64];
        if (
          values.length !== fields.length ||
          !values.every(
            (x, i) =>
              typeof x === "string" &&
              x.length === 2 * bytes[i] &&
              /^[0-9a-f]+$/.test(x),
          )
        )
          throw Error("Invalid saved group signing identity.");
        identity = Object.fromEntries(
          fields.map((f, i) => [f, unhex(values[i] as string)]),
        ) as unknown as GeneratedSessionIdentity;
      } else {
        const v = values as Record<string, unknown> | null;
        if (
          !v ||
          !isContactPqSuite(v.suite) ||
          typeof v.fingerprint !== "string" ||
          !/^[0-9a-f]{64}$/.test(v.fingerprint) ||
          typeof v.agreementPublic !== "string" ||
          !/^[0-9a-f]{64}$/.test(v.agreementPublic) ||
          typeof v.agreementSecret !== "string" ||
          !/^[0-9a-f]{64}$/.test(v.agreementSecret) ||
          typeof v.seed !== "string" ||
          v.seed.length !== 2 * contactSuites[v.suite].seed ||
          !/^[0-9a-f]+$/.test(v.seed)
        )
          throw Error("Invalid saved group signing identity.");
        identity = {
          contact: {
            suite: v.suite,
            fingerprint: v.fingerprint,
            seed: unhex(v.seed),
          },
          x25519PublicKey: unhex(v.agreementPublic),
          x25519SecretKey: unhex(v.agreementSecret),
        };
      }
      return {
        vault: new GroupReload(db, row, secret),
        identity,
        certificate: row.certificate,
      };
    } finally {
      plain.fill(0);
    }
  }
  renew() {
    const expires = roomReloadDeadline();
    if (expires - this.row.expires < 10_000) return;
    this.row.expires = expires;
    const tx = this.db.transaction("vault", "readwrite");
    tx.objectStore("vault").put(this.row);
  }
  handoff(
    state: Omit<GroupHandoff, "id" | "claim" | "key" | "path" | "expires">,
  ) {
    if (!freshRoomReload(this.row.expires)) return false;
    try {
      sessionStorage.setItem(
        handoffKey,
        JSON.stringify({
          ...state,
          id: this.row.id,
          claim: this.row.claim,
          key: hex(this.secret),
          path: location.pathname + location.search,
          expires: this.row.expires,
        }),
      );
      return true;
    } catch {
      return false;
    }
  }
  async put(path: (string | number)[], value: unknown) {
    return this.putAll([[path, value]]);
  }
  async putAll(entries: [(string | number)[], unknown][]) {
    const tx = this.db.transaction("data", "readwrite"),
      store = tx.objectStore("data");
    for (const [path, value] of entries)
      store.put(value, [this.row.id, ...path]);
    await done(tx);
  }
  async get<T>(path: (string | number)[]): Promise<T | undefined> {
    return request(
      this.db
        .transaction("data")
        .objectStore("data")
        .get([this.row.id, ...path]),
    );
  }
  async list<T>(...path: string[]): Promise<T[]> {
    return request(
      this.db
        .transaction("data")
        .objectStore("data")
        .getAll(keys(this.row.id, ...path)),
    );
  }
  async drop(...path: string[]) {
    const tx = this.db.transaction("data", "readwrite");
    tx.objectStore("data").delete(keys(this.row.id, ...path));
    await done(tx);
  }
  append(message: GroupChatMessage) {
    return this.put(["chat", message.id], message);
  }
  close(keep = false) {
    this.secret.fill(0);
    if (keep) return;
    const tx = this.db.transaction(["vault", "data"], "readwrite");
    tx.objectStore("vault").delete(this.row.id);
    tx.objectStore("data").delete(keys(this.row.id));
  }
}
