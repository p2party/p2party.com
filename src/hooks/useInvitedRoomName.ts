import { useLocation } from "react-router";
import { nameFromRoomLink } from "../lib/namedRoomLink";
import { useHydrated } from "./useHydrated";

/** URL fragments are available on the device after the page hydrates. */
export function useInvitedRoomName() {
  const { hash } = useLocation();
  return useHydrated() ? nameFromRoomLink(hash) : "";
}
