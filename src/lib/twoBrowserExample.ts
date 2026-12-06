/**
 * The developers page's two-browser example, with our signaling server as
 * the signed server directory lists it, so the page never pins an operator
 * key of its own. The page fills it from the bundled directory; the e2e
 * check (e2e/developers-example.mjs) fills it from its local servers'.
 *
 * It imports nothing, so the e2e check runs it under Node as it is.
 */
export type SignalInstance = {
  origin: string;
  operator: { key: string };
  roles: { signal?: { url: string } };
};

/** The example's source with the first signal-role instance filled in. */
export function fillTwoBrowserExample(
  source: string,
  instances: readonly SignalInstance[],
): string {
  const ours = instances.find((instance) => instance.roles.signal);
  if (!ours) throw new Error("The directory lists no signaling server");
  const { origin, operator, roles } = ours;
  const instance = JSON.stringify(
    {
      origin,
      operator: { key: operator.key },
      roles: { signal: roles.signal },
    },
    null,
    2,
  ).replaceAll("\n", "\n  ");
  return source.replace("{{signal.instance}}", instance);
}
