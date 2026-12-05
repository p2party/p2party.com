import type { OperatorPair } from "./introductionOperators";
import { LOOKUP_DIRECTORY_KEY } from "./privateGroupInviteRoute";
import {
  introductionLookup,
  introductionLookupConsent,
} from "./introductionLookup";
import type { RoomLookupSession } from "./roomLookup";
export const loadGroup = () => import("./peerRoomCode");
export type PrivateRoomPreview = {
  session: RoomLookupSession;
  consent: string[];
};
export async function previewPrivateGroup(
  pair?: OperatorPair,
): Promise<PrivateRoomPreview> {
  try {
    if (localStorage.getItem(LOOKUP_DIRECTORY_KEY)) {
      const { previewRoomLookup } = await loadGroup();
      return await previewRoomLookup(pair);
    }
  } catch {
    // A cold or storage-blocked browser can still disclose its chosen introduction operator locally.
  }
  const afterIntroduction = introductionLookup(
    pair ? { kind: "operators", operators: pair } : undefined,
  );
  return {
    session: { policy: { mode: "auto", hints: [] }, afterIntroduction },
    consent: afterIntroduction
      ? [introductionLookupConsent(afterIntroduction)]
      : [],
  };
}
