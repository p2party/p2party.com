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

const lifetimeMs = 60_000;

export default function BlindPeerChat() {
  const hydrated = useHydrated();
  const [invite, setInvite] = useState<BlindChatInvite | null>(null);
  const [guest, setGuest] = useState(false);
  const [status, setStatus] = useState("");
  const [phase, setPhase] = useState<
    "idle" | "checking" | "waiting" | "connected"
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
    setStatus("Waiting for your peer to connect to the same stores…");
    endTime.current = Date.now() + lifetimeMs;
    setExpires(endTime.current);
    const expire = () => {
      if (active.current !== controller) return;
      const left = endTime.current - Date.now();
      if (left > 0) {
        timeout = window.setTimeout(expire, left);
        return;
      }
      closeSession();
      setPhase("idle");
      setSending(false);
      setStatus("The session time ended.");
    };
    let timeout = window.setTimeout(expire, lifetimeMs);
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
      const admission = invite.guestPass
        ? await activateHosted(
            ownPass.current || invite.guestPass,
            controller.signal,
          )
        : undefined;
      if (admission) {
        endTime.current = admission.endsAt;
        setExpires(admission.endsAt);
        clearTimeout(timeout);
        timeout = window.setTimeout(
          expire,
          Math.max(0, admission.endsAt - Date.now()),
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
          if (!controller.signal.aborted && stage === "identity")
            setStatus(
              "Peer found. Checking their identity and live connection…",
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
      setStatus(
        message.includes("cannot verify the live connection certificate")
          ? "This browser cannot check the live certificate. Open your invitation in Chromium."
          : message.includes("introduction pass") ||
              message.includes("invitation's time") ||
              message.includes("retired")
            ? message
            : !peer.current
              ? "Could not connect. Open the same invitation on both devices and check that the stores are online."
              : "The connection closed. Reconnect with the same invitation to try again.",
      );
    } finally {
      clearTimeout(timeout);
      if (active.current === controller) {
        closeSession();
        setPhase("idle");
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
          : !invite
            ? "Invite one person"
            : guest
              ? "Join the conversation"
              : "Your private invitation"}
      </h2>
      {!invite ? (
        <>
          <HostedIntroduction onReady={hostedReady} />
          <details className='blind-custom'>
            <summary>Use your own stores</summary>
            <p>
              Enter two participating operators’ HTTPS addresses. Your guest
              only needs the link.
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
                  : "Create with these stores"}
              </button>
            </form>
          </details>
          <noscript>
            Enable JavaScript to create or open a blind-chat invitation.
          </noscript>
          <p className='blind-privacy-note'>
            Share the invitation privately. Anyone who has it can try to join.
          </p>
          <div className='blind-alternatives'>
            <a className='blind-secondary' href={BLIND_DEMO_PATH}>
              Try the demo on this device <span aria-hidden='true'>→</span>
            </a>
            <details>
              <summary>Which devices run the stores?</summary>
              <p>
                The default pair runs on p2party’s Hazel validator host. Each
                store has its own identity and database. Your phone or laptop
                joins as a chat client. For group chat,{" "}
                <a href='/rooms/'>use a named room</a>.
              </p>
              <a href='https://github.com/p2party/p2party-js/blob/aaa74c2138b2a477d894335577c251947f485051/examples/browser-rendezvous/README.md#chat-with-another-person-using-your-stores'>
                Set up a store on your server
              </a>
            </details>
          </div>
        </>
      ) : (
        <>
          {phase !== "connected" && (
            <>
              {guest ? (
                <p>
                  Your invitation includes both stores. Open it in Chrome or
                  another Chromium browser and choose{" "}
                  <strong>Connect to peer</strong> while your host is online.
                </p>
              ) : (
                <>
                  <p>
                    Send this link privately to one person. When you’re both
                    online, each of you chooses <strong>Connect to peer</strong>{" "}
                    in a Chromium browser.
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
              <div className='blind-endpoints'>
                <p>
                  Connecting uses about{" "}
                  <strong>{blindChatMBPerMinute(invite)} MB per minute</strong>.
                  Keep this tab open.{" "}
                  {invite.guestPass
                    ? "Connect within three minutes of creating the invitation. Each person has one minute from connecting."
                    : "You can extend the first minute."}
                </p>
                <p>
                  Your peer, the two stores and the STUN service that finds a
                  route can see your IP.
                </p>
                <p className='blind-hosts'>
                  Stores <bdi>{invite.origins[0]}</bdi> ·{" "}
                  <bdi>{invite.origins[1]}</bdi>
                </p>
              </div>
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
              className='ex-text-button'
              onClick={() => {
                closeSession();
                forget();
                setPhase("idle");
                setSending(false);
                setStatus("Chat closed.");
              }}
            >
              {phase === "idle" ? "Discard invitation" : "End chat"}
            </button>
          </div>
        </>
      )}
      <p role='status'>{status}</p>
    </section>
  );
}
