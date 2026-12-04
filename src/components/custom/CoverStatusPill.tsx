import { Badge } from "../badge";

import { useRoom } from "../../hooks/useRoom";

import type { RoomCoverStatus } from "../../protocol/v4";

type AggregateCoverStatus =
  "idle" | "starting" | "active" | "degraded" | "suspended";

/**
 * The room-level claim is the WORST live edge: cover is only "active" when
 * every connected peer edge reports active, and a browser-imposed gap
 * ("suspended") always wins. No edges (or only terminal "stopped" edges)
 * never claims cover at all.
 */
const aggregateCoverStatus = (
  statuses: readonly RoomCoverStatus[],
): AggregateCoverStatus => {
  const live = statuses.filter((status) => status !== "stopped");
  if (live.length === 0) return "idle";
  if (live.includes("suspended")) return "suspended";
  if (live.includes("degraded")) return "degraded";
  if (live.includes("starting")) return "starting";
  return "active";
};

/** Only a problem earns a pill; a healthy or idle schedule shows nothing. */
const PILL: Partial<
  Record<AggregateCoverStatus, { color: "orange" | "red"; text: string }>
> = {
  degraded: { color: "orange", text: "Sending unevenly" },
  suspended: { color: "red", text: "Sending paused" },
};

/**
 * Scheduled-cover trouble for the current room, from the library's per-edge
 * CoverScheduler reports. Renders nothing in immediate rooms or when the
 * schedule is running as it should.
 */
const CoverStatusPill = () => {
  const { roomPolicy, coverStatusByPeer } = useRoom({
    subscribeToMessages: false,
  });

  if (roomPolicy.coverMode !== "scheduled") return null;

  const statuses = Object.values(coverStatusByPeer);
  const aggregate = aggregateCoverStatus(statuses);
  const pill = PILL[aggregate];
  if (!pill) return null;
  const liveEdges = statuses.filter((status) => status !== "stopped").length;

  return (
    <Badge
      color={pill.color}
      title={`${String(liveEdges)} connection${liveEdges === 1 ? "" : "s"} on this room’s sending schedule`}
      aria-live='polite'
      className='rounded-none border-2 border-zinc-950 font-mono text-[10px] font-bold tracking-[0.1em] whitespace-nowrap uppercase dark:border-zinc-200'
    >
      {pill.text}
    </Badge>
  );
};

export default CoverStatusPill;
