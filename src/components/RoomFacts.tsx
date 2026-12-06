import { useSyncExternalStore, type ReactNode } from "react";
import {
  onRoomConnection,
  requiresDirectConsent,
  allowDirectConnections,
  inviterOnlyPreference,
  selectInviterOnly,
  addressLookupPreference,
  selectAddressLookup,
} from "../lib/roomConnection";

/**
 * Who sees what, said the same way everywhere, and the choices that change
 * it. Each fact has one phrasing here; screens pick the facts that apply and
 * show them as plain lines.
 */
export const DEFAULT_SERVER = "p2party’s server";

/** Who introduces visitors, as an invitation names them. */
export type Introducer = { name: string; origin?: string; store?: string };

/**
 * The introducers named in an invitation, or ours when it names none.
 * Chosen operators show their origins too, before anyone contacts them.
 */
export function IntroducerName({ names }: { names?: readonly Introducer[] }) {
  if (!names?.length) return <>{DEFAULT_SERVER}</>;
  return (
    <>
      {names.map(({ name, origin, store }, i) => (
        <span key={i}>
          {i > 0 && " and "}
          <bdi>{name}</bdi>
          {origin && (
            <>
              {" ("}
              <bdi>{origin}</bdi>
              {store && store !== origin && (
                <>
                  {", "}
                  <bdi>{store}</bdi>
                </>
              )}
              {")"}
            </>
          )}
        </span>
      ))}
    </>
  );
}

/** "p2party's server sees" or "Alpha (…) and Beta (…) see". */
export function IntroducersSee({ names }: { names?: readonly Introducer[] }) {
  return (
    <>
      <IntroducerName names={names} />
      {names && names.length > 1 ? " see" : " sees"}
    </>
  );
}

export const ENCRYPTED_AND_PEERS =
  "Messages and files are end-to-end encrypted; members see each other’s IP.";
export const LOOKUP_OFF =
  "Address lookup is off; some networks may not connect.";

/** Create: two lines, then the agreement at the button. */
export function CreateFacts({
  introducers,
  lookupName,
}: {
  introducers?: readonly Introducer[];
  lookupName?: string;
}) {
  return (
    <div className='room-facts'>
      <p>
        {/* The coordinator keeps the link's backup way open at our server
            for as long as the link works, not only while someone joins. */}
        <IntroducersSee names={introducers} /> your IP while your room’s link
        works.
        {lookupName && (
          <>
            {" "}
            <bdi>{lookupName}</bdi> helps you connect and sees it too.
          </>
        )}
      </p>
      <p>{ENCRYPTED_AND_PEERS}</p>
    </div>
  );
}

/**
 * What turning on words and a PIN discloses, in one phrasing (the owner's,
 * plan 08): the member who turns them on keeps them available at our server.
 */
export const WORDS_FACT =
  "Our server will see you and anyone who joins that way.";

/** What words and a PIN that are on disclose, to a member who did not turn
 * them on. */
const WORDS_ON_FACT =
  "Our server sees the person managing invitations and anyone who joins that way. Anyone here can turn it off.";

/** Why a member who does not manage invitations cannot turn them on. */
const WORDS_OFF_REASON = "Only the person managing invitations can turn it on.";

/** Where the words are held when the room's link uses servers the person
 * chose: words and a PIN always use ours. */
const WORDS_HELD = "The words are held at our signaling server.";

/** What coming in by words and a PIN discloses, in one phrasing. */
export const WORDS_ARRIVAL_FACT =
  "When you join with words and a PIN, our server sees your IP; a VPN may not hide it.";

/**
 * Joining by words and a PIN, at Create and beside the room's link. Off by
 * default. Only the person managing invitations may turn it on, because they
 * then keep the words available at our server; anyone in the room may turn
 * it off (the SDK enforces both).
 */
export function WordsChoice({
  checked,
  change,
  disabled = false,
  manager = true,
  chosenServers = false,
}: Choice & {
  disabled?: boolean;
  /** This person manages invitations, so turning it on is theirs to do. */
  manager?: boolean;
  /** The room's link uses servers this person chose in Settings. */
  chosenServers?: boolean;
}) {
  const allowed = manager || checked;
  return (
    <label className='room-words-choice'>
      <input
        type='checkbox'
        checked={checked}
        disabled={disabled || !allowed}
        onChange={(event) => change(event.target.checked)}
      />
      <span>
        <b>Let people join with words and a PIN</b>
        {!allowed
          ? WORDS_OFF_REASON
          : manager
            ? WORDS_FACT + (chosenServers ? " " + WORDS_HELD : "")
            : WORDS_ON_FACT}
      </span>
    </label>
  );
}

/** The one prompt a browser set to relay-only sees before it can join. */
function DirectConsent() {
  return (
    <p className='room-direct-consent'>
      This browser was set to use a relay only. Joining needs direct
      connections, so members will see your IP.{" "}
      <button
        type='button'
        className='room-advanced'
        onClick={allowDirectConnections}
      >
        Allow direct connections
      </button>
    </p>
  );
}

type Choice = { checked: boolean; change: (value: boolean) => void };

/**
 * The two connection choices, each with its one phrasing. Settings keeps
 * them as this browser's preferences; the saved client asks them per room.
 */
export function ConnectionChoices({
  inviterOnly,
  lookup,
  children,
}: {
  /** Absent where there is no inviter to connect to. */
  inviterOnly?: Choice;
  /** `fixed`: the room's invitation already decided it. */
  lookup: Choice & { fixed?: boolean };
  children?: ReactNode;
}) {
  return (
    <fieldset className='room-connection'>
      <legend>Connection</legend>
      {children}
      {inviterOnly && (
        <label>
          <input
            type='checkbox'
            checked={inviterOnly.checked}
            onChange={(event) => inviterOnly.change(event.target.checked)}
          />
          <span>
            <b>Connect only to my inviter</b>
            Other members reach you through them, so fewer people see your IP.
          </span>
        </label>
      )}
      <label>
        <input
          type='checkbox'
          checked={lookup.checked}
          disabled={lookup.fixed}
          onChange={(event) => lookup.change(event.target.checked)}
        />
        <span>
          <b>Use an address lookup</b>
          Helps browsers connect across networks. The lookup server sees your
          IP.
        </span>
      </label>
    </fieldset>
  );
}

/**
 * The connection choices, once, in Settings. Create and Join pass
 * consentOnly: they show nothing unless this browser must allow direct
 * connections first.
 */
export function RoomConnectionChoice({
  consentOnly = false,
}: {
  consentOnly?: boolean;
} = {}) {
  const needsConsent = useSyncExternalStore(
    onRoomConnection,
    requiresDirectConsent,
    () => false,
  );
  const inviterOnly = useSyncExternalStore(
    onRoomConnection,
    inviterOnlyPreference,
    () => false,
  );
  const lookup = useSyncExternalStore(
    onRoomConnection,
    addressLookupPreference,
    () => true,
  );
  if (consentOnly) return needsConsent ? <DirectConsent /> : null;
  return (
    <ConnectionChoices
      inviterOnly={{ checked: inviterOnly, change: selectInviterOnly }}
      lookup={{ checked: lookup, change: selectAddressLookup }}
    >
      {needsConsent && <DirectConsent />}
    </ConnectionChoices>
  );
}
