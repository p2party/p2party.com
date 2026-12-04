import {
  prepareRoomUiTag,
  subscribeToRoomPurge,
  tryRoomUiTag,
} from "../protocol/roomUiKeys";
import { openedNamedRoom } from "../lib/roomConnection";
import { useHydrated } from "./useHydrated";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { useLocation } from "react-router";

import p2party from "../protocol/sdk";
import {
  lookUpLocalRoom,
  resolveRoomAddress,
} from "../protocol/localRoomAddress";
import type { RoomInviteResolution } from "../protocol/roomAccess";

import type { PropsWithChildren } from "react";

const RoomInviteContext = createContext<RoomInviteResolution | undefined>(
  undefined,
);

const PENDING: RoomInviteResolution = { kind: "pending" };
const PURGED: RoomInviteResolution = { kind: "invalid", problem: "not-saved" };

export const RoomInviteProvider = ({ children }: PropsWithChildren) => {
  const location = useLocation();
  // Resolved only once there is a document, never during the first render. The
  // fragment carrying the room capability is invisible to the build --
  // fragments are not sent to servers -- so resolving eagerly made the
  // prerendered /r an error page ("Room invitation fragment is missing"), and
  // made the server's markup disagree with the first render of every real
  // invite link. Server and first client render both say "pending", then the
  // store flips and the real answer arrives on the very next render.
  const hydrated = useHydrated();
  const immediate = useMemo(
    () =>
      hydrated
        ? resolveRoomAddress(location.pathname, location.hash, location.search)
        : PENDING,
    [hydrated, location.hash, location.pathname, location.search],
  );

  // A local address this page has not opened yet is looked up among the
  // rooms the SDK saved in this browser. Keyed by the address, so an answer
  // for one address is never shown for another.
  const [lookedUp, setLookedUp] = useState<{
    input: typeof immediate;
    resolution: RoomInviteResolution;
  } | null>(null);
  useEffect(() => {
    if (immediate.kind !== "lookup" && immediate.kind !== "valid") return;
    let current = true;
    const load =
      immediate.kind === "valid"
        ? prepareRoomUiTag(immediate.roomUrl).then(() => immediate)
        : lookUpLocalRoom(
            immediate.localId,
            () => localStorage,
            p2party.getAllExistingRooms,
          );
    void load
      .catch((cause: unknown): RoomInviteResolution => {
        // IndexedDB errors can carry user data. Log only the error class.
        console.warn(
          "Saved rooms could not be read",
          cause instanceof Error ? cause.name : "StorageError",
        );
        return { kind: "invalid", problem: "not-saved" };
      })
      .then((resolution) => {
        if (current) setLookedUp({ input: immediate, resolution });
      });
    return () => {
      current = false;
    };
  }, [immediate, location.hash]);

  const resolved =
    immediate.kind !== "lookup" && immediate.kind !== "valid"
      ? immediate
      : lookedUp?.input === immediate
        ? lookedUp.resolution
        : PENDING;
  const prepared = useSyncExternalStore(
    subscribeToRoomPurge,
    () => resolved.kind === "valid" && !!tryRoomUiTag(resolved.roomUrl),
    () => false,
  );
  const resolution = resolved.kind === "valid" && !prepared ? PURGED : resolved;

  const openedRoom =
    resolution.kind === "valid" ? resolution.roomUrl : undefined;
  useEffect(() => {
    if (openedRoom) openedNamedRoom(openedRoom);
  }, [openedRoom]);
  return (
    <RoomInviteContext.Provider value={resolution}>
      {children}
    </RoomInviteContext.Provider>
  );
};

// The provider and its paired hook intentionally share this private context.
// eslint-disable-next-line react-refresh/only-export-components
export const useRoomInvite = (): RoomInviteResolution => {
  const resolution = useContext(RoomInviteContext);
  if (resolution === undefined)
    throw new Error("useRoomInvite must be used inside RoomInviteProvider");
  return resolution;
};
