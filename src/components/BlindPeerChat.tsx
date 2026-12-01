import profiles from "../../vendor/blind-rendezvous/profiles.json";
import { HostedIntroduction } from "./HostedIntroduction";
import { activateHosted, hostedStores, pilot } from "../lib/hostedBlindChat";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useHydrated } from "../hooks/useHydrated";
import type { BrowserPeer } from "../../vendor/blind-rendezvous/trial.mjs";
import {
  blindStoreOrigins,
  blindChatMBPerMinute,
  blindInviteLink,
  makeBlindInvite,
  readBlindInvite,
  type BlindChatInvite,
} from "../lib/blindChatInvite";
import {
  BLIND_DEMO_PATH,
  RETIRED_INVITE_PREFIX,
  isBlindInvite,
} from "../lib/blindChatRoute";
import { DEFAULT_STUN_URLS, relayOnly } from "../lib/roomConnection";
import { roomCryptoEnabled } from "../lib/inviteProblems";
import { loadSessionWasmBinary } from "../protocol/wasm";

const lifetimeMs = pilot.seconds * 1000;

function ConnectionTerms({
  origins,
  windowMs,
  hosted,
}: {
  origins: [string, string];
  windowMs: number;
  hosted: boolean;
}) {
  return (
    <div className='blind-endpoints'>
      <p>
        {hosted
          ? "You both have " +
            pilot.startWithinSeconds / 60 +
            " minutes to choose Connect to peer. The " +
            pilot.seconds +
            "-second session starts when the second person chooses Connect."
          : "Your first minute starts when you connect. You can extend it in the chat."}
      </p>
      <p>
        Each browser downloads about{" "}
        <strong>
          {blindChatMBPerMinute({ origins, windowMs })} MB per minute
        </strong>{" "}
        from the two servers, even between messages. Uploads use additional
        data.
      </p>
      <details>
        <summary>Who can see my IP address?</summary>
        <p>
          Your peer and the servers that help you connect see your IP address.{" "}
          {hosted
            ? "p2party operates both stores and can compare connection times."
            : "The two store operators can compare connection times if they share records."}{" "}
          Only the two browsers can read your messages.
        </p>
        <p className='blind-hosts'>
          {origins.map((origin) => (
            <bdi key={origin}>{new URL(origin).hostname}</bdi>
          ))}
        </p>
        <a href='/protocol/#blind-rendezvous'>How blind discovery works</a>
      </details>
    </div>
  );
}

export default function BlindPeerChat() {
  const hydrated = useHydrated();
  const [invite, setInvite] = useState<BlindChatInvite | null>(null);
  const [guest, setGuest] = useState(false);
  const [status, setStatus] = useState("");
  const [phase, setPhase] = useState<
    "idle" | "checking" | "waiting" | "connected" | "expired"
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
  const hostedReady = useCallback((host: string, guestPass: string) => {
    const next = {
      ...makeBlindInvite(
        ...hostedStores,
        pilot.windowMs,
        crypto.getRandomValues(new Uint8Array(32)),
      ),
      guestPass,
    };
    ownPass.current = host;
    inviteRef.current = next;
    setGuest(false);
    setInvite(next);
    setStatus("");
  }, []);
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
        setInvite(inviteRef.current);
        setGuest(true);
      } catch {
        setStatus(
          hash.startsWith(RETIRED_INVITE_PREFIX)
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
        setStatus("The minute is over. Create a fresh link to chat again.");
      },
      Math.max(0, expires - Date.now()),
    );
    return () => clearTimeout(timeout);
  }, [invite, phase, expires]);
  // Warm same-origin code when a visitor holds an invitation. Only Connect
  // authorizes this participant to check in or contact the stores.
  useEffect(() => {
    if (invite && roomCryptoEnabled(profiles.roomPolicy))
      void Promise.all([
        import("../../vendor/blind-rendezvous/trial.mjs"),
        loadSessionWasmBinary(),
      ]).catch(() => undefined);
  }, [invite]);
  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (active.current) return;
    const form = new FormData(event.currentTarget);
    let origins: [string, string];
    try {
      origins = blindStoreOrigins(String(form.get("a")), String(form.get("b")));
    } catch {
      setStatus("Enter two different HTTPS store addresses.");
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    setPhase("checking");
    setStatus("Checking the two stores…");
    try {
      const [sdk, wasm] = await Promise.all([
        import("../../vendor/blind-rendezvous/trial.mjs"),
        loadSessionWasmBinary(),
      ]);
      if (!roomCryptoEnabled(sdk.trialRoomPolicy))
        throw Error("policy retired");
      const windowMs = await sdk.inspectBrowserStores(
        wasm,
        origins,
        controller.signal,
      );
      controller.signal.throwIfAborted();
      const next = makeBlindInvite(
        ...origins,
        windowMs,
        crypto.getRandomValues(new Uint8Array(32)),
      );
      inviteRef.current = next;
      setInvite(next);
      setStatus("");
    } catch (error) {
      if (!controller.signal.aborted) {
        const message = error instanceof Error ? error.message : "";
        setStatus(
          message.includes("same store")
            ? "Both addresses belong to the same store. Enter a second operator’s address."
            : message.includes("different schedules") ||
                message.includes("supported delivery profile")
              ? "These stores cannot work together. Ask your operators for a compatible pair."
              : message === "policy retired"
                ? "Blind chat is paused because a required algorithm has been retired."
                : "Could not verify both stores. Check their HTTPS addresses or ask the operators if they are online.",
        );
      }
    } finally {
      controller.abort();
      if (active.current === controller) {
        active.current = null;
        setPhase("idle");
      }
    }
  };
  const append = (mine: boolean, text: string) =>
    setMessages((old) => [...old.slice(-49), { mine, text }]);
  const start = async () => {
    if (!invite || active.current) return;
    if (relayOnly()) {
      setStatus(
        "Your room preference requires a relay. Blind chat currently supports direct connections. You can keep using Relay only in a named room.",
      );
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    setPhase("waiting");
    setMessages([]);
    setStatus(
      invite.guestPass
        ? "Waiting for the other person to choose Connect to peer. Your minute starts when you’re both ready."
        : "Looking for the other browser. Keep both tabs open.",
    );
    endTime.current = 0;
    setExpires(0);
    let timeout: number | undefined;
    let timedOut = false;
    const expire = () => {
      if (active.current !== controller) return;
      const left = endTime.current - Date.now();
      if (left > 0) {
        timeout = window.setTimeout(expire, left);
        return;
      }
      const connected = !!peer.current;
      closeSession();
      setPhase(invite.guestPass ? "expired" : "idle");
      setSending(false);
      setStatus(
        connected
          ? "Your minute is over. Create a fresh link to chat again."
          : "The browsers could not connect before time ran out. Try again on another network or open a named room with a relay.",
      );
    };
    const startTimer = (endsAt: number) => {
      endTime.current = endsAt;
      setExpires(endsAt);
      timeout = window.setTimeout(expire, Math.max(0, endsAt - Date.now()));
    };
    if (!invite.guestPass) startTimer(Date.now() + lifetimeMs);
    try {
      const [sdk, wasm] = await Promise.all([
        import("../../vendor/blind-rendezvous/trial.mjs"),
        loadSessionWasmBinary(),
      ]);
      controller.signal.throwIfAborted();
      if (!roomCryptoEnabled(sdk.trialRoomPolicy))
        throw Error(
          "This release has retired an algorithm required by blind chat.",
        );
      if (typeof RTCPeerConnection !== "function") {
        setStatus(
          "This browser cannot open a WebRTC data channel. Open the link in another browser.",
        );
        return;
      }
      const admission = invite.guestPass
        ? await activateHosted(
            ownPass.current || invite.guestPass,
            controller.signal,
          )
        : undefined;
      if (admission) {
        controller.signal.throwIfAborted();
        startTimer(admission.endsAt);
        setStatus(
          "Both people are ready. Contacting the introduction servers…",
        );
      }
      const session = await sdk.connectBrowserPeer({
        storeTickets: admission?.tickets,
        wasm,
        capability: invite.secret.slice(),
        origins: invite.origins,
        windowMs: invite.windowMs,
        rtcConfig: {
          iceServers: [{ urls: DEFAULT_STUN_URLS }],
          iceCandidatePoolSize: 0,
        },
        signal: controller.signal,
        onProgress: (stage) => {
          if (controller.signal.aborted || stage === "authenticated") return;
          setStatus(
            {
              discovery: "Looking for the other browser’s introduction…",
              identity:
                "Found the other browser’s introduction. Checking the invitation…",
              exchange: "Invitation verified. Exchanging connection details…",
              route: "Opening the direct connection between your browsers…",
              certificate: "Direct connection open. Checking its certificate…",
              handshake: "Certificate verified. Setting up encryption…",
            }[stage],
          );
        },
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
            !controller.signal.aborted &&
            Date.now() < endTime.current
          ))
            throw error;
        }
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      const message = error instanceof Error ? error.message : "";
      timedOut =
        !!invite.guestPass &&
        ((endTime.current > 0 && Date.now() >= endTime.current) ||
          message.includes("invitation's time has ended"));
      setStatus(
        timedOut
          ? "This link has expired. Create a fresh link to chat again."
          : error instanceof Error && error.name === "BlindChatConnectionError"
            ? message
            : message.includes("introduction pass") ||
                message.includes("invitation's time") ||
                message.includes("retired")
              ? message
              : !peer.current
                ? "Could not connect. Open the same invitation on both devices and check that the stores are online."
                : invite.guestPass
                  ? "The other browser disconnected. You can reconnect together before the minute ends."
                  : "The connection closed. Reconnect with the same invitation to try again.",
      );
    } finally {
      clearTimeout(timeout);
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
      {!invite ? (
        <>
          <HostedIntroduction
            onReady={hostedReady}
            onStatus={setStatus}
            customPending={phase === "checking"}
            conditions={
              <ConnectionTerms
                origins={hostedStores}
                windowMs={pilot.windowMs}
                hosted
              />
            }
          >
            <details className='blind-custom' name='blind-setup-option'>
              <summary>Use your own servers</summary>
              <p>
                If you already run two compatible rendezvous stores, enter their
                HTTPS addresses. Your guest still joins with one link.{" "}
                <a href='https://github.com/p2party/p2party-js/blob/aaa74c2138b2a477d894335577c251947f485051/examples/browser-rendezvous/README.md#chat-with-another-person-using-your-stores'>
                  Store setup guide
                </a>
              </p>
              <form onSubmit={create} className='blind-store-form'>
                <label>
                  First store
                  <input
                    type='url'
                    autoComplete='off'
                    spellCheck={false}
                    disabled={!hydrated || phase === "checking"}
                    name='a'
                    placeholder='https://…'
                    required
                    maxLength={400}
                  />
                </label>
                <label>
                  Second store
                  <input
                    type='url'
                    autoComplete='off'
                    spellCheck={false}
                    disabled={!hydrated || phase === "checking"}
                    name='b'
                    placeholder='https://…'
                    required
                    maxLength={400}
                  />
                </label>
                <button
                  type='submit'
                  className='ex-button'
                  disabled={!hydrated || phase === "checking"}
                >
                  {phase === "checking"
                    ? "Checking stores…"
                    : "Verify servers and create link"}
                </button>
              </form>
            </details>
            <noscript>
              Enable JavaScript to create or open a blind-chat invitation.
            </noscript>
            <div className='blind-alternatives'>
              <a className='blind-secondary' href={BLIND_DEMO_PATH}>
                Try the demo on this device <span aria-hidden='true'>→</span>
              </a>
            </div>
          </HostedIntroduction>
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
          {phase === "connected" && (
            <p>
              Ends at {new Date(expires).toLocaleTimeString()}.{" "}
              {!invite.guestPass && (
                <button
                  type='button'
                  className='ex-text-button'
                  onClick={() => {
                    endTime.current += lifetimeMs;
                    setExpires(endTime.current);
                  }}
                >
                  Add one minute
                </button>
              )}
            </p>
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
          <a className='blind-secondary' href='/rooms/'>
            Open a named room
          </a>
        )}
    </section>
  );
}
