import { isPrivateGroupInviteFragment } from "@p2party/rooms";

// Routing needs only the public fragment prefix. The room bundle performs
// decoding and full invitation validation before contacting any service.
export const INVITE_FRAGMENT = "#invite=";
export const isRoomInviteFragment = (fragment: string) =>
  fragment.startsWith(INVITE_FRAGMENT) ||
  isPrivateGroupInviteFragment(fragment);

/** When a room has no reusable invitation, its fragment names it in this tab. */
export const localRoomId = (fragment: string) =>
  /^#room=([0-9a-f]{32})$/.exec(fragment)?.[1];
