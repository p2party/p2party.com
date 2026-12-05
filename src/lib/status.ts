import status from "../content/status.json";

/**
 * What p2party can do, and in what state, from src/content/status.json.
 * /developers/ renders the rooms part of this one list, and no page keeps its
 * own. The roadmap states its plans in prose and does not render the list.
 */
export type CapabilityState = "live" | "tested-locally" | "planned";
export type CapabilityTopic = "rooms" | "ledger" | "project";

export interface Capability {
  id: string;
  state: CapabilityState;
  topic: CapabilityTopic;
  title: string;
  /** One plain line. */
  description: string;
  /** Where the claim is shown: a slashed site path or an https URL. */
  evidence: string;
  /** The evidence link's text. */
  evidenceLabel: string;
}

export const capabilities = status as Capability[];

export const STATES: readonly CapabilityState[] = [
  "live",
  "tested-locally",
  "planned",
];

export const STATE_LABELS: Record<CapabilityState, string> = {
  live: "Live on the public service",
  "tested-locally": "Tested on our own machines",
  planned: "Planned",
};

export const capabilitiesIn = (
  state: CapabilityState,
  topics?: readonly CapabilityTopic[],
) =>
  capabilities.filter(
    (item) =>
      item.state === state &&
      (topics === undefined || topics.includes(item.topic)),
  );
