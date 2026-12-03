/** The two participants can read these public hints before making any request. */
export type IntroductionOperator = {
  name: string;
  origin: string;
  key: string;
  store: string;
};
export type OperatorPair = [IntroductionOperator, IntroductionOperator];
export type OperatorService = { kind: "operators"; operators: OperatorPair };

export function operatorOrigin(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 512 || !URL.canParse(value))
    return false;
  const parsed = new URL(value);
  return parsed.protocol === "https:" && parsed.origin === value;
}
export function operatorName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 128 &&
    value.trim() === value &&
    !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value)
  );
}
export function operatorFields({
  name,
  origin,
  key,
  store,
}: IntroductionOperator) {
  return [name, origin, key, store];
}
export function readOperators(fields: unknown): OperatorPair {
  if (!Array.isArray(fields) || fields.length !== 2)
    throw Error("The invitation must name both introduction operators.");
  const read = (item: unknown): IntroductionOperator => {
    if (!Array.isArray(item) || item.length !== 4)
      throw Error("Invalid introduction operator.");
    const [name, directory, key, store] = item;
    if (
      !operatorName(name) ||
      !operatorOrigin(directory) ||
      !operatorOrigin(store) ||
      typeof key !== "string" ||
      !/^ed25519\.[A-Za-z0-9_-]{43}$/.test(key)
    )
      throw Error("Invalid introduction operator.");
    return { name, origin: directory, key, store };
  };
  const pair: OperatorPair = [read(fields[0]), read(fields[1])];
  if (
    pair[0].key === pair[1].key ||
    pair[0].origin === pair[1].origin ||
    pair[0].store === pair[1].store
  )
    throw Error(
      "Choose two distinct operator keys, directory addresses and stores.",
    );
  return pair;
}
export const operatorConsent = (pair: OperatorPair) =>
  "urn:p2party:introduction-operators:" +
  encodeURIComponent(JSON.stringify(pair.map(operatorFields)));

const storageKey = "p2party.introduction-operators.v1";
export function savedOperators(): OperatorService | undefined {
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved)
      return { kind: "operators", operators: readOperators(JSON.parse(saved)) };
  } catch {
    /* An incomplete preference cannot authorize a connection. */
  }
}
export function saveOperators(service?: OperatorService) {
  try {
    if (service)
      localStorage.setItem(
        storageKey,
        JSON.stringify(service.operators.map(operatorFields)),
      );
    else localStorage.removeItem(storageKey);
  } catch {
    /* The active room still has the selected pair. */
  }
}
