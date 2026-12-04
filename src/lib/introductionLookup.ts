import pilot from "../../vendor/rendezvous-pilot.json";
import type { BlindService } from "./roomConnection";

export const DEFAULT_STUN_URLS = ["stun:stun.p2party.com:3478"];

/** What can be disclosed locally before the operator has seen this join. */
export type IntroductionLookup = {
  origin: string;
  name: string;
  store: string;
  key?: string;
  url?: string;
};

export function introductionLookup(
  service?: BlindService,
): IntroductionLookup | undefined {
  if (service?.kind === "custom") return;
  if (service?.kind === "operators") {
    const { origin, name, key, store } = service.operators[0];
    return { origin, name, key, store };
  }
  return {
    origin: pilot.stores[0],
    store: pilot.stores[0],
    name: pilot.operator,
    url: DEFAULT_STUN_URLS[0],
  };
}

export function introductionLookupConsent(operator: IntroductionLookup) {
  return (
    "urn:p2party:lookup-after-introduction:v1:" +
    encodeURIComponent(
      JSON.stringify([
        operator.origin,
        operator.store,
        operator.name,
        operator.key ?? null,
        operator.url ?? null,
      ]),
    )
  );
}
