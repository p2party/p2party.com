import {
  CheckCircleIcon,
  EllipsisHorizontalIcon,
  FingerPrintIcon,
  QrCodeIcon,
  SpeakerXMarkIcon,
  UserGroupIcon,
  VideoCameraSlashIcon,
} from "@heroicons/react/20/solid";
import {
  useEffect,
  useId,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { encodeQR } from "qr";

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
import type { RoomAction, RoomMember, RoomPeople } from "../../lib/roomView";

const Actions = ({ actions }: { actions: readonly RoomAction[] }) =>
  actions.map(({ label, icon: Icon, run }) => (
    <DropdownItem key={label} onClick={run}>
      <Icon />
      {label}
    </DropdownItem>
  ));

const noState = () => undefined;
const noSubscription = () => noState;

type WordSource = NonNullable<RoomPeople["sayWords"]>;
const MATCH_LABEL = "You compared these words this session";
// The session owns one word source per room and local key. Its sidebar,
// drawer and toolbar share these notes, even when a menu unmounts.
const comparisons = new WeakMap<WordSource, ReadonlyMap<string, string>>();
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
function compare(source: WordSource, member: string, words?: string) {
  const previous = comparisons.get(source);
  if (previous?.get(member) === words) return;
  const next = new Map(previous);
  if (words) next.set(member, words);
  else next.delete(member);
  comparisons.set(source, next);
  for (const listener of listeners) listener();
}

function ComparisonActions({
  words,
  compared,
  toggle,
}: {
  words: string;
  compared: boolean;
  toggle: () => void;
}) {
  const [showQr, setShowQr] = useState(false);
  const image = useMemo(
    () =>
      showQr
        ? encodeQR(words, "data-url", { ecc: "medium", border: 4, scale: 8 })
        : undefined,
    [showQr, words],
  );
  const label = showQr
    ? "Hide verification QR code"
    : "Show verification QR code";
  return (
    <>
      <div className='flex items-center justify-between gap-1'>
        <button
          type='button'
          className='min-h-8 cursor-pointer text-left font-semibold text-(--site-ink) underline underline-offset-2 focus-visible:outline-2'
          aria-pressed={compared}
          onClick={toggle}
        >
          {compared ? "Undo my comparison" : "I compared these words"}
        </button>
        <button
          type='button'
          className='grid size-8 shrink-0 cursor-pointer place-items-center rounded text-(--site-ink) focus-visible:outline-2'
          title={label}
          aria-label={label}
          aria-expanded={showQr}
          onClick={() => setShowQr((value) => !value)}
        >
          <QrCodeIcon aria-hidden='true' className='size-5' />
        </button>
      </div>
      {image && (
        <>
          <img
            src={image}
            className='mx-auto h-auto w-48 max-w-full'
            alt='QR code of the eight verification words'
          />
          <p>
            Scan in person and compare the text with the other screen. Scanning
            alone won’t mark a match.
          </p>
        </>
      )}
    </>
  );
}

/** The words this member and the visitor read out to check their keys. */
function MemberWords({
  id,
  member,
  sayWords,
  compared,
}: {
  id: string;
  member: RoomMember;
  sayWords: WordSource;
  compared?: string;
}) {
  const [result, setResult] = useState<{
    source: WordSource;
    words: string | null;
  }>();
  const words = result?.source === sayWords ? result.words : undefined;
  useEffect(() => {
    let current = true;
    const show = (next: string | null) => {
      if (!current) return;
      if (comparisons.get(sayWords)?.get(member.id) !== next)
        compare(sayWords, member.id, undefined);
      setResult({ source: sayWords, words: next });
    };
    sayWords(member.id).then(
      (next) => show(next.join(" ")),
      () => show(null),
    );
    return () => {
      current = false;
    };
  }, [member.id, sayWords]);
  return (
    <div
      id={id}
      data-say-words={words}
      // The sidebar indents its members past the icon column; the words take
      // that width back, so they fit on two lines.
      className='-mr-4 mb-1 -ml-10 grid rounded border border-(--site-rule) px-2 py-1 text-xs/4 text-(--site-muted)'
    >
      <p
        aria-live='polite'
        className='min-h-5 text-[13px]/[18px] font-medium text-balance text-(--site-ink)'
      >
        {words === null ? "This browser cannot work out the words." : words}
      </p>
      {words && (
        <>
          <p>
            {compared === words
              ? "You marked a match in this tab for this session."
              : "Compare outside this room. Mark only if all eight match."}
          </p>
          <ComparisonActions
            key={words}
            words={words}
            compared={compared === words}
            toggle={() =>
              compare(
                sayWords,
                member.id,
                compared === words ? undefined : words,
              )
            }
          />
        </>
      )}
    </div>
  );
}

/** One member's line, with the button that shows the words to check them. */
function MemberItem({
  member,
  sayWords,
  compared,
  children,
}: {
  member: RoomMember;
  sayWords?: RoomPeople["sayWords"];
  compared?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const panel = useId();
  if (!sayWords) return <li>{children}</li>;
  return (
    <li>
      <div className='flex items-center gap-1'>
        <div className='min-w-0 flex-1'>{children}</div>
        <button
          type='button'
          aria-label={`Verify ${member.name}`}
          aria-description={compared ? MATCH_LABEL : undefined}
          aria-expanded={open}
          aria-controls={open ? panel : undefined}
          title={`Verify ${member.name}`}
          onClick={() => setOpen((shown) => !shown)}
          className='-my-1.5 grid size-8 shrink-0 cursor-pointer place-items-center rounded text-(--site-muted) hover:bg-zinc-950/5 focus-visible:outline-2 dark:hover:bg-white/10'
        >
          <FingerPrintIcon className='size-5' aria-hidden='true' />
        </button>
      </div>
      {open && (
        <MemberWords
          id={panel}
          member={member}
          sayWords={sayWords}
          compared={compared}
        />
      )}
    </li>
  );
}

/** The room's members by name, marking the visitor and the host. */
function MemberList({
  people,
  className,
  inMenu = false,
}: {
  people: RoomPeople;
  className: string;
  inMenu?: boolean;
}) {
  const call = people.calls;
  const compared = useSyncExternalStore(
    subscribe,
    () => people.sayWords && comparisons.get(people.sayWords),
    noState,
  );
  const { members, sayWords } = people;
  useEffect(() => {
    if (!compared?.size || !sayWords || !members) return;
    for (const key of compared.keys())
      if (!members.some((member) => member.id === key)) compare(sayWords, key);
  }, [compared, members, sayWords]);
  useSyncExternalStore(
    call?.session.subscribe ?? noSubscription,
    call?.session.snapshot ?? noState,
    noState,
  );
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
      {people.members.map((member) => {
        const match = member.you ? undefined : compared?.get(member.id);
        const label = (
          <span className='inline-flex max-w-full min-w-0 items-center gap-1'>
            <span className='min-w-0 truncate'>
              <bdi>{member.name}</bdi>
              {member.you ? " · You" : ""}
              {member.host ? " · Host" : ""}
            </span>
            {match && (
              <span
                role='img'
                title={MATCH_LABEL}
                aria-label={MATCH_LABEL}
                className='shrink-0 text-emerald-700 dark:text-emerald-400'
              >
                <CheckCircleIcon aria-hidden='true' className='size-4' />
              </span>
            )}
          </span>
        );
        // The toolbar's menu closes on every choice: the words open in place
        // in the sidebar and the drawer.
        const words = member.you || inMenu ? undefined : people.sayWords;
        if (member.you || !call?.playbackSettings)
          return (
            <MemberItem
              key={member.id}
              member={member}
              sayWords={words}
              compared={match}
            >
              {label}
            </MemberItem>
          );
        const muted = !call.session.receiving("audio", member.id);
        const hidden = !call.session.receiving("video", member.id);
        const status = [
          muted && "Audio muted for me",
          hidden && "Video hidden for me",
        ]
          .filter(Boolean)
          .join(". ");
        const props = {
          "aria-label": `Playback options for ${member.name}`,
          "aria-description": status || undefined,
          title: status || undefined,
          onClick: () => call.playbackSettings?.(member.id),
        };
        const content = (
          <>
            {label}
            <span className='ml-auto flex shrink-0 items-center gap-1'>
              {muted && (
                <SpeakerXMarkIcon className='size-4' aria-hidden='true' />
              )}
              {hidden && (
                <VideoCameraSlashIcon className='size-4' aria-hidden='true' />
              )}
              <EllipsisHorizontalIcon
                className='size-5 shrink-0'
                aria-hidden='true'
              />
            </span>
          </>
        );
        return (
          <MemberItem
            key={member.id}
            member={member}
            sayWords={words}
            compared={match}
          >
            {inMenu ? (
              <DropdownItem
                {...props}
                className='flex min-h-11 w-full items-center justify-between gap-2'
              >
                {content}
              </DropdownItem>
            ) : (
              <button
                type='button'
                className='flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded pr-2 text-left hover:bg-white/10 focus-visible:outline-2'
                {...props}
              >
                {content}
              </button>
            )}
          </MemberItem>
        );
      })}
    </ul>
  );
}

/** "People in this room" in the room's sidebar and drawer. */
export function SidebarPeople({ people }: { people: RoomPeople }) {
  const item = (
    <span className='flex min-w-0 items-center gap-3'>
      <UserGroupIcon className='size-8 lg:size-7' />
      <span className='min-w-0'>
        <span className='block truncate text-sm/5 font-medium text-(--site-ink)'>
          {PEOPLE_HERE_LABEL}
        </span>
        <span className='block font-mono text-xs/5 font-normal text-(--site-muted)'>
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
        className='sidebar-members grid gap-1 pr-2 pb-2 pl-12 text-sm text-(--site-muted)'
      />
      {people.calls?.playbackSettings && (
        <button
          type='button'
          onClick={() => people.calls?.playbackSettings?.()}
          className='ml-10 flex min-h-11 cursor-pointer items-center rounded px-2 text-left text-sm text-(--site-ink) hover:bg-zinc-950/5 focus-visible:outline-2 dark:hover:bg-white/10'
        >
          Incoming media
        </button>
      )}
      {people.note && (
        <p className='pr-2 pb-2 pl-12 text-xs text-(--site-muted)'>
          {people.note}
        </p>
      )}
    </>
  );
}

/** The people button in the room's toolbar on a phone. */
export function NavbarPeople({ people }: { people: RoomPeople }) {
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
          </div>
        </DropdownHeader>

        <MemberList
          people={people}
          inMenu
          className='col-span-full grid gap-0.5 text-sm text-zinc-700 dark:text-zinc-200'
        />
        {people.calls?.playbackSettings && (
          <DropdownItem onClick={() => people.calls?.playbackSettings?.()}>
            Incoming media
          </DropdownItem>
        )}
        {people.actions.length > 0 && <DropdownDivider />}
        <Actions actions={people.actions} />
      </DropdownMenu>
    </Dropdown>
  );
}
