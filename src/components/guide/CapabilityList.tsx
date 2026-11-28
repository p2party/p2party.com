import { Link } from "../link";
import {
  capabilitiesIn,
  STATE_LABELS,
  STATES,
  type CapabilityState,
  type CapabilityTopic,
} from "../../lib/status";

/**
 * Capabilities from src/content/status.json, one list per state, inside a
 * guide's article. The state names are h3s under the guide's own h2.
 */
export function CapabilityList({
  states = STATES,
  topics,
}: {
  states?: readonly CapabilityState[];
  topics?: readonly CapabilityTopic[];
}) {
  return states.map((state) => {
    const items = capabilitiesIn(state, topics);
    if (items.length === 0) return null;
    return (
      <section key={state} aria-label={STATE_LABELS[state]}>
        <h3>{STATE_LABELS[state]}</h3>
        <ul>
          {items.map((item) => (
            <li key={item.id}>
              <strong>{item.title}.</strong> {item.description}{" "}
              <Link href={item.evidence}>{item.evidenceLabel}</Link>
            </li>
          ))}
        </ul>
      </section>
    );
  });
}
