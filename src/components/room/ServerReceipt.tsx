import { useId } from "react";

import { SidebarHeading } from "../sidebar";

import type { Sighting } from "../../lib/receipt";

/**
 * Who sees what in this room, for each server it uses. It sits inside the
 * sidebar's Server, closed, so it costs the room nothing until someone asks.
 */
export function ServerReceipt({ lines }: { lines: Sighting[] }) {
  const id = useId();
  return (
    <section className='server-receipt' aria-labelledby={id}>
      <SidebarHeading id={id}>Who sees what</SidebarHeading>
      <dl>
        {lines.map(({ id: line, who, sees }) => (
          <div key={line}>
            {who.map((name) => (
              <dt key={name}>
                <bdi>{name}</bdi>
              </dt>
            ))}
            <dd>{sees}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
