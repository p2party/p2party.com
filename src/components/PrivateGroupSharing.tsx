import type { PrivateOptions } from "../lib/roomConnection";

type Props = {
  config: PrivateOptions;
  volunteer?: boolean;
  restrictDirect: boolean;
  namedRoom: boolean;
  offline: boolean;
  paid: boolean;
  id: string;
};

export function PrivateGroupSharing({
  config,
  volunteer = false,
  restrictDirect,
  namedRoom,
  offline,
  paid,
  id,
}: Props) {
  const { discovery, recovery, lookup, service } = config;
  const custom =
    discovery === "blind" && service?.kind === "custom" ? service : undefined;
  const hosted = discovery === "blind" && !custom;
  const usesHostedStores = hosted || recovery === "blind";
  return (
    <section className='group-sharing' aria-labelledby={id}>
      <h3 id={id} tabIndex={-1}>
        Who receives what
      </h3>
      <dl id={id + "-data"}>
        <div>
          <dt>Group members</dt>
          <dd>
            Members sign and share a list of names and group keys. New members
            see that history. Encrypted peer connections deliver chat and files
            to current members, including the host.{" "}
            {restrictDirect
              ? "Your browser skips extra direct connections. The member you connect through can see your IP address."
              : "Each peer you connect to directly sees your IP address."}
          </dd>
        </div>
        {volunteer && (
          <div>
            <dt>The volunteer</dt>
            <dd>
              Your two browsers verify the contact codes you exchanged
              privately. The volunteer passes one encrypted group invitation and
              its reply, and can see your network addresses and when you
              connect. Only the group receives your messages and files.
            </dd>
          </div>
        )}
        {discovery === "exchange" && !volunteer && (
          <div>
            <dt>The person you invite and the app you use</dt>
            <dd>
              You copy an offer and a reply between browsers. These contain
              group keys and connection details, which can include IP addresses.
              Anyone who can read what you share can see those details.
            </dd>
          </div>
        )}
        {custom && (
          <div>
            <dt>Your two introduction servers</dt>
            <dd>
              <bdi>{new URL(custom.origins[0]).host}</bdi> and{" "}
              <bdi>{new URL(custom.origins[1]).host}</bdi> see your IP and when
              you connect. Each browser downloads the same set of encrypted
              introductions and uses the link’s secret to find its match.
            </dd>
          </div>
        )}
        {usesHostedStores && (
          <div>
            <dt>
              {hosted
                ? "p2party’s introduction servers"
                : "p2party’s reconnection servers"}
            </dt>
            <dd>
              {hosted
                ? "Each browser downloads the same set of encrypted introductions. The secret in your link lets it find its match."
                : "If all peer connections close, a secret the two browsers shared earlier lets them find each other again."}{" "}
              One operator runs both servers and the booking service. It sees IP
              addresses and times and can match the two visits for a booking. It
              receives no chat, files or member list.
            </dd>
          </div>
        )}
        {lookup ? (
          <div>
            <dt>p2party’s address lookup (STUN)</dt>
            <dd>
              This service tells your browser the IP address and port it sees on
              your request. It also sees the time. It receives no room name or
              member list.
            </dd>
          </div>
        ) : (
          <div>
            <dt>
              {discovery === "exchange" && !usesHostedStores
                ? "Connection services"
                : "Address lookup is off"}
            </dt>
            <dd>
              {discovery === "exchange" && !usesHostedStores
                ? "Your browser sends no introductions or address lookups to p2party."
                : "Your browser tries the addresses it already has and sends no STUN requests."}
              {!offline &&
                " Loading p2party.com itself shares your IP with the website."}
            </dd>
          </div>
        )}
        {namedRoom && (
          <div>
            <dt>Named-room signaling</dt>
            <dd>
              The signaling server keeps your existing named-room registration.
              Members approve private-group guests in their browsers, so those
              guests send no named-room registration.
            </dd>
          </div>
        )}
        {paid && discovery === "blind" && (
          <div>
            <dt>Hazel testnet</dt>
            <dd>
              The wallet signs a transfer. Validators publish its receipt and
              the operator can match the payment to the booking. It contains no
              group invitation or chat.
            </dd>
          </div>
        )}
      </dl>
    </section>
  );
}
