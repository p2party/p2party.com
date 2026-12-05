import { useSyncExternalStore, type ReactNode } from "react";
import {
  DEFAULT_SIGNALING_URL,
  serverHost,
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

/** The room server by name: ours by default, otherwise its host as typed. */
export function ServerName({ url }: { url?: string }) {
  if (!url || serverHost(url) === serverHost(DEFAULT_SIGNALING_URL))
    return <>{DEFAULT_SERVER}</>;
  return <strong className='break-all'>{serverHost(url)}</strong>;
}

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
        <IntroducersSee names={introducers} /> your IP when someone joins.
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

/** A words-and-PIN room: the room server's view, then the relay's. */
export function NamedFacts({
  serverUrl,
  allowRelay = true,
}: {
  serverUrl: string;
  allowRelay?: boolean;
}) {
  return (
    <div className='room-facts'>
      <p>
        <ServerName url={serverUrl} /> sees your IP and who joins; members see
        each other’s IP.
      </p>
      {allowRelay && (
        <p>
          If a direct link fails, it relays encrypted messages and sees their
          size and timing.
        </p>
      )}
    </div>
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
