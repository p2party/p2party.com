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

// "Has this tree been hydrated yet?" as an external store. It never changes
// after the first client render, so there is nothing to subscribe to.
const subscribeNever = () => () => undefined;
const getHydrated = () => true;
const getHydratedOnServer = () => false;

const PENDING: RoomInviteResolution = { kind: "pending" };

export const RoomInviteProvider = ({ children }: PropsWithChildren) => {
  const location = useLocation();
  // Resolved only once there is a document, never during the first render. The
  // fragment carrying the room capability is invisible to the build --
  // fragments are not sent to servers -- so resolving eagerly made the
  // prerendered /r an error page ("Room invitation fragment is missing"), and
  // made the server's markup disagree with the first render of every real
  // invite link. Server and first client render both say "pending", then the
  // store flips and the real answer arrives on the very next render.
  const hydrated = useSyncExternalStore(
    subscribeNever,
    getHydrated,
    getHydratedOnServer,
  );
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
    hash: string;
    resolution: RoomInviteResolution;
  } | null>(null);
  useEffect(() => {
    if (immediate.kind !== "lookup") return;
    let current = true;
    const hash = location.hash;
    void lookUpLocalRoom(
      immediate.localId,
      () => localStorage,
      p2party.getAllExistingRooms,
    )
      .catch((cause: unknown): RoomInviteResolution => {
        // IndexedDB errors can carry user data. Log only the error class.
        console.warn(
          "Saved rooms could not be read",
          cause instanceof Error ? cause.name : "StorageError",
        );
        return { kind: "invalid", problem: "not-saved" };
      })
      .then((resolution) => {
        if (current) setLookedUp({ hash, resolution });
      });
    return () => {
      current = false;
    };
  }, [immediate, location.hash]);

  const resolution =
    immediate.kind !== "lookup"
      ? immediate
      : lookedUp?.hash === location.hash
        ? lookedUp.resolution
        : PENDING;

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
