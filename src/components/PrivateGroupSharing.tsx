import IntroductionOperatorNotice from "./IntroductionOperatorNotice";
import type { PrivateOptions } from "../lib/roomConnection";
import type { LookupHint } from "../lib/roomLookup";
import type { IntroductionLookup } from "../lib/introductionLookup";
import { IntroductionLookupNotice } from "./IntroductionLookupNotice";
import { hostedStores } from "../lib/hostedBlindChat";

type Props = {
  config: PrivateOptions;
  selectedLookup?: LookupHint;
  afterIntroduction?: IntroductionLookup;
  volunteer?: boolean;
  restrictDirect: boolean;
  namedRoom: boolean;
  offline: boolean;
  paid: boolean;
  id: string;
};

export function PrivateGroupSharing({
  config,
  selectedLookup,
  afterIntroduction,
  volunteer = false,
  restrictDirect,
  namedRoom,
  offline,
  paid,
  id,
}: Props) {
  const { discovery, recovery, service } = config;
  const custom =
    discovery === "blind" && service?.kind === "custom" ? service : undefined;
  const operators =
    (discovery === "blind" || recovery === "blind") &&
    service?.kind === "operators"
      ? service.operators
      : undefined;
  const hosted = discovery === "blind" && !custom && !operators;
  const usesHostedStores = hosted || (recovery === "blind" && !operators);
  return (
    <section className='group-sharing' aria-labelledby={id}>
      <h3 id={id} tabIndex={-1}>
        Who receives what
      </h3>
      <dl id={id + "-data"}>
        {operators && (
          <div>
            <dt>Introduction operators</dt>
            <dd>
              <IntroductionOperatorNotice operators={operators} />
            </dd>
          </div>
        )}
        <div>
          <dt>Group members</dt>
          <dd>
            Members admit guests, sign and share the history of names and keys,
            and exchange encrypted chat and files in their browsers.{" "}
            {restrictDirect
              ? "The peer you connect through sees your IP. Extra direct connections are off."
              : "Direct peers see your IP address."}
          </dd>
        </div>
        {volunteer && (
          <div>
            <dt>The volunteer</dt>
            <dd>
              Sees both IP addresses and the connection time while forwarding
              the encrypted invitation and reply. You verify each other using
              the contact codes you exchanged privately.
            </dd>
          </div>
        )}
        {discovery === "exchange" && !volunteer && (
          <div>
            <dt>The person you invite and the app you use</dt>
            <dd>
              You pass an offer and reply through the app you choose. Anyone who
              can read them sees group keys and connection details, which can
              include IP addresses.
            </dd>
          </div>
        )}
        {custom && (
          <div>
            <dt>Your selected introduction servers</dt>
            <dd>
              <bdi>{new URL(custom.origins[0]).host}</bdi> and{" "}
              <bdi>{new URL(custom.origins[1]).host}</bdi> see your IP and when
              you connect. Your link’s secret picks out your encrypted
              introduction from a shared batch. Each server can observe every
              browser that uses it.
            </dd>
          </div>
        )}
        {usesHostedStores && (
          <div>
            <dt>
              {hosted
                ? "Hosted introduction servers"
                : "Hosted reconnection servers"}
            </dt>
            <dd>
              {hosted
                ? "Your link’s secret finds your encrypted introduction in a shared batch."
                : "A shared secret helps disconnected peers find each other again."}{" "}
              <bdi>{new URL(hostedStores[0]).host}</bdi> handles booking. It and{" "}
              <bdi>{new URL(hostedStores[1]).host}</bdi> store encrypted
              introductions. The booking operator can match the two visits by
              booking, IP and time. If everyone uses that operator, it can
              observe each visitor’s address and infer who joined the same host.
              The member list, chat and files stay with the browsers.
            </dd>
          </div>
        )}
        {selectedLookup ? (
          <div>
            <dt>Address lookup (STUN)</dt>
            <dd>
              <bdi>{selectedLookup.name}</bdi> at{" "}
              <bdi>{selectedLookup.origin}</bdi> confirms its signed entry if
              needed. Its <bdi>{selectedLookup.url}</bdi> service sees your IP
              address, port and request time, even on the same Wi-Fi.
            </dd>
          </div>
        ) : afterIntroduction ? (
          <div>
            <dt>Address lookup</dt>
            <dd>
              <IntroductionLookupNotice operator={afterIntroduction} />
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
                : "Your browser tries the addresses it already has and sends no STUN requests. Some networks may fail to connect."}
              {!offline &&
                " Loading p2party.com itself shares your IP with the website."}
            </dd>
          </div>
        )}
        {namedRoom && (
          <div>
            <dt>Named-room signaling</dt>
            <dd>
              Keeps your existing named-room registration. The group admits its
              guests directly, without registering them there.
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
