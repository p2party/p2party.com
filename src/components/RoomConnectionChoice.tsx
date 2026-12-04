import { useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "./button";
import { ConnectionReport } from "./VolunteerControls";
import { loadGroup, openPrivateGroupHost } from "../lib/openPrivateGroup";
import type { RoomLookupSession } from "../lib/roomLookup";
import { LOOKUP_DIRECTORY_KEY } from "../lib/privateGroupInviteRoute";
import {
  introductionLookup,
  introductionLookupConsent,
} from "../lib/introductionLookup";
import {
  operatorConsent,
  savedOperators,
  type OperatorPair,
} from "../lib/introductionOperators";
import { acceptServerTerms } from "../lib/serverNotice";
import IntroductionOperatorNotice from "./IntroductionOperatorNotice";
import { IntroductionLookupNotice } from "./IntroductionLookupNotice";
import {
  onRoomConnection,
  requiresDirectConsent,
  allowDirectConnections,
  inviterOnlyPreference,
  selectInviterOnly,
} from "../lib/roomConnection";

export function RoomConnectionChoice({
  reconnect,
  privateGroup = false,
  consentOnly = false,
  showReport = false,
}: {
  reconnect?: () => Promise<void>;
  privateGroup?: boolean;
  consentOnly?: boolean;
  showReport?: boolean;
} = {}) {
  const [working, setWorking] = useState(false),
    [feedback, setFeedback] = useState("");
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
  if (consentOnly && !needsConsent) return null;
  return (
    <details className='room-connection' open={consentOnly || undefined}>
      <summary>
        Connection{" "}
        <strong
          className={needsConsent ? undefined : "room-default-connection"}
        >
          {needsConsent ? "Permission needed" : "Peer to peer"}
        </strong>
      </summary>
      <fieldset>
        <legend>Peer connections</legend>
        <p>
          Messages, files and voice travel between browsers. A connected peer
          can see your network address.
        </p>
        {needsConsent && (
          <div>
            <p>
              This browser previously required a server relay. Allow direct
              connections to join rooms on this device.
            </p>
            <button
              type='button'
              className='room-advanced'
              onClick={allowDirectConnections}
            >
              Allow direct connections
            </button>
          </div>
        )}
        {!consentOnly && (
          <label>
            <input
              type='checkbox'
              checked={inviterOnly}
              onChange={(event) => selectInviterOnly(event.target.checked)}
            />
            <span>
              In peer-hosted groups, connect only to my inviter. Other members
              send through them.
            </span>
          </label>
        )}
      </fieldset>
      {reconnect && (
        <div>
          <p>
            Reconnect if this room has stopped receiving messages after a
            network change.
          </p>
          <button
            type='button'
            className='room-advanced'
            disabled={working}
            onClick={async () => {
              setWorking(true);
              setFeedback("");
              try {
                await reconnect();
                setFeedback("Room connection restarted.");
              } catch {
                setFeedback(
                  "Could not reconnect. Check the connection or rejoin the room.",
                );
              } finally {
                setWorking(false);
              }
            }}
          >
            {working ? "Reconnecting…" : "Reconnect this room"}
          </button>
          <span role='status'>{feedback}</span>
        </div>
      )}
      {privateGroup && <PrivateGroupActions namedRoom />}
      {showReport && <ConnectionReport />}
    </details>
  );
}

type PrivateRoomPreview = {
  session: RoomLookupSession;
  consent: string[];
};
async function previewPrivateGroup(
  pair?: OperatorPair,
): Promise<PrivateRoomPreview> {
  try {
    if (localStorage.getItem(LOOKUP_DIRECTORY_KEY)) {
      const { previewRoomLookup } = await loadGroup();
      return await previewRoomLookup(pair);
    }
  } catch {
    // A cold or storage-blocked browser can still disclose its chosen introduction operator locally.
  }
  const afterIntroduction = introductionLookup(
    pair ? { kind: "operators", operators: pair } : undefined,
  );
  return {
    session: { policy: { mode: "auto", hints: [] }, afterIntroduction },
    consent: afterIntroduction
      ? [introductionLookupConsent(afterIntroduction)]
      : [],
  };
}

export function PrivateGroupActions({
  namedRoom = false,
  onOpen,
  operators,
}: {
  namedRoom?: boolean;
  onOpen?: () => void;
  operators?: OperatorPair;
}) {
  const [storedPair] = useState(() => savedOperators()?.operators);
  const pair = operators ?? storedPair;
  const [preview, setPreview] = useState<{
    pair?: OperatorPair;
    value: PrivateRoomPreview;
  }>();
  useEffect(() => {
    let active = true;
    void previewPrivateGroup(pair).then((value) => {
      if (active) setPreview({ pair, value });
    });
    return () => {
      active = false;
    };
  }, [pair]);
  const lookup =
    preview && preview.pair === pair ? preview.value.session : undefined;
  const open = (configure: boolean) => {
    if (!configure) {
      if (!lookup || !preview) return;
      for (const endpoint of new Set([
        ...(pair
          ? [...pair.flatMap((p) => [p.origin, p.store]), operatorConsent(pair)]
          : []),
        ...preview.value.consent,
      ]))
        acceptServerTerms(endpoint);
    }
    onOpen?.();
    openPrivateGroupHost(namedRoom, configure, !configure ? lookup : undefined);
  };
  return (
    <div className='space-y-2 border-t border-current/20 pt-3'>
      <h3 className='font-semibold'>Let members host the group</h3>
      <p className='text-sm'>
        {pair
          ? "Members admit guests and exchange chat and files. Direct peers see each other’s IP."
          : "A member’s browser admits guests and members keep the list. The introduction operator sees each visitor’s IP address and can match guests to their host. An address lookup can help members connect across networks. Direct peers see each other's IP address. Chat and files travel between members."}
        {namedRoom &&
          " Share the new link with anyone you want to bring over. The original room keeps its existing registration."}
      </p>
      {pair && (
        <div className='text-sm'>
          <IntroductionOperatorNotice operators={pair} />
        </div>
      )}
      <p className='text-sm'>
        {lookup?.selected ? (
          <>
            <bdi>{lookup.selected.name}</bdi> at{" "}
            <bdi>{lookup.selected.origin}</bdi> provides address lookup at{" "}
            <bdi>{lookup.selected.url}</bdi> and can see your IP and request
            time.
          </>
        ) : lookup?.afterIntroduction ? (
          <IntroductionLookupNotice operator={lookup.afterIntroduction} />
        ) : (
          "Without an eligible lookup operator, the browsers try without STUN. Some networks may fail to connect."
        )}
      </p>
      <div className='flex flex-wrap items-center gap-x-4 gap-y-1'>
        <Button
          type='button'
          outline
          disabled={!lookup}
          onClick={() => open(false)}
        >
          Create peer-hosted group
        </Button>
        <button
          type='button'
          className='min-h-11 cursor-pointer text-sm underline underline-offset-2'
          onClick={() => open(true)}
        >
          Privacy settings
        </button>
      </div>
    </div>
  );
}
