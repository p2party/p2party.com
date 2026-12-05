import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useHydrated } from "../hooks/useHydrated";
import { roomCryptoEnabled } from "../lib/inviteProblems";
import { loadSessionWasmBinary } from "../protocol/wasm";
import {
  hostedStores,
  blindChatMBPerMinute,
  blindStoreOrigins,
} from "p2party/room";
import { hostedPilot as pilot } from "../lib/siteServers";
import { BLIND_DEMO_PATH } from "../lib/blindChatPaths";
import type { BlindService } from "../lib/roomConnection";
import { HostedIntroduction } from "./HostedIntroduction";

export function ConnectionTerms({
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
          ? `You both have ${pilot.startWithinSeconds / 60} minutes to choose Connect to peer. The servers then help you connect for ${pilot.seconds} seconds.`
          : `The servers help you connect for ${pilot.seconds} seconds after you choose Connect to peer.`}{" "}
        Once connected, you can chat for as long as both tabs stay open.
      </p>
      <p>
        Each browser downloads about{" "}
        <strong>
          {blindChatMBPerMinute({ origins, windowMs })} MB per minute
        </strong>{" "}
        during the introduction. Uploads use additional data.
      </p>
      <details>
        <summary>Who can see my IP address?</summary>
        <p>
          The servers you contact see your IP address. A direct peer can see it
          too.{" "}
          {hosted
            ? "p2party operates both stores. Its booking service can link the two check-ins."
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

export default function BlindIntroductionSetup({
  group = false,
  onPrepared,
  onStatus: setStatus,
}: {
  group?: boolean;
  onPrepared: (service: Exclude<BlindService, { kind: "operators" }>) => void;
  onStatus: (message: string) => void;
}) {
  const hydrated = useHydrated();
  const [checking, setChecking] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const hostedReady = useCallback(
    (host: string, guest: string) =>
      onPrepared({ kind: "reserved", host, guest }),
    [onPrepared],
  );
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
    setChecking(true);
    setStatus("Checking the two stores…");
    try {
      const [sdk, wasm] = await Promise.all([
        import("../../vendor/blind-rendezvous/trial.mjs"),
        loadSessionWasmBinary(),
      ]);
      if (!roomCryptoEnabled(sdk.trialRoomPolicy, undefined, "Ed25519"))
        throw Error("policy retired");
      const windowMs = await sdk.inspectBrowserStores(
        wasm,
        origins,
        controller.signal,
      );
      controller.signal.throwIfAborted();
      onPrepared({ kind: "custom", origins, windowMs });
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
        setChecking(false);
      }
    }
  };
  return (
    <HostedIntroduction
      advancedOnly={group}
      onReady={hostedReady}
      onStatus={setStatus}
      customPending={checking}
      conditions={
        <ConnectionTerms
          origins={hostedStores()}
          windowMs={pilot.windowMs}
          hosted
        />
      }
    >
      {!group && (
        <details className='blind-custom' name='blind-setup-option'>
          <summary>Use your own servers</summary>
          <p>
            If you already run two compatible rendezvous stores, enter their
            HTTPS addresses. Checking them sends each server your IP address and
            asks for its signed settings. Your guest joins with one link.{" "}
            <a
              href='https://github.com/p2party/p2party-js/blob/aaa74c2138b2a477d894335577c251947f485051/examples/browser-rendezvous/README.md#chat-with-another-person-using-your-stores'
              target='_blank'
              rel='noopener noreferrer'
            >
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
                disabled={!hydrated || checking}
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
                disabled={!hydrated || checking}
                name='b'
                placeholder='https://…'
                required
                maxLength={400}
              />
            </label>
            <button
              type='submit'
              className='ex-button'
              disabled={!hydrated || checking}
            >
              {checking ? "Checking stores…" : "Verify servers and create link"}
            </button>
          </form>
        </details>
      )}
      <noscript>
        Enable JavaScript to create or open a blind-chat invitation.
      </noscript>
      {!group && (
        <div className='blind-alternatives'>
          <a className='blind-secondary' href={BLIND_DEMO_PATH}>
            Try the demo on this device <span aria-hidden='true'>→</span>
          </a>
        </div>
      )}
    </HostedIntroduction>
  );
}
