import { useCallback, useEffect, useRef, useState } from "react";
import {
  makeVolunteerJob,
  makeVolunteerOffer,
  readVolunteerAnswer,
  volunteerInviteLink,
  VOLUNTEER_DEFAULT_BYTES,
  VOLUNTEER_MAX_BYTES,
  VOLUNTEER_INTRO_MS,
  type VolunteerOffer,
} from "../lib/volunteerInvite";
import type {
  createVolunteerRelay,
  VolunteerRole,
} from "../lib/volunteerTransport";
import { requiresDirectConsent } from "../lib/roomConnection";
import { volunteeringAllowed } from "../lib/volunteerPreference";
import {
  CopyPrivateCode,
  NetworkChoice,
  PastePrivateCode,
} from "./VolunteerControls";

type Relay = ReturnType<typeof createVolunteerRelay>;
const roles: readonly VolunteerRole[] = ["initiator", "responder"];

export default function VolunteerHost() {
  const [useStun, setUseStun] = useState(false);
  const [maxBytes, setMaxBytes] = useState(VOLUNTEER_DEFAULT_BYTES as number);
  const [offers, setOffers] = useState<VolunteerOffer[]>([]);
  const [accepted, setAccepted] = useState<VolunteerRole[]>([]);
  const [busy, setBusy] = useState(false);
  const [bytes, setBytes] = useState(0);
  const [notice, setNotice] = useState("");
  const [finished, setFinished] = useState(false);
  const handle = useRef<Relay | null>(null);
  const generation = useRef(0);
  const close = useCallback(() => {
    generation.current++;
    handle.current?.close();
    handle.current = null;
  }, []);
  const end = useCallback(() => {
    close();
    setOffers([]);
    setAccepted([]);
    setBusy(false);
    setFinished(false);
    setNotice("Volunteering for this introduction has stopped.");
  }, [close]);
  useEffect(() => {
    window.addEventListener("pagehide", end);
    return () => {
      window.removeEventListener("pagehide", end);
      close();
    };
  }, [close, end]);

  const begin = async () => {
    if (busy || handle.current || !volunteeringAllowed()) return;
    if (requiresDirectConsent()) {
      setNotice(
        "Your room settings require a relay. Allow direct connections in room settings to offer a direct introduction.",
      );
      return;
    }
    const run = ++generation.current;
    setBusy(true);
    setNotice("");
    setBytes(0);
    setFinished(false);
    try {
      const { createVolunteerRelay } =
        await import("../lib/volunteerTransport");
      if (run !== generation.current || !volunteeringAllowed()) return;
      const job = makeVolunteerJob(maxBytes);
      const relay = createVolunteerRelay({
        expiresAt: job.expiresAt,
        maxBytes: job.maxBytes,
        useStun,
        onStats: (stats) => {
          if (run === generation.current) setBytes(stats.bytes);
        },
        onStatus: (status) => {
          if (run !== generation.current) return;
          if (status === "forwarding")
            setNotice(
              "Both people are connected to you. Forwarding their encrypted introduction.",
            );
          if (["complete", "expired", "closed", "failed"].includes(status)) {
            setFinished(true);
            setNotice(
              status === "complete"
                ? "The two browsers exchanged their connection details. Your part is finished."
                : status === "expired"
                  ? "The time limit has been reached. Forwarding has stopped."
                  : "The volunteer connection has closed.",
            );
          }
        },
        onError: (reason) => {
          if (run === generation.current) {
            setFinished(true);
            setNotice(
              reason.includes("20 seconds")
                ? "One person could not reach you directly. For different networks, try a fresh invitation with the optional STUN address check."
                : reason.includes("limit")
                  ? "Your forwarding limit was reached. This introduction has stopped."
                  : reason.includes("expired")
                    ? "This introduction has expired."
                    : "A volunteer connection closed. Ask both people to use a fresh invitation.",
            );
          }
        },
      });
      handle.current = relay;
      const invitations = await Promise.all(
        roles.map(async (role) =>
          makeVolunteerOffer(job, role, await relay.createOffer(role)),
        ),
      );
      if (run === generation.current) setOffers(invitations);
    } catch {
      if (run === generation.current) {
        close();
        setBusy(false);
        setNotice(
          "This browser could not create the two links. Keep the tab open and try again.",
        );
      }
    } finally {
      if (run === generation.current) setBusy(false);
    }
  };
  return (
    <div className='vol-host'>
      {offers.length === 0 && !busy ? (
        <>
          <p>
            Help one pair for up to {VOLUNTEER_INTRO_MS / 60000} minutes. You
            choose who gets the links. Closing this tab stops the introduction.
          </p>
          <label className='vol-field vol-limit'>
            Forwarding limit
            <select
              value={maxBytes}
              onChange={(event) => setMaxBytes(Number(event.target.value))}
            >
              {[VOLUNTEER_DEFAULT_BYTES, VOLUNTEER_MAX_BYTES].map((n) => (
                <option value={n} key={n}>
                  {n / 1024} KiB
                </option>
              ))}
            </select>
          </label>
          <NetworkChoice enabled={useStun} change={setUseStun} />
          <button
            type='button'
            className='ex-button'
            onClick={() => void begin()}
          >
            Create two private invitations
          </button>
        </>
      ) : (
        <>
          {busy && <p role='status'>Preparing the private invitations…</p>}
          {offers.length > 0 && !finished && (
            <>
              <p>
                Send a different link to each person. They’ll each send you a
                reply code. Keep this tab open.
              </p>
              {offers.map((offer, i) => (
                <section
                  key={offer.role}
                  className='vol-step'
                  aria-label={`Person ${i + 1}`}
                >
                  <h3>Person {i + 1}</h3>
                  {accepted.includes(offer.role) ? (
                    <p>Reply accepted.</p>
                  ) : (
                    <>
                      <CopyPrivateCode
                        value={volunteerInviteLink(offer)}
                        label='Copy invitation'
                      />
                      <PastePrivateCode
                        label={`Reply from person ${i + 1}`}
                        action='Accept reply'
                        problem='This reply does not match this invitation or its time has ended.'
                        accept={async (code) => {
                          const relay = handle.current;
                          if (!relay || !volunteeringAllowed()) throw Error();
                          await relay.acceptAnswer(
                            offer.role,
                            readVolunteerAnswer(code, offer).description,
                          );
                          if (relay === handle.current)
                            setAccepted((old) => [...old, offer.role]);
                        }}
                      />
                    </>
                  )}
                </section>
              ))}
            </>
          )}
          {offers.length > 0 && (
            <p className='vol-note'>
              {bytes.toLocaleString()} of {maxBytes.toLocaleString()} payload
              bytes forwarded. Network overhead uses additional bandwidth.
            </p>
          )}
          <button type='button' className='vol-secondary' onClick={end}>
            {finished ? "Clear introduction" : "Stop this introduction"}
          </button>
        </>
      )}
      {notice && (
        <p className='vol-feedback' role='status'>
          {notice}
        </p>
      )}
    </div>
  );
}
