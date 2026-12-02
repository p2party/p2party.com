import { useCallback, useEffect, useRef, useState } from "react";
import {
  makeVolunteerAnswer,
  readVolunteerContact,
  volunteerAnswerText,
  volunteerContactText,
  volunteerInviteStatus,
  type VolunteerOffer,
} from "../lib/volunteerInvite";
import { readRollingInvite } from "../lib/rollingGroupInvite";
import type { VolunteerGroup } from "./PrivateGroupDialog";
import type { createVolunteerEndpoint } from "../lib/volunteerTransport";
import { requiresDirectConsent } from "../lib/roomConnection";
import {
  CopyPrivateCode,
  NetworkChoice,
  PastePrivateCode,
} from "./VolunteerControls";

type Endpoint = Awaited<ReturnType<typeof createVolunteerEndpoint>>;
type Step =
  | "review"
  | "preparing"
  | "exchange"
  | "contacting-volunteer"
  | "waiting-for-person"
  | "connecting"
  | "ended";
const otherRole = (offer: VolunteerOffer) =>
  offer.role === "initiator" ? "responder" : "initiator";

export default function VolunteerGuest({
  offer,
  dismiss,
  onIntroduced,
}: {
  offer: VolunteerOffer;
  dismiss: () => void;
  onIntroduced: (group: VolunteerGroup) => void;
}) {
  const [step, setStep] = useState<Step>("review");
  const [validity, setValidity] = useState(() => volunteerInviteStatus(offer));
  const [useStun, setUseStun] = useState(false);
  const [reply, setReply] = useState("");
  const [contact, setContact] = useState("");
  const [notice, setNotice] = useState("");
  const endpoint = useRef<Endpoint | null>(null);
  const generation = useRef(0);
  const close = useCallback(() => {
    generation.current++;
    endpoint.current?.close();
    endpoint.current = null;
  }, []);
  const leave = useCallback(() => {
    close();
    setStep("ended");
    setReply("");
    setContact("");
    setNotice("This connection has ended.");
  }, [close]);
  useEffect(() => {
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      close();
    };
  }, [close, leave]);
  useEffect(() => {
    let timer: number | undefined;
    function update() {
      const now = Date.now();
      const state = volunteerInviteStatus(offer, now);
      setValidity(state);
      if (state !== "expired") {
        const next = state === "upcoming" ? offer.issuedAt : offer.expiresAt;
        timer = window.setTimeout(update, Math.min(next - now, 2_147_483_647));
      }
    }
    update();
    return () => clearTimeout(timer);
  }, [offer]);

  const prepare = async () => {
    if (step !== "review" || volunteerInviteStatus(offer) !== "available")
      return;
    if (requiresDirectConsent()) {
      setNotice(
        "Your room settings require a relay. Allow direct connections in room settings to make a direct connection.",
      );
      return;
    }
    const run = ++generation.current;
    setStep("preparing");
    setNotice("");
    try {
      const { createVolunteerEndpoint } =
        await import("../lib/volunteerTransport");
      if (run !== generation.current) return;
      const peer = await createVolunteerEndpoint({
        role: offer.role,
        expiresAt: offer.expiresAt,
        useStun,
        onStatus: (status) => {
          if (run !== generation.current) return;
          if (status === "contacting-volunteer") {
            setStep(status);
            setNotice(
              "Connecting to the volunteer. Make sure they paste your reply code.",
            );
          }
          if (status === "volunteer-unconfirmed")
            setNotice(
              "Your browser hasn’t reached the volunteer. If they’re still pasting your reply, keep this tab open. If they already accepted it, ask for a fresh invitation and enable the address check on both devices, or try another network.",
            );
          if (status === "waiting-for-person") {
            setStep(status);
            setNotice(
              "You’re connected to the volunteer. Waiting for the other person to finish connecting. If they need your contact code, send it to them privately.",
            );
          }
          if (status === "authenticating") {
            setStep("connecting");
            setNotice("Checking your peer’s contact code…");
          }
          if (status === "connecting")
            setNotice("Exchanging the peer-hosted group invitation…");
          if (["expired", "failed", "closed"].includes(status)) {
            setStep("ended");
            setNotice(
              status === "expired"
                ? "The introduction expired. Ask the volunteer for a fresh invitation."
                : "The connection has closed. Ask the volunteer for a fresh invitation to try again.",
            );
          }
        },
        onError: (reason) => {
          if (run === generation.current) {
            close();
            setStep("ended");
            setNotice(
              reason.includes("expired")
                ? "This introduction has expired. Ask the volunteer for a fresh invitation."
                : reason.includes("direct connection") ||
                    reason.includes("reach")
                  ? "Your browser could not keep a direct connection to the volunteer. Ask for a fresh invitation and enable the address check on both devices, or try another network."
                  : "The connection closed. Make sure both people exchanged their contact codes directly and kept their tabs open.",
            );
          }
        },
      });
      if (run !== generation.current) {
        peer.close();
        return;
      }
      endpoint.current = peer;
      const description = await peer.answerOffer(offer.description);
      if (run !== generation.current) return;
      setReply(volunteerAnswerText(makeVolunteerAnswer(offer, description)));
      setContact(volunteerContactText(offer.jobId, peer.contact));
      setStep("exchange");
    } catch {
      if (run === generation.current) {
        close();
        setStep("review");
        setNotice(
          "This browser could not prepare a reply. Check the invitation and its expiry, then try again.",
        );
      }
    }
  };
  const connect = async (value: string) => {
    const peer = endpoint.current;
    if (!peer || volunteerInviteStatus(offer) !== "available") throw Error();
    peer.pinPeer(readVolunteerContact(value, offer.jobId, otherRole(offer)));
    try {
      const channel = await peer.connect();
      const groupOffer =
        offer.role === "responder"
          ? readRollingInvite(await channel.receive())
          : undefined;
      if (endpoint.current !== peer) return;
      // The room now owns the short-lived channel. Its verified membership and
      // messages use the regular group implementation.
      endpoint.current = null;
      generation.current++;
      onIntroduced({ channel, offer: groupOffer, lookup: useStun });
    } catch {
      if (endpoint.current === peer) {
        close();
        setStep("ended");
        setNotice(
          "The direct connection did not open. Ask both people to check their codes and try a fresh introduction.",
        );
      }
    }
  };
  return (
    <section className='vol-card'>
      <h2>
        {step === "review"
          ? "Someone offered to introduce you"
          : "Your introduction"}
      </h2>
      {step === "review" && (
        <>
          <p>
            A volunteer offered to introduce you to one person in a private
            group. You can chat and share files after the volunteer leaves.
            Opening p2party.com shares your IP with the website. The invitation
            stays in this browser until you connect.
          </p>
          <dl className='vol-facts'>
            <div>
              <dt>Offer ends</dt>
              <dd>
                <time dateTime={new Date(offer.expiresAt).toISOString()}>
                  {new Date(offer.expiresAt).toLocaleString()}
                </time>
              </dd>
            </div>
            <div>
              <dt>Volunteer’s limit</dt>
              <dd>{offer.maxBytes / 1024} KiB · Free</dd>
            </div>
          </dl>
          {validity === "available" ? (
            <>
              <p>
                To continue, you’ll send a reply to the volunteer and exchange
                contact codes privately with the person you want to meet. The
                volunteer and that person may see your network address.
              </p>
              <NetworkChoice enabled={useStun} change={setUseStun} />
              <button
                type='button'
                className='ex-button'
                onClick={() => void prepare()}
              >
                Connect to the volunteer
              </button>
              <p className='vol-note'>
                A link can still be within its time limit after the volunteer
                has gone offline.
              </p>
            </>
          ) : (
            <p role='status'>
              {validity === "expired"
                ? "This offer has expired. Ask the volunteer for a new link."
                : "The offer’s start time is in the future. Check your device clock."}
            </p>
          )}
        </>
      )}
      {step === "preparing" && <p role='status'>Preparing your reply…</p>}
      {step === "exchange" && (
        <>
          <section className='vol-step'>
            <h3>Reply to the volunteer</h3>
            <p>
              Send this code back to the person who gave you the invitation.
            </p>
            <CopyPrivateCode value={reply} label='Copy reply code' />
          </section>
          <section className='vol-step'>
            <h3>Check who you’re meeting</h3>
            <p>
              Exchange contact codes directly with the other participant using a
              private channel you already trust. A code supplied by the
              volunteer cannot verify the other person for you.
            </p>
            <CopyPrivateCode value={contact} label='Copy my contact code' />
            <PastePrivateCode
              label='Other person’s contact code'
              action='Verify and join group'
              problem='This contact code does not match the other participant in this introduction.'
              accept={connect}
            />
          </section>
        </>
      )}
      {notice && (
        <p className='vol-feedback' role='status'>
          {notice}
        </p>
      )}
      {step === "contacting-volunteer" && (
        <CopyPrivateCode value={reply} label='Copy reply code' />
      )}
      {step === "waiting-for-person" && (
        <CopyPrivateCode value={contact} label='Copy my contact code' />
      )}
      <button
        type='button'
        className='vol-secondary'
        onClick={() => {
          close();
          dismiss();
        }}
      >
        {step === "review" || step === "ended"
          ? "Close invitation"
          : "Cancel introduction"}
      </button>
    </section>
  );
}
