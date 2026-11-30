import { useEffect, useRef, useState, type FormEvent } from "react";
import type { BrowserPeer } from "../../vendor/blind-rendezvous/trial.mjs";
import {
  blindChatWindows,
  blindChatMBPerMinute,
  isBlindInvite,
  blindInviteLink,
  makeBlindInvite,
  readBlindInvite,
  type BlindChatInvite,
  type BlindChatProfile,
} from "../lib/blindChatInvite";
import { DEFAULT_STUN_URLS, relayOnly } from "../lib/roomConnection";
import { roomCryptoEnabled } from "../lib/inviteProblems";
import { loadSessionWasmBinary } from "../protocol/wasm";

const lifetimeMs = 60_000;

export default function BlindPeerChat() {
  const [invite, setInvite] = useState<BlindChatInvite | null>(null);
  const [storeProfile, setStoreProfile] = useState<BlindChatProfile>("compact");
  const [status, setStatus] = useState("");
  const [phase, setPhase] = useState<"idle" | "waiting" | "connected">("idle");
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
  function closeSession() {
    active.current?.abort();
    active.current = null;
    void peer.current?.stop();
    peer.current = null;
  }
  function forget() {
    inviteRef.current?.secret.fill(0);
    inviteRef.current = null;
    setInvite(null);
    setMessages([]);
    setDraft("");
    setCopied(false);
  }
  useEffect(() => {
    const read = () => {
      if (!isBlindInvite(location.hash)) return;
      const hash = location.hash;
      history.replaceState(
        history.state,
        "",
        location.pathname + location.search + "#blind-chat",
      );
      closeSession();
      forget();
      setPhase("idle");
      setStatus("");
      try {
        inviteRef.current = readBlindInvite(hash);
        setInvite(inviteRef.current);
      } catch {
        setStatus(
          "The invitation is incomplete. Ask your peer to send it again.",
        );
      }
      document.getElementById("blind-chat")?.scrollIntoView();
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
  const create = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const next = makeBlindInvite(
        String(form.get("a")),
        String(form.get("b")),
        Number(form.get("window")),
        crypto.getRandomValues(new Uint8Array(32)),
        storeProfile,
      );
      inviteRef.current = next;
      setInvite(next);
      setStatus("");
    } catch {
      setStatus(
        "Enter two different HTTPS store origins, such as https://store.example.",
      );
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
      const session = await sdk.connectBrowserPeer({
        wasm,
        capability: invite.secret.slice(),
        origins: invite.origins,
        windowMs: invite.windowMs,
        profile: invite.profile,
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
          : message.includes("retired")
            ? message
            : !peer.current
              ? "Could not connect. Check the profile and interval with both store operators and open the same invitation on both devices."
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
        Blind chat with a peer
      </h2>
      {!invite ? (
        <>
          <p>
            Have access to two rendezvous stores? Invite one person to a private
            conversation. Both browsers must be online.
          </p>
          <p>
            <a href='#blind-rendezvous'>Try it on this device</a> if you don’t
            have stores.
          </p>
          <form onSubmit={create} className='blind-store-form'>
            <label>
              First store
              <input
                type='url'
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
                name='b'
                placeholder='https://…'
                required
                maxLength={400}
              />
            </label>
            <button type='submit' className='ex-button'>
              Create private invitation
            </button>
            <details className='blind-profile-settings'>
              <summary>Store settings</summary>
              <p>
                This invitation starts with Compact at one second. Use the
                profile and interval your store operators gave you.
              </p>
              <div>
                <label>
                  Store profile
                  <select
                    value={storeProfile}
                    onChange={(event) =>
                      setStoreProfile(
                        event.target.value === "full" ? "full" : "compact",
                      )
                    }
                  >
                    <option value='compact'>Compact · lower data use</option>
                    <option value='full'>Original · older stores</option>
                  </select>
                </label>
                <label>
                  Stores’ window interval
                  <select key={storeProfile} name='window' defaultValue='1000'>
                    {blindChatWindows
                      .filter((ms) => storeProfile === "compact" || ms >= 200)
                      .map((ms) => (
                        <option key={ms} value={ms}>
                          {ms} ms
                        </option>
                      ))}
                  </select>
                </label>
              </div>
            </details>
          </form>
          <details>
            <summary>Running a store?</summary>
            <p>
              Give each participant its HTTPS address, profile and window
              interval.
            </p>
            <a href='https://github.com/p2party/p2party-js/blob/aa5c50daf862cc5742d86b3725430a51e389bad6/examples/browser-rendezvous/README.md#chat-with-another-person-using-your-stores'>
              Store setup and traffic estimates
            </a>
          </details>
        </>
      ) : (
        <>
          {phase !== "connected" && (
            <>
              <p>
                Send this invitation privately. Open it on both devices, then
                choose <strong>Connect to peer</strong>.
              </p>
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
              <p className='blind-endpoints'>
                Both browsers contact <b>{invite.origins[0]}</b> and{" "}
                <b>{invite.origins[1]}</b>. Keep the tab open. At{" "}
                {invite.windowMs} ms each browser downloads about{" "}
                {blindChatMBPerMinute(invite)} MB per minute. Your session stops
                after a minute unless you extend it. The stores, p2party’s STUN
                service and your peer can see your IP address.
              </p>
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
