/** Keep a room reload claim with the tab that owns it. */
import {
  localRoomId,
  protocolRoomFragment,
  siteRoomFragment,
} from "./roomRoutes";
import { rememberRoom, forgetRememberedRoom } from "./rememberRoom";
import { isRoomPath } from "../pages/routeTable";
import { isWordsSeat, type PeerRoomRequest } from "./peerRoom";
import {
  BLIND_GROUP_INVITE_PREFIX,
  GROUP_HANDOFF_KEY,
  GroupReload,
  ROLLING_VERSION,
  readVaultClaim,
  roomPublicOrigin,
  type BlindService,
  type GroupCheckpoint,
  type RoomLookupSession,
  type VaultClaim,
} from "@p2party/rooms";

/** How long a reloaded tab may resume a room it had open. */
export const ROOM_RELOAD_MINUTES = 15;
/** The vault's lifetime, for GroupReload.create and GroupReload.restore. */
export const ROOM_RELOAD = { lifetimeMs: ROOM_RELOAD_MINUTES * 60_000 };

export const OFFLINE_RELOAD = { lifetimeMs: 24 * 60 * 60_000 };
export const reloadLifetime = (offlineTexts?: boolean) =>
  offlineTexts === true ? OFFLINE_RELOAD : ROOM_RELOAD;

export const roomReloadDeadline = () => Date.now() + ROOM_RELOAD.lifetimeMs;
export const freshRoomReload = (expires: number) =>
  Number.isSafeInteger(expires) &&
  expires > Date.now() &&
  expires <= roomReloadDeadline();

// Both APIs expose the navigation kind without reading the original invite URL.
export function isDocumentReload() {
  const kind = window.navigation?.activation?.navigationType;
  if (kind) return kind === "reload";
  return performance.navigation?.type === 1;
}

type TabHandoff = VaultClaim & {
  offlineTexts?: boolean;
  firstUnread?: number;
  background?: boolean;
  historyKey?: string;
  consentGeneration?: string;
  lookupSession?: RoomLookupSession;
  path: string;
  custom?: Extract<BlindService, { kind: "custom" | "operators" }>;
  discovery: "blind" | "exchange";
  recovery: boolean;
  lookup: boolean;
  inviterOnly: boolean;
};
/** A member's room, as its tab left it. */
export type GroupHandoff = TabHandoff & { state: GroupCheckpoint };
/**
 * A join this tab had not seen through: the invitation, and until when
 * the room may still hold a seat for the identity kept with it. The tab
 * returns as that identity, so a room that had already added it gives it
 * the same seat.
 */
export type SeatHandoff = TabHandoff & {
  joining: { version: typeof ROLLING_VERSION; link: string; until: number };
};
type SavedHandoff = GroupHandoff | SeatHandoff;
export function requestForHandoff(handoff: SavedHandoff): PeerRoomRequest {
  if ("state" in handoff) return { kind: "restore", handoff };
  if (isWordsSeat(handoff))
    return { kind: "door", ...handoff.words, seat: handoff };
  return {
    kind: "join",
    fragment: siteRoomFragment(new URL(handoff.joining.link).hash),
    seat: handoff,
  };
}
/** What the vault and the tab add to a handoff. */
type TabFields = keyof VaultClaim | "path" | "historyKey";
const formatOf = (h: Partial<GroupHandoff & SeatHandoff>) =>
  h.state?.version ?? h.joining?.version;
/** The invitation a saved tab came in by, in its certified form. */
const linkOf = (h: Partial<GroupHandoff & SeatHandoff>) =>
  h.state?.introduction?.link ?? h.joining?.link;

function liveHandoffs(): SavedHandoff[] {
  const raw = sessionStorage.getItem(GROUP_HANDOFF_KEY);
  if (!raw) return [];
  const saved = JSON.parse(raw);
  // A pre-upgrade document stored one reload claim in the same slot.
  return (Array.isArray(saved) ? saved : [saved]).filter(
    (h) =>
      h &&
      (!h.joining || freshRoomReload(h.joining.until)) &&
      readVaultClaim(h, reloadLifetime(h.offlineTexts)) !== undefined &&
      formatOf(h) === ROLLING_VERSION,
  );
}
function keepHandoffs(entries: SavedHandoff[]) {
  if (entries.length)
    sessionStorage.setItem(
      GROUP_HANDOFF_KEY,
      JSON.stringify(entries.length === 1 ? entries[0] : entries),
    );
  else sessionStorage.removeItem(GROUP_HANDOFF_KEY);
}

/** Vaults whose record this document has opened. A record stays in the
 * tab's storage until its room is back, so that a second reload during the
 * reconnection finds it; one document still opens it once. */
const taken = new Set<string>();

/**
 * Keep this tab's room, or its join, where a reload of this tab finds it:
 * what `vault.handoff(state)` did in 0.24.1. False when the vault has
 * expired or the tab cannot keep it.
 *
 * With `renew`, the record replaces the one this document is restoring
 * from, under the vault's new claim: it is for the next document only.
 */
export function saveGroupHandoff(
  vault: GroupReload,
  state: Omit<GroupHandoff, TabFields> | Omit<SeatHandoff, TabFields>,
  renew = false,
  explicit = false,
): boolean {
  try {
    const snapshot = vault.snapshot(state);
    if (!snapshot) return false;
    const entry = {
      ...snapshot,
      background: !isRoomPath(location.pathname),
      path: location.pathname + location.search,
      historyKey: window.navigation?.currentEntry?.key,
    } as SavedHandoff;
    if (explicit) {
      if (!("state" in entry) || !rememberRoom(entry, true)) return false;
      // Do not keep a second way to open the saved seat in tab history.
      try {
        keepHandoffs(liveHandoffs().filter((h) => h.id !== entry.id));
      } catch {
        // A disabled session store cannot prevent an explicit device save.
      }
      taken.add(entry.id);
      return true;
    }
    keepHandoffs([...liveHandoffs().filter((h) => h.id !== entry.id), entry]);
    if (!renew) {
      taken.delete(entry.id);
      if ("state" in entry && entry.offlineTexts) rememberRoom(entry);
    }
    return true;
  } catch {
    return false;
  }
}

export function takeGroupHandoff(
  fragment = location.hash,
  traversed = false,
  background = false,
): SavedHandoff | undefined {
  try {
    const saved = liveHandoffs();
    const navigation = window.navigation;
    const here = navigation?.currentEntry?.key;
    const path = location.pathname + location.search;
    const state = window.history.state;
    const groupId =
      localRoomId(fragment) ??
      (fragment && state?.roomBoundFragment === fragment
        ? state.roomGroupId
        : undefined);
    const match = saved.findLast((h) => {
      if (taken.has(h.id)) return false;
      if (background && !h.background) return false;
      if (groupId && "state" in h) {
        return (
          h.state.groupId === groupId &&
          h.path === path &&
          (h.historyKey
            ? here === h.historyKey
            : isDocumentReload() && state?.roomBoundFragment === fragment)
        );
      }
      if (fragment) {
        // A new child tab can inherit a copy of sessionStorage. It cannot
        // inherit the opener's same-origin navigation history entry key.
        return (
          protocolRoomFragment(fragment).startsWith(
            "#" + BLIND_GROUP_INVITE_PREFIX,
          ) &&
          linkOf(h) ===
            roomPublicOrigin() + "/" + protocolRoomFragment(fragment) &&
          ((!!h.historyKey &&
            navigation
              ?.entries()
              .some((entry) => entry.key === h.historyKey)) ||
            (!h.historyKey &&
              h.path === path &&
              isDocumentReload() &&
              window.history.state?.roomGuestAddress === true))
        );
      }
      return (
        h.path === path &&
        (isDocumentReload() ||
          traversed ||
          navigation?.activation?.navigationType === "traverse") &&
        (h.historyKey ? here === h.historyKey : isDocumentReload())
      );
    });
    if (match) {
      taken.add(match.id);
      if (match.offlineTexts)
        void forgetRememberedRoom(match.id).catch(() => {});
    }
    return match;
  } catch {
    /* An unavailable or malformed checkpoint cannot authorize a member. */
  }
  return undefined;
}

/** Forget the record of a vault that this tab closed for good, or that
 * would not open. */
export function dropGroupHandoff(id: string) {
  void forgetRememberedRoom(id).catch(() => {});
  try {
    keepHandoffs(liveHandoffs().filter((h) => h.id !== id));
  } catch {
    /* Tab storage can be disabled. */
  }
}
