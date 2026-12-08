/**
 * Everything a room kept by its members loads, as one chunk: the room itself,
 * what Create shows before it, and the operator form in Settings. A page
 * that opens no such room requests none of it.
 */
import { createElement, lazy, Suspense, type ComponentProps } from "react";
import Room from "../components/PeerRoom";
import { installRoomByteEncoding } from "./roomByteEncoding";
installRoomByteEncoding();

export { shareableRoomInvitation } from "./roomInvitation";
const Recovery = lazy(async () => ({
  default: (await import("../components/RoomEntry")).RoomEntry,
}));
export const PeerRoom = (props: ComponentProps<typeof Room>) =>
  createElement(Room, {
    ...props,
    hostedEntry: createElement(
      Suspense,
      { fallback: null },
      createElement(Recovery),
    ),
  });
export { default as IntroductionOperatorSettings } from "../components/IntroductionOperatorSettings";
export { prepareRoomCreation, previewRoomLookup } from "./roomCreation";
