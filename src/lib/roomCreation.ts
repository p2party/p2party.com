import { resolveRoomLookup } from "../hooks/useRoomLookup";
import { introductionLookupConsent } from "./introductionLookup";
import {
  operatorConsent,
  savedOperators,
  type OperatorPair,
} from "./introductionOperators";
import { previewPrivateGroup } from "./openPrivateGroup";
import { openPeerRoom } from "./peerRoom";
import { roomConfiguration } from "./roomConnection";
import { lookupConsent } from "./roomLookup";
import { acceptServerTerms } from "./serverNotice";

/** The address lookup a new room would use, and whose terms that involves. */
export async function previewRoomLookup(pair?: OperatorPair) {
  const { policy, selected, afterIntroduction } = await resolveRoomLookup(
    roomConfiguration("blind", {
      service: pair ? { kind: "operators", operators: pair } : undefined,
    }),
  );
  return {
    session: { policy, selected, afterIntroduction },
    consent: selected
      ? lookupConsent(selected)
      : afterIntroduction
        ? [introductionLookupConsent(afterIntroduction)]
        : [],
  };
}

/** What Create shows and does, loaded with the room it opens. */
export async function prepareRoomCreation() {
  const operators = savedOperators()?.operators;
  const preview = await previewPrivateGroup(operators);
  return {
    introducers: operators?.map(({ name, origin, store }) => ({
      name,
      origin,
      store,
    })),
    lookupName: preview.session.selected?.name,
    /** The agreement beside Create covers every server this room uses. */
    open() {
      for (const endpoint of new Set([
        ...(operators
          ? [
              ...operators.flatMap((p) => [p.origin, p.store]),
              operatorConsent(operators),
            ]
          : []),
        ...preview.consent,
      ]))
        acceptServerTerms(endpoint);
      openPeerRoom({ kind: "create", initialLookup: preview.session });
    },
  };
}
export type RoomCreation = Awaited<ReturnType<typeof prepareRoomCreation>>;
