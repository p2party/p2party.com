import { resolveRoomLookup } from "../hooks/useRoomLookup";
import {
  introductionLookup,
  introductionLookupConsent,
  LOOKUP_DIRECTORY_KEY,
  operatorConsent,
  savedOperators,
  type OperatorPair,
  lookupConsent,
} from "@p2party/rooms";
import { openPeerRoom } from "./peerRoom";
import { roomConfiguration } from "./roomConnection";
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

/**
 * What a new room would disclose. A browser that has never chosen an address
 * lookup, or cannot read its storage, still discloses its introduction
 * operator, read on this device.
 */
async function previewNewRoom(pair?: OperatorPair) {
  try {
    if (localStorage.getItem(LOOKUP_DIRECTORY_KEY))
      return await previewRoomLookup(pair);
  } catch {
    // Storage is blocked: fall through to the introduction alone.
  }
  const afterIntroduction = introductionLookup(
    pair ? { kind: "operators", operators: pair } : undefined,
  );
  return {
    session: {
      policy: { mode: "auto" as const, hints: [] },
      selected: undefined,
      afterIntroduction,
    },
    consent: afterIntroduction
      ? [introductionLookupConsent(afterIntroduction)]
      : [],
  };
}

/** What Create shows and does, loaded with the room it opens. */
export async function prepareRoomCreation() {
  const operators = savedOperators()?.operators;
  const preview = await previewNewRoom(operators);
  return {
    introducers: operators?.map(({ name, origin, store }) => ({
      name,
      origin,
      store,
    })),
    lookupName: preview.session.selected?.name,
    /** The agreement beside Create covers every server this room uses. */
    open(words: boolean) {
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
      openPeerRoom({ kind: "create", initialLookup: preview.session, words });
    },
  };
}
export type RoomCreation = Awaited<ReturnType<typeof prepareRoomCreation>>;
