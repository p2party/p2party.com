/**
 * Everything a room kept by its members loads, as one chunk: the room itself,
 * what Create shows before it, and the operator form in Settings. A page
 * that opens no such room requests none of it.
 */
export { default as PeerRoom } from "../components/PeerRoom";
export { default as IntroductionOperatorSettings } from "../components/IntroductionOperatorSettings";
export { prepareRoomCreation, previewRoomLookup } from "./roomCreation";
