import type { PrivateOptions } from "@p2party/rooms";
import {
  configuredServerDirectory,
  signalingHosts,
} from "../lib/serverDirectory";
import { introductionNames } from "../lib/siteServers";
import { useId, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  onRoomAlerts,
  requestRoomAlertPermission,
  roomAlertMode,
  roomAlertPermission,
  selectRoomAlertMode,
  selectSendRoomAlerts,
  sendsRoomAlerts,
  UnsupportedPushProvider,
  type RoomAlertMode,
} from "../lib/roomAlerts";
import {
  onRoomConnection,
  requiresDirectConsent,
  allowDirectConnections,
  inviterOnlyPreference,
  selectInviterOnly,
  addressLookupPreference,
  selectAddressLookup,
  fastReloadPreference,
  adaptiveMediaPreference,
  selectAdaptiveMedia,
  offlineTextPreference,
  selectOfflineText,
  volunteerTextPreference,
  selectVolunteerText,
  selectFastReload,
} from "../lib/roomConnection";

/**
 * Who sees what, said the same way everywhere, and the choices that change
 * it. Each fact has one phrasing here; screens pick the facts that apply and
 * show them as plain lines.
 */
type Service = PrivateOptions["service"];

const alternatives = new Intl.ListFormat("en", { type: "disjunction" });
const list = new Intl.ListFormat("en", { type: "conjunction" });
const wordsHosts = signalingHosts(configuredServerDirectory());
const wordsServers = wordsHosts.length
  ? `the signaling service (${list.format(wordsHosts)})`
  : "the signaling service";

export function IntroductionServers({
  service,
  delivery = true,
}: {
  service?: Service;
  delivery?: boolean;
}) {
  const enabled = useSyncExternalStore(
    onRoomConnection,
    offlineTextPreference,
    () => true,
  );
  return (
    <>
      Introduction servers <bdi>{list.format(introductionNames(service))}</bdi>{" "}
      can see your IP when contacted.
      {(!service ||
        (service.kind !== "operators" && service.kind !== "custom")) &&
        delivery &&
        enabled &&
        " They see sizes and keep encrypted offline texts for up to 24 hours. Pickup links your IP to the deleted copy."}
    </>
  );
}

export function LinkSignalingFact({
  hosts,
  host = false,
}: {
  hosts: readonly string[];
  host?: boolean;
}) {
  if (!hosts.length) return null;
  return (
    <>
      {" "}
      {host ? "Keeping the link open through" : "Joining through"}{" "}
      <bdi>{alternatives.format(hosts)}</bdi> can link your IP to the room.
    </>
  );
}

export const ENCRYPTED_AND_PEERS =
  "Messages and files are end-to-end encrypted. Direct peers can see each other’s IP.";
export const LOOKUP_OFF =
  "Address lookup is off; some networks may not connect.";

/** Create: two lines, then the agreement at the button. */
export function CreateFacts({
  service,
  hosts,
  lookupName,
}: {
  service?: Service;
  hosts: readonly string[];
  lookupName?: string;
}) {
  return (
    <div className='room-facts'>
      <p>
        <IntroductionServers service={service} />
        <LinkSignalingFact hosts={hosts} host />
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
export const WORDS_FACT = `With words enabled, ${wordsServers} can see your IP and the IP of anyone joining with them.`;

/** What words and a PIN that are on disclose, to a member who did not turn
 * them on. */
const WORDS_ON_FACT = `With words enabled, ${wordsServers} can see the IPs of the host and anyone joining with words. Anyone here can turn it off.`;

/** Why a member who does not manage invitations cannot turn them on. */
const WORDS_OFF_REASON = "Only the person managing invitations can turn it on.";

/** Where the words are held when the room's link uses servers the person
 * chose: words and a PIN always use ours. */
const WORDS_HELD =
  "Words use this service even when the link uses different introduction servers.";

/** What coming in by words and a PIN discloses, in one phrasing. */
export const WORDS_ARRIVAL_FACT = `Joining with words and a PIN lets ${wordsServers} link your IP to the room.`;

/**
 * Joining by words and a PIN, at Create and beside the room's link. Only the person managing invitations may turn it on, because they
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

function AdaptiveMediaSetting() {
  const enabled = useSyncExternalStore(
    onRoomConnection,
    adaptiveMediaPreference,
    () => true,
  );
  return (
    <label className='flex items-start gap-2 text-sm'>
      <input
        type='checkbox'
        className='mt-1'
        checked={enabled}
        onChange={(e) => selectAdaptiveMedia(e.target.checked)}
      />
      <span>
        <b className='block'>Adaptive call quality</b>For rooms you open next.
        Encrypted calls reduce video quality first to keep speech live. Packet
        sizes and timing may reveal when you speak. Turn this off to use padded
        calls.
      </span>
    </label>
  );
}

function TextDeliverySettings() {
  const id = useId();
  const enabled = useSyncExternalStore(
    onRoomConnection,
    offlineTextPreference,
    () => true,
  );
  const volunteer = useSyncExternalStore(
    onRoomConnection,
    volunteerTextPreference,
    () => false,
  );
  return (
    <>
      <label className='text-sm'>
        <input
          type='checkbox'
          aria-labelledby={id + "-delivery"}
          aria-describedby={id + "-storage"}
          checked={enabled}
          onChange={(event) => selectOfflineText(event.target.checked)}
        />
        <span>
          <b id={id + "-delivery"}>Deliver texts to offline members</b>
          <span id={id + "-storage"}>
            In hosted rooms you open next, both validator servers (
            <bdi>{list.format(introductionNames(undefined))}</bdi>) can keep
            encrypted texts for up to 24 hours. Return with the same room
            identity to pick up texts from the public encrypted feed. After
            verified pickup, each reachable server deletes its copy immediately.
            The sender also requests deletion on a live delivery receipt. Their
            shared operator sees IPs, timing and the length of each unpadded
            record. It can link your IP to the copy you ask to delete.
          </span>
        </span>
      </label>
      <label className='text-sm'>
        <input
          type='checkbox'
          aria-labelledby={id + "-volunteer"}
          aria-describedby={id + "-cache"}
          disabled={!enabled}
          checked={volunteer}
          onChange={(event) => selectVolunteerText(event.target.checked)}
        />
        <span>
          <b id={id + "-volunteer"}>Volunteer to relay encrypted texts</b>
          <span id={id + "-cache"}>
            {enabled
              ? "In hosted rooms you open next, this browser saves up to 8 MiB of encrypted copies per room for up to 24 hours. It passes copies only to room members who reconnect and clears them at the next public sync after deletion or when they expire."
              : "Turn on offline text delivery to volunteer."}
          </span>
        </span>
      </label>
    </>
  );
}

function RoomAlertSettings() {
  const id = useId();
  const mode = useSyncExternalStore(
    onRoomAlerts,
    roomAlertMode,
    () => "local" as const,
  );
  const permission = useSyncExternalStore(
    onRoomAlerts,
    roomAlertPermission,
    () => "default" as const,
  );
  const send = useSyncExternalStore(onRoomAlerts, sendsRoomAlerts, () => false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const change = async (choice: RoomAlertMode | "permission") => {
    setBusy(true);
    setFeedback("");
    try {
      if (choice === "permission") await requestRoomAlertPermission();
      else await selectRoomAlertMode(choice);
      if (choice === "push")
        setFeedback("Web Push is on for rooms you open next.");
    } catch (error) {
      if (error instanceof UnsupportedPushProvider) {
        setFeedback(
          "The alert server doesn’t support this browser’s push service. You can still use local alerts.",
        );
        return;
      }
      setFeedback(
        roomAlertPermission() === "denied"
          ? "Allow notifications in this browser’s site settings."
          : choice === "push"
            ? "Couldn’t start Web Push. Check browser support and try again."
            : choice === "permission"
              ? "System notifications are unavailable. The tab still shows unread messages."
              : "Couldn’t unsubscribe. Try again or block notifications in your browser.",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <fieldset className='my-3 text-sm' disabled={busy}>
      <legend>Room notifications</legend>
      {(
        [
          ["off", "Off"],
          ["local", "This browser while open"],
          ["push", "Web Push when closed"],
        ] as const
      ).map(([value, name]) => (
        <label key={value}>
          <input
            type='radio'
            name={id}
            value={value}
            checked={mode === value}
            onChange={() => void change(value)}
          />
          {name}
        </label>
      ))}
      <p>
        Each open room has its own unread count, even while you browse this
        site. Choose the count in the room to jump to the first unread text.
        Reply or choose Mark as read to clear it on this device.
      </p>
      {mode === "local" && permission === "default" && (
        <button
          type='button'
          className='room-advanced'
          onClick={() => void change("permission")}
        >
          Allow system notifications
        </button>
      )}
      {mode !== "off" && permission === "denied" && !feedback && (
        <p>System notifications are blocked in this browser’s site settings.</p>
      )}
      <p className='mt-2'>
        Web Push uses offline text delivery and sends your subscription address
        to <bdi>{introductionNames(undefined)[0]}</bdi>. The server can link
        that address to IPs and alert times. Alerts contain no message text. For
        48 hours a peer can request an alert even without sending a text. On
        iPhone or iPad, add p2party to the Home Screen and open it there. To
        read texts after closing this tab, enable “Remember rooms on this
        device” when entering a room.
      </p>
      {mode === "push" && (
        <button
          type='button'
          className='room-advanced'
          onClick={() => void change("push")}
        >
          Refresh Web Push subscription
        </button>
      )}
      {(busy || feedback) && (
        <p role='status'>{busy ? "Updating notifications…" : feedback}</p>
      )}
      <label>
        <input
          type='checkbox'
          checked={send}
          onChange={(event) => selectSendRoomAlerts(event.target.checked)}
        />
        <span>
          <b>Send Web Push alerts for other members</b>
          Web Push turns this on unless you choose otherwise. Sending an alert
          lets the server see your IP and when you contacted that subscription.
          Your peers must allow sending for you to receive a push.
        </span>
      </label>
    </fieldset>
  );
}

export function FastRoomReconnection({
  hosts = [],
}: { hosts?: readonly string[] } = {}) {
  const id = useId();
  const enabled = useSyncExternalStore(
    onRoomConnection,
    fastReloadPreference,
    () => true,
  );
  return (
    <label className='room-reconnect-choice'>
      <input
        type='checkbox'
        aria-labelledby={id + "-label"}
        aria-describedby={id + "-description"}
        className='mt-1'
        checked={enabled}
        onChange={(event) => selectFastReload(event.target.checked)}
      />
      <span>
        <b id={id + "-label"} className='block'>
          Fast room reconnection
        </b>
        <span id={id + "-description"}>
          When you reload, a signaling server you contact
          {hosts.length > 0 && (
            <>
              {" "}
              (<bdi>{alternatives.format(hosts)}</bdi>)
            </>
          )}{" "}
          can link your IP to this room. Turn this off to try the blind
          introduction first.
        </span>
      </span>
    </label>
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
      <FastRoomReconnection />
      <TextDeliverySettings />
      <RoomAlertSettings />
      <AdaptiveMediaSetting />
    </ConnectionChoices>
  );
}
