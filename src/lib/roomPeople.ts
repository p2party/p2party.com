/**
 * Who is in the room, counted the way a visitor counts: themselves and the
 * others. The menus used to print the reachable peers plus one as a count of
 * connected peers, so someone alone in a new room read that one peer was
 * connected and looked for the person they were connected to.
 *
 * `reachable` are the others a message would reach now; `connecting` are the
 * others the server has introduced whose secure connection is not ready yet.
 */
export const peopleHere = (reachable: number, connecting: number): string => {
  const others =
    reachable === 0
      ? "Only you"
      : `You and ${String(reachable)} other${reachable === 1 ? "" : "s"}`;
  return connecting > 0
    ? `${others} · ${String(connecting)} connecting`
    : others;
};

/**
 * The room tab's title: the same count, between the page's name and the
 * site's, as the other pages' titles are. Only counts go in: the tab strip,
 * the window list and history show the title, so nothing about the room
 * itself may.
 */
export const roomTitle = (reachable: number, connecting: number): string =>
  `Room · ${peopleHere(reachable, connecting)} · p2party`;

/** How a room labels someone who gave no name: the start of their identity. */
export const shortPeerId = (id: string) => id.slice(0, 8);

/** The menus' heading for that count. */
export const PEOPLE_HERE_LABEL = "People in this room";
