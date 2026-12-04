import type { PrivateOptions } from "../lib/roomConnection";
import type { LookupHint } from "../lib/roomLookup";
import type { IntroductionLookup } from "../lib/introductionLookup";
import { IntroducerName, LOOKUP_OFF, sees, type Introducer } from "./RoomFacts";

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

/** Who introduces visitors: the invitation's servers, or ours by default. */
function introducers(config: PrivateOptions): Introducer[] | undefined {
  const { discovery, recovery, service } = config;
  if (
    (discovery === "blind" || recovery === "blind") &&
    service?.kind === "operators"
  )
    return service.operators.map(({ name, origin, store }) => ({
      name,
      origin,
      store,
    }));
  if (discovery === "blind" && service?.kind === "custom")
    return service.origins.map((origin) => ({ name: new URL(origin).host }));
}

/** The host's one line beside the link. */
export function RoomFactsLine({ config }: { config: PrivateOptions }) {
  const names = introducers(config);
  return (
    <p className='room-facts-line'>
      <IntroducerName names={names} />
      {sees(names)} your IP when someone joins; members see each other’s IP.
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
  const names = introducers(config);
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
            <IntroducerName names={names} />
            {sees(names)} your IP and whose room you join
            {afterIntroduction ? "; a VPN may not hide it." : "."}
          </li>
        ) : reconnects ? (
          <li>
            <IntroducerName names={names} />
            {sees(names)} your IP if you reconnect through it.
          </li>
        ) : (
          <li>Anyone who reads the invitation or reply sees your IP.</li>
        )}
        {selectedLookup ? (
          <li>
            <bdi>{selectedLookup.name}</bdi>’s address lookup also sees your IP.
          </li>
        ) : afterIntroduction && !introduced ? (
          <li>
            <bdi>{afterIntroduction.name}</bdi>’s address lookup also sees your
            IP.
          </li>
        ) : (
          !lookup && <li>{LOOKUP_OFF}</li>
        )}
        {paid && introduced && (
          <li>
            Your Hazel payment is public and can be matched to this booking.
          </li>
        )}
      </ul>
    </section>
  );
}
