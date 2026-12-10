import { introductionStageWords } from "../lib/roomWords";
import { ROOM_PATH } from "../pages/routeTable";
import {
  beginConnectionTimeline,
  openConnectionInvitation,
  hostedStores,
  connectBlindPeer,
  blindInviteLink,
  makeBlindInvite,
  readBlindInvite,
  type BlindChatInvite,
  isRetiredBlindInvite,
  isBlindInvite,
} from "@p2party/rooms";
import { ConnectionReport } from "./VolunteerControls";
import profiles from "../../vendor/blind-rendezvous/profiles.json";
import { RoomAgreement } from "./alerts/ServerNotice";
import BlindIntroductionSetup, {
  ConnectionTerms,
} from "./BlindIntroductionSetup";
import { hostedPilot as pilot } from "../lib/siteServers";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import type { BrowserPeer } from "../../vendor/blind-rendezvous/trial.mjs";
import type { BlindService } from "@p2party/rooms";
import { requiresDirectConsent } from "../lib/roomConnection";
import { roomCryptoEnabled } from "../lib/inviteProblems";
import { loadSessionWasmBinary } from "../protocol/wasm";

const lifetimeMs = pilot.seconds * 1000;

export default function BlindPeerChat() {
  const [invite, setInvite] = useState<BlindChatInvite | null>(null);
  const [guest, setGuest] = useState(false);
  const [status, setStatus] = useState("");
  const [phase, setPhase] = useState<
    "idle" | "waiting" | "connected" | "expired"
  >("idle");
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<{ mine: boolean; text: string }[]>(
    [],
  );
  const [copied, setCopied] = useState(false);
  const active = useRef<AbortController | null>(null);
  const endTime = useRef(0);
  const [expires, setExpires] = useState(0);
  const peer = useRef<BrowserPeer | null>(null);
  const inviteRef = useRef<BlindChatInvite | null>(null);
  const ownPass = useRef("");
  const prepare = useCallback(
    (service: Exclude<BlindService, { kind: "operators" }>) => {
      const origins =
        service.kind === "reserved" ? hostedStores() : service.origins;
      const windowMs =
        service.kind === "reserved" ? pilot.windowMs : service.windowMs;
      const next: BlindChatInvite = makeBlindInvite(
        ...origins,
        windowMs,
        crypto.getRandomValues(new Uint8Array(32)),
      );
      if (service.kind === "reserved") {
        ownPass.current = service.host;
        next.guestPass = service.guest;
      }
      openConnectionInvitation("blind");
      inviteRef.current = next;
      setGuest(false);
      setInvite(next);
      setStatus("");
    },
    [],
  );
  function closeSession() {
    active.current?.abort();
    active.current = null;
    void peer.current?.stop();
    peer.current = null;
  }
  function forget() {
    inviteRef.current?.secret.fill(0);
    inviteRef.current = null;
    ownPass.current = "";
    setInvite(null);
    setGuest(false);
    setMessages([]);
    setDraft("");
    setCopied(false);
    setExpires(0);
  }
  useEffect(() => {
    const read = () => {
      if (!isBlindInvite(location.hash)) return;
      const hash = location.hash;
      history.replaceState(history.state, "", location.pathname);
      closeSession();
      forget();
      setPhase("idle");
      setStatus("");
      try {
        inviteRef.current = readBlindInvite(hash);
        openConnectionInvitation("blind");
        setInvite(inviteRef.current);
        setGuest(true);
      } catch {
        setStatus(
          isRetiredBlindInvite(hash)
            ? "This invitation uses a retired store format. Ask your peer to send a new invitation."
            : "The invitation is incomplete. Ask your peer to send it again.",
        );
      }
    };
    const leave = () => {
      closeSession();
      forget();
      setPhase("idle");
      setStatus("");
    };
    read();
    window.addEventListener("hashchange", read);
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("hashchange", read);
      window.removeEventListener("pagehide", leave);
      closeSession();
    };
  }, []);
  // Keep the new-invitation action available if the direct channel closes early.
  useEffect(() => {
    if (!invite?.guestPass || phase !== "idle" || !expires) return;
    const timeout = window.setTimeout(
      () => {
        setPhase("expired");
        setStatus(
          "The introduction has ended. Create a fresh link to reconnect.",
        );
      },
      Math.max(0, expires - Date.now()),
    );
    return () => clearTimeout(timeout);
  }, [invite, phase, expires]);
  // Warm same-origin code when a visitor holds an invitation. Only Connect
  // authorizes this participant to check in or contact the stores.
  useEffect(() => {
    if (invite && roomCryptoEnabled(profiles.roomPolicy, undefined, "Ed25519"))
      void Promise.all([
        import("../../vendor/blind-rendezvous/trial.mjs"),
        loadSessionWasmBinary(),
      ]).catch(() => undefined);
  }, [invite]);
  const append = (mine: boolean, text: string) =>
    setMessages((old) => [...old, { mine, text }]);
  const start = async () => {
    if (!invite || active.current) return;
    beginConnectionTimeline("blind");
    const controller = new AbortController();
    active.current = controller;
    setPhase("waiting");
    setMessages([]);
    setStatus(
      invite.guestPass
        ? "Waiting for the other person to choose Connect to peer. The introduction starts when you’re both ready."
        : "Looking for the other browser. Keep both tabs open.",
    );
    endTime.current = 0;
    setExpires(0);
    let timedOut = false;
    try {
      if (requiresDirectConsent())
        throw Error(
          "This browser previously required a relay. Open room connection settings and allow direct connections to join.",
        );
      const session = await connectBlindPeer({
        invite,
        seat: ownPass.current || invite.guestPass,
        signal: controller.signal,
        onAdmission: (end) => {
          endTime.current = end;
          setExpires(end);
          setStatus(
            "Both people are ready. Contacting the introduction servers…",
          );
        },
        onIntroductionEnd: (connected) => {
          if (active.current !== controller) return;
          if (connected) setStatus("Connected. The introduction is complete.");
          else timedOut = true;
        },
        onProgress: (stage) => setStatus(introductionStageWords[stage]),
      });
      if (controller.signal.aborted) {
        await session.stop();
        return;
      }
      peer.current = session;
      setPhase("connected");
      setStatus("Connected. Messages are encrypted between your two browsers.");
      while (!controller.signal.aborted) {
        try {
          const bytes = await session.receive(lifetimeMs);
          if (!controller.signal.aborted)
            append(false, new TextDecoder().decode(bytes).slice(0, 2000));
        } catch (error) {
          if (!(
            error instanceof Error &&
            error.name === "PrototypeRunTimeoutError" &&
            !controller.signal.aborted
          ))
            throw error;
        }
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      const message = error instanceof Error ? error.message : "";
      timedOut ||=
        !!invite.guestPass &&
        ((endTime.current > 0 && Date.now() >= endTime.current) ||
          message.includes("invitation's time has ended"));
      setStatus(
        timedOut
          ? peer.current
            ? "Your peer disconnected. The introduction has ended. Create a fresh link to reconnect."
            : error instanceof Error &&
                error.name === "BlindIntroductionExpiredError"
              ? message + " Create a fresh invitation to try again."
              : "This introduction has ended. Create a fresh link to reconnect."
          : error instanceof Error && error.name === "BlindChatConnectionError"
            ? message
            : message.includes("introduction pass") ||
                message.includes("invitation's time") ||
                message.includes("retired")
              ? message
              : !peer.current
                ? "Could not connect. Open the same invitation on both devices and check that the stores are online."
                : invite.guestPass
                  ? "The other browser disconnected. You can both reconnect while the introduction is still open."
                  : "The connection closed. Reconnect with the same invitation to try again.",
      );
    } finally {
      if (active.current === controller) {
        closeSession();
        setPhase(timedOut ? "expired" : "idle");
        setSending(false);
      }
    }
  };
  const send = async (event: FormEvent) => {
    event.preventDefault();
    const session = peer.current,
      text = draft.trim();
    if (!session || sending || !text) return;
    setSending(true);
    try {
      await session.send(new TextEncoder().encode(text));
      if (peer.current === session) {
        append(true, text);
        setDraft("");
      }
    } catch {
      if (peer.current === session)
        setStatus(
          "The message could not be sent. Check the connection before trying again.",
        );
    } finally {
      if (peer.current === session) setSending(false);
    }
  };
  const link = invite ? blindInviteLink(invite, location.origin) : "";
  return (
    <section
      id='blind-chat'
      aria-labelledby='blind-chat-heading'
      className='site-paper rendezvous-trial blind-chat'
    >
      <h2 id='blind-chat-heading' className='site-section-title'>
        {phase === "connected"
          ? "Conversation"
          : phase === "expired"
            ? "This chat has ended"
            : !invite
              ? "Invite someone"
              : guest
                ? "Join the conversation"
                : "Your private invitation"}
      </h2>
      <p role='status' className='blind-feedback'>
        {status}
      </p>
      {invite && <ConnectionReport />}
      {!invite ? (
        <>
          <BlindIntroductionSetup onPrepared={prepare} onStatus={setStatus} />
        </>
      ) : (
        <>
          {phase !== "connected" && phase !== "expired" && (
            <>
              {guest ? (
                phase === "idle" && (
                  <p>
                    Keep this tab open while your host joins. You can connect
                    without a wallet.
                  </p>
                )
              ) : (
                <>
                  <p>
                    Send this link privately to your guest. Anyone who has it
                    can try to join.
                  </p>
                  <div className='blind-copy'>
                    <label>
                      Private invitation
                      <input
                        readOnly
                        value={link}
                        onFocus={(event) => event.currentTarget.select()}
                      />
                    </label>
                    <button
                      type='button'
                      className='ex-text-button'
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(link);
                          setCopied(true);
                        } catch {
                          setStatus("Select and copy the invitation above.");
                        }
                      }}
                    >
                      {copied ? "Invitation copied" : "Copy invitation"}
                    </button>
                  </div>
                </>
              )}
            </>
          )}
          {phase === "connected" && (
            <>
              <ul
                aria-label='Conversation'
                aria-live='polite'
                className='blind-messages'
              >
                {messages.map((m, i) => (
                  <li key={i}>
                    <strong>{m.mine ? "You" : "Peer"}</strong> {m.text}
                  </li>
                ))}
              </ul>
              <form onSubmit={send} className='blind-composer'>
                <label>
                  Message
                  <input
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    maxLength={2000}
                    required
                  />
                </label>
                <button
                  className='ex-button'
                  type='submit'
                  disabled={sending || !draft.trim()}
                >
                  Send
                </button>
              </form>
            </>
          )}
          {guest && phase === "idle" && (
            <RoomAgreement action='Connect to peer' />
          )}
          <div className='blind-controls'>
            {phase === "idle" && (
              <button className='ex-button' type='button' onClick={start}>
                Connect to peer
              </button>
            )}
            <button
              type='button'
              className={phase === "expired" ? "ex-button" : "ex-text-button"}
              onClick={() => {
                closeSession();
                forget();
                setPhase("idle");
                setSending(false);
                setStatus(phase === "expired" ? "" : "Chat closed.");
              }}
            >
              {phase === "expired"
                ? "Start a new chat"
                : phase === "idle"
                  ? "Discard invitation"
                  : "End chat"}
            </button>
          </div>
          {phase === "idle" && (
            <ConnectionTerms
              origins={invite.origins}
              windowMs={invite.windowMs}
              hosted={!!invite.guestPass}
            />
          )}
        </>
      )}
      {invite &&
        (phase === "expired" ||
          (phase === "idle" && expires > 0 && status)) && (
          <a className='blind-secondary' href={ROOM_PATH}>
            Open a room instead
          </a>
        )}
    </section>
  );
}
