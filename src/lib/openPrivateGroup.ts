import type { RoomLookupSession } from "./roomLookup";
import type { OperatorPair } from "./introductionOperators";
import { LOOKUP_DIRECTORY_KEY } from "./privateGroupInviteRoute";
import {
  introductionLookup,
  introductionLookupConsent,
} from "./introductionLookup";
export const PRIVATE_GROUP_HOST_EVENT = "p2party:host-private-group";
export const loadGroup = () => import("../components/PrivateGroupDialog");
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
    // A cold or storage-blocked browser can create a room without lookup.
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
