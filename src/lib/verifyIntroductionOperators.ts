import type { ServerDescriptor } from "p2party/session";
import { RoomRefusal } from "./inviteProblems";
import {
  operatorFields,
  operatorName,
  operatorOrigin,
  readOperators,
  type IntroductionOperator,
  type OperatorPair,
} from "./introductionOperators";

type Proposed = Pick<IntroductionOperator, "origin" | "name">;
function fromDescriptor(
  entry: ServerDescriptor,
  primary: boolean,
): IntroductionOperator {
  const store = entry.roles.introduce?.url;
  if (!store) throw Error("The server has no introduction role.");
  return {
    name: entry.operator.name,
    origin: entry.origin,
    key: entry.operator.key,
    store,
    ...(primary &&
      entry.roles.lookup?.urls[0] && { lookup: entry.roles.lookup.urls[0] }),
  };
}
export async function resolveOperators(
  proposed: [Proposed, Proposed],
  signal: AbortSignal,
  checked?: (entries: ServerDescriptor[]) => void,
) {
  if (
    proposed[0].origin === proposed[1].origin ||
    proposed.some((p) => !operatorName(p.name) || !operatorOrigin(p.origin))
  )
    throw Error("Enter both operator names and two different HTTPS origins.");
  const { loadDirectory } = await import("p2party/session");
  const entries = await loadDirectory(
    proposed.map((p) => p.origin),
    signal,
  );
  const pair = readOperators(
    proposed.map((p, index) => {
      const entry = entries.find(
        (d) => d.origin === p.origin && d.operator.name === p.name,
      );
      if (!entry)
        throw new RoomRefusal(
          "The signed directory entry did not confirm the operator name and origin.",
        );
      return operatorFields(fromDescriptor(entry, index === 0));
    }),
  );
  const { cacheCheckedOperators } = await import("./roomLookup");
  cacheCheckedOperators(entries);
  checked?.(entries);
  return pair;
}

export async function verifyOperators(pair: OperatorPair, signal: AbortSignal) {
  let entries: ServerDescriptor[] = [];
  const fresh = await resolveOperators(pair, signal, (checked) => {
    entries = checked;
  });
  if (pair.some((p, i) => fresh[i].key !== p.key || fresh[i].store !== p.store))
    throw new RoomRefusal("This invitation changed. Ask for a new link.");
  await Promise.all(
    pair.map(async ({ store }) => {
      const response = await fetch(store + "/service/terms", {
        signal: AbortSignal.any([signal, AbortSignal.timeout(6000)]),
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
      });
      if (!response.ok || (await response.json()).splitStoreVersion !== 1)
        throw new RoomRefusal(
          "This link’s introduction servers can’t introduce you. Ask for a new link.",
        );
    }),
  );
  return entries;
}
