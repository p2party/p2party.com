import { useEffect } from "react";
import { useLocation } from "react-router";
import { nameFromRoomLink } from "../lib/namedRoomLink";
import { openedNamedRoom } from "../lib/roomConnection";
import { useHydrated } from "./useHydrated";

/** URL fragments are available on the device after the page hydrates. */
export function useInvitedRoomName() {
  const { hash } = useLocation();
  const name = useHydrated() ? nameFromRoomLink(hash) : "";
  useEffect(() => {
    if (name) openedNamedRoom();
  }, [name]);
  return name;
}
