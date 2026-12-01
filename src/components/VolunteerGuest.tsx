import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  makeVolunteerAnswer,
  readVolunteerContact,
  volunteerAnswerText,
  volunteerContactText,
  volunteerInviteStatus,
  type VolunteerOffer,
} from "../lib/volunteerInvite";
import { VOLUNTEER_MAX_TEXT_BYTES } from "../lib/volunteerLimits";
import type { createVolunteerEndpoint } from "../lib/volunteerTransport";
import { requiresDirectConsent } from "../lib/roomConnection";
import {
  CopyPrivateCode,
  NetworkChoice,
  PastePrivateCode,
} from "./VolunteerControls";

type Endpoint = Awaited<ReturnType<typeof createVolunteerEndpoint>>;
type Step =
  "review" | "preparing" | "exchange" | "connecting" | "chat" | "ended";
const otherRole = (offer: VolunteerOffer) =>
  offer.role === "initiator" ? "responder" : "initiator";

export default function VolunteerGuest({
  offer,
  dismiss,
}: {
  offer: VolunteerOffer;
  dismiss: () => void;
}) {
  const [step, setStep] = useState<Step>("review");
  const [validity, setValidity] = useState(() => volunteerInviteStatus(offer));
  const [useStun, setUseStun] = useState(false);
  const [reply, setReply] = useState("");
  const [contact, setContact] = useState("");
  const [notice, setNotice] = useState("");
  const [messages, setMessages] = useState<{ mine: boolean; text: string }[]>(
    [],
  );
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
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
        onMessage: (text) => {
          if (run === generation.current)
            setMessages((old) => [...old.slice(-49), { mine: false, text }]);
        },
        onStatus: (status) => {
          if (run !== generation.current) return;
          if (status === "authenticating")
            setNotice("Checking your peer’s contact code…");
          if (status === "connecting")
            setNotice("Opening the direct connection…");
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
            setStep("ended");
            setNotice(
              reason.includes("expired")
                ? "This introduction has expired. Ask the volunteer for a fresh invitation."
                : reason.includes("direct connection") ||
                    reason.includes("reach")
                  ? "The browsers could not reach each other directly. Across different networks, try a fresh invitation with the optional STUN address check. Try another network if direct connections are blocked."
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
    setStep("connecting");
    setNotice("Waiting for both replies and the other person’s contact check…");
    try {
      await peer.connect();
      if (endpoint.current === peer) {
        setStep("chat");
        setNotice("");
        setReply("");
        setContact("");
      }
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
  const send = async (event: FormEvent) => {
    event.preventDefault();
    const peer = endpoint.current;
    const text = draft.trim();
    if (!text || !peer || sending) return;
    if (new TextEncoder().encode(text).length > VOLUNTEER_MAX_TEXT_BYTES) {
      setNotice("This message is too long. Send it in shorter parts.");
      return;
    }
    setSending(true);
    try {
      await peer.send(text);
      if (endpoint.current === peer) {
        setMessages((old) => [...old.slice(-49), { mine: true, text }]);
        setDraft("");
        setNotice("");
      }
    } catch {
      if (endpoint.current === peer)
        setNotice("Your message could not be sent.");
    } finally {
      setSending(false);
    }
  };
  return (
    <section className='vol-card'>
      <h2>
        {step === "chat"
          ? "Your direct chat"
          : step === "review"
            ? "Someone offered to introduce you"
            : "Your introduction"}
      </h2>
      {step === "review" && (
        <>
          <p>
            A volunteer offered to connect you with one other person. Reading
            this invitation hasn’t contacted the volunteer or p2party’s
            signaling service.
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
              action='Verify and open chat'
              problem='This contact code does not match the other participant in this introduction.'
              accept={connect}
            />
          </section>
        </>
      )}
      {step === "chat" && (
        <>
          <p>
            Your peer’s contact code matched. Messages now travel directly
            between your browsers.
          </p>
          <ol
            className='vol-messages'
            aria-label='Conversation'
            aria-live='polite'
          >
            {messages.map((message, index) => (
              <li key={index}>
                <b>{message.mine ? "You" : "Peer"}</b> {message.text}
              </li>
            ))}
          </ol>
          <form className='vol-compose' onSubmit={send}>
            <label className='vol-field'>
              Message
              <textarea
                rows={2}
                maxLength={VOLUNTEER_MAX_TEXT_BYTES}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
              />
            </label>
            <button className='ex-button' disabled={sending || !draft.trim()}>
              Send
            </button>
          </form>
        </>
      )}
      {notice && (
        <p className='vol-feedback' role='status'>
          {notice}
        </p>
      )}
      <button
        type='button'
        className='vol-secondary'
        onClick={() => {
          close();
          dismiss();
        }}
      >
        {step === "chat"
          ? "End chat"
          : step === "review" || step === "ended"
            ? "Close invitation"
            : "Cancel introduction"}
      </button>
    </section>
  );
}
