import type { RoomLookupSession } from "./roomLookup";
export const PRIVATE_GROUP_HOST_EVENT = "p2party:host-private-group";
export const loadGroup = () => import("../components/PrivateGroupDialog");
export type PrivateGroupRequest = {
  namedRoom: boolean;
  configure: boolean;
  initialLookup?: RoomLookupSession;
};
export function openPrivateGroupHost(
  namedRoom: boolean,
  configure = false,
  initialLookup?: RoomLookupSession,
) {
  window.dispatchEvent(
    new CustomEvent(PRIVATE_GROUP_HOST_EVENT, {
      detail: { namedRoom, configure, initialLookup },
    }),
  );
}
