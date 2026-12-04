import { useEffect, useMemo, useState } from "react";
import type { ServerDescriptor } from "p2party/session";
import type { PrivateOptions } from "../lib/roomConnection";
import { hasServerConsent } from "../lib/serverNotice";
import {
  automaticLookup,
  cachedLookupDirectory,
  lookupConsent,
  previewIntroductionLookup,
  roomIntroducers,
  roomLookupHints,
  selectRoomLookup,
  shareableLookups,
  type RoomLookupPolicy,
  type RoomLookupSession,
} from "../lib/roomLookup";

export async function resolveRoomLookup(
  config: PrivateOptions,
  policy: RoomLookupPolicy = automaticLookup,
  quiet = false,
  previous?: RoomLookupSession,
  inspected?: ServerDescriptor,
  verify?: () => Promise<void>,
) {
  await verify?.();
  const entries = await cachedLookupDirectory();
  if (inspected && !entries.some((d) => d.origin === inspected.origin))
    entries.push(inspected);
  const hints = roomLookupHints(entries);
  const localIntroductions = roomIntroducers(config, entries);
  const introductions = localIntroductions && [
    ...localIntroductions,
    ...(policy.exclude ?? previous?.policy.exclude ?? []),
  ];
  const permitted = (hint: (typeof hints)[number]) =>
    !quiet || lookupConsent(hint).every(hasServerConsent);
  const eligible = hints.filter((hint) =>
    selectRoomLookup({ mode: "pin", hint }, hints, introductions),
  );
  const roomPolicy: RoomLookupPolicy =
    !config.lookup || policy.mode === "never"
      ? { mode: "never" }
      : (previous?.policy ??
        (policy === automaticLookup
          ? { mode: "auto", hints: shareableLookups(eligible) }
          : policy));
  const selected = previous
    ? (previous.selected &&
        roomPolicy.mode !== "never" &&
        selectRoomLookup(
          { mode: "pin", hint: previous.selected },
          hints,
          introductions,
          undefined,
          undefined,
          permitted,
        )) ||
      undefined
    : selectRoomLookup(
        roomPolicy,
        hints,
        introductions,
        undefined,
        undefined,
        permitted,
      );
  // A standalone offer has no outer booking contact. Carry the original
  // room's exclusions so a fresh guest's directory cannot re-enable its introducer.
  const carriedPolicy: RoomLookupPolicy = !introductions
    ? { mode: "never" }
    : introductions.length && roomPolicy.mode !== "never"
      ? {
          ...roomPolicy,
          exclude: [
            ...new Map(introductions.map((i) => [i.origin, i])).values(),
          ],
        }
      : roomPolicy;
  // Only a hosted introduction can activate this alternative. A saved choice
  // records what was disclosed; it is never evidence of a current request.
  const afterIntroduction =
    selected || previous?.selected
      ? undefined
      : previewIntroductionLookup(config, roomPolicy);
  return {
    policy: roomPolicy,
    carriedPolicy,
    selected,
    afterIntroduction,
    eligible,
  };
}

type RoomLookupChoice = RoomLookupSession & {
  carriedPolicy?: RoomLookupPolicy;
  eligible: ReturnType<typeof roomLookupHints>;
  error?: string;
};
export function useRoomLookup(
  config: PrivateOptions,
  policy: RoomLookupPolicy = automaticLookup,
  quiet = false,
  previous?: RoomLookupSession,
  inspected?: ServerDescriptor,
  verify?: () => Promise<void>,
  pending = false,
) {
  const args = useMemo(
    () => ({ config, policy, quiet, previous, inspected, verify, pending }),
    [config, policy, quiet, previous, inspected, verify, pending],
  );
  const [result, setResult] = useState<{
    args: typeof args;
    choice: RoomLookupChoice;
  }>();
  useEffect(() => {
    if (pending) return;
    let active = true;
    void resolveRoomLookup(
      config,
      policy,
      quiet,
      previous,
      inspected,
      verify,
    ).then(
      (choice) => {
        if (active) setResult({ args, choice });
      },
      () => {
        if (active)
          setResult({
            args,
            choice: {
              policy: { mode: "never" },
              eligible: [],
              error:
                "The invitation’s lookup policy could not be verified. Ask the inviter for a fresh link.",
            },
          });
      },
    );
    return () => {
      active = false;
    };
  }, [args, config, policy, quiet, previous, inspected, verify, pending]);
  return result?.args === args ? result.choice : undefined;
}
