import { linkSignalHosts } from "../lib/roomCreation";
import type { PrivateOptions } from "@p2party/rooms";
import type { LookupHint, IntroductionLookup } from "@p2party/rooms";
import {
  IntroductionServers,
  LinkSignalingFact,
  LOOKUP_OFF,
} from "./RoomFacts";

type Props = {
  config: PrivateOptions;
  selectedLookup?: LookupHint;
  afterIntroduction?: IntroductionLookup;
  volunteer?: boolean;
  restrictDirect: boolean;
  offline: boolean;
  paid: boolean;
  id: string;
};

/** The host's one line beside the link. */
export function RoomFactsLine({ config }: { config: PrivateOptions }) {
  return (
    <p className='room-facts-line'>
      {(config.discovery === "blind" || config.recovery === "blind") && (
        <>
          <IntroductionServers service={config.service} />
          {config.discovery === "blind" && (
            <LinkSignalingFact hosts={linkSignalHosts(config.service)} host />
          )}{" "}
        </>
      )}
      Direct peers can see each other’s IP.
    </p>
  );
}

/**
 * Before Join: at most three lines, each naming who sees what. The mechanism
 * behind each line is on the protocol page, not here.
 */
export function PrivateGroupSharing({
  config,
  selectedLookup,
  afterIntroduction,
  volunteer = false,
  restrictDirect,
  paid,
  id,
}: Props) {
  const { discovery, recovery } = config;
  const introduced = discovery === "blind";
  const reconnects = !introduced && recovery === "blind";
  const lookup = !!selectedLookup || !!afterIntroduction;
  return (
    <section className='group-sharing' aria-labelledby={id}>
      <h3 id={id} tabIndex={-1}>
        Who sees what
      </h3>
      <ul id={id + "-data"}>
        <li>
          {restrictDirect
            ? "Your inviter sees your IP; members see your messages."
            : "Members see your IP and messages."}
        </li>
        {volunteer ? (
          <li>The volunteer sees both IPs while passing the invitation on.</li>
        ) : introduced ? (
          <li>
            <IntroductionServers service={config.service} />
            <LinkSignalingFact hosts={linkSignalHosts(config.service)} />
          </li>
        ) : reconnects ? (
          <li>
            <IntroductionServers service={config.service} />
          </li>
        ) : (
          <li>Anyone who reads the invitation or reply sees your IP.</li>
        )}
        {selectedLookup ? (
          <li>
            <bdi>{selectedLookup.name}</bdi>’s address lookup can see your IP
            when used.
          </li>
        ) : afterIntroduction ? (
          <li>
            <bdi>{afterIntroduction.name}</bdi>’s address lookup also sees your
            IP.
          </li>
        ) : (
          !lookup && <li>{LOOKUP_OFF}</li>
        )}
        {paid && introduced && (
          <li>
            Your testnet payment is public and can be matched to this booking.
          </li>
        )}
      </ul>
    </section>
  );
}
