import { UserGroupIcon } from "@heroicons/react/20/solid";

import {
  Dropdown,
  DropdownButton,
  DropdownDivider,
  DropdownHeader,
  DropdownItem,
  DropdownMenu,
} from "../dropdown";
import { NavbarItem } from "../navbar";
import { SidebarItem } from "../sidebar";
import { PEOPLE_HERE_LABEL } from "../../lib/roomPeople";

import type { ReactNode } from "react";
import type { RoomAction, RoomPeople } from "../../lib/roomView";

const Actions = ({ actions }: { actions: readonly RoomAction[] }) =>
  actions.map(({ label, icon: Icon, run }) => (
    <DropdownItem key={label} onClick={run}>
      <Icon />
      {label}
    </DropdownItem>
  ));

/** The room's members by name, marking the visitor and the host. */
function MemberList({
  people,
  className,
}: {
  people: RoomPeople;
  className: string;
}) {
  if (!people.members) return null;
  return (
    <ul
      aria-label='Room members'
      data-membership-epoch={people.epoch}
      // Handoff readiness, for tests and tools; the room shows it only when
      // hosting actually changes.
      data-standby-ready={people.handoffReady ? "" : undefined}
      data-successor={people.successor}
      className={className}
    >
      {people.members.map((member) => (
        <li key={member.id}>
          <bdi>{member.name}</bdi>
          {member.you ? " · You" : ""}
          {member.host ? " · Host" : ""}
        </li>
      ))}
    </ul>
  );
}

/** "People in this room" in the room's sidebar and drawer. */
export function SidebarPeople({ people }: { people: RoomPeople }) {
  const item = (
    <span className='flex min-w-0 items-center gap-3'>
      <UserGroupIcon className='size-8 lg:size-7' />
      <span className='min-w-0'>
        <span className='block truncate text-sm/5 font-medium text-zinc-100'>
          {PEOPLE_HERE_LABEL}
        </span>
        <span className='block font-mono text-xs/5 font-normal text-zinc-400'>
          {/* Someone whose connection is not ready cannot receive anything
              yet. Saying so is better than a number that quietly disagrees
              with what a send will do. */}
          {people.summary}
        </span>
      </span>
    </span>
  );
  return (
    <>
      {people.actions.length ? (
        <Dropdown>
          <DropdownButton as={SidebarItem}>{item}</DropdownButton>
          <DropdownMenu className='min-w-64' anchor='bottom start'>
            <Actions actions={people.actions} />
          </DropdownMenu>
        </Dropdown>
      ) : (
        // Nothing to choose here: the row only says who is in the room.
        <div className='px-2 py-2.5 sm:py-2'>{item}</div>
      )}
      <MemberList
        people={people}
        className='sidebar-members grid gap-1 pr-2 pb-2 pl-12 text-sm text-zinc-300'
      />
      {people.note && (
        <p className='pr-2 pb-2 pl-12 text-xs text-zinc-400'>{people.note}</p>
      )}
    </>
  );
}

/** The people button in the room's toolbar on a phone. */
export function NavbarPeople({
  people,
  children,
}: {
  people: RoomPeople;
  /** More of the menu: the address book, on a phone, is opened from here. */
  children?: ReactNode;
}) {
  return (
    <Dropdown>
      <DropdownButton
        as={NavbarItem}
        aria-label='Peers and contacts'
        title='Peers and contacts'
      >
        <UserGroupIcon className='size-6 text-zinc-500 dark:text-zinc-400' />
        {people.count > 1 && (
          <span className='bg-darkOrange absolute -top-1 -right-1 flex min-w-[1.25rem] items-center justify-center rounded-full text-xs text-white'>
            {people.count > 99 ? "99+" : people.count}
          </span>
        )}
      </DropdownButton>

      <DropdownMenu className='min-w-64' anchor='bottom start'>
        <DropdownHeader>
          <div className='pr-6'>
            <div className='text-xs text-zinc-500 dark:text-zinc-400'>
              {PEOPLE_HERE_LABEL}
            </div>
            <div className='text-sm/7 font-semibold text-zinc-800 dark:text-white'>
              {people.summary}
            </div>
            <MemberList
              people={people}
              className='grid gap-0.5 text-sm text-zinc-700 dark:text-zinc-200'
            />
          </div>
        </DropdownHeader>

        {(people.actions.length > 0 || children) && <DropdownDivider />}
        <Actions actions={people.actions} />
        {people.actions.length > 0 && children && <DropdownDivider />}
        {children}
      </DropdownMenu>
    </Dropdown>
  );
}
