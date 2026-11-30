import { useEffect, useRef, useState, type ReactNode } from "react";
import { useHydrated } from "../hooks/useHydrated";
import {
  checkoutKey,
  hostedStores,
  passPattern,
  pilot,
  reserveHosted,
  type PaidRequest,
} from "../lib/hostedBlindChat";
import { roomCryptoEnabled } from "../lib/inviteProblems";
import { loadSessionWasmBinary } from "../protocol/wasm";

export function HostedIntroduction({
  onReady,
  customPending,
  children,
}: {
  children: ReactNode;
  customPending: boolean;
  onReady: (host: string, guest: string) => void;
}) {
  const hydrated = useHydrated();
  const [busy, setBusy] = useState(false),
    [feedback, setFeedback] = useState(""),
    [max, setMax] = useState(String(pilot.price));
  const [invoice, setInvoice] = useState<PaidRequest>();
  const [recovery, setRecovery] = useState("");
  const controller = useRef<AbortController | null>(null);
  const sponsored = useRef("");
  const pendingPayment = useRef("");
  const verified = useRef(false);
  useEffect(() => {
    const read = () => {
      const h = location.hash;
      if (!h.startsWith("#booking=")) return;
      history.replaceState(history.state, "", location.pathname);
      const key = h.slice(9);
      if (passPattern.test(key)) {
        setRecovery(key);
        setFeedback("Open your saved checkout to check its payment.");
      }
    };
    read();
    window.addEventListener("hashchange", read);
    return () => {
      window.removeEventListener("hashchange", read);
      controller.current?.abort();
    };
  }, []);
  const ready = async (price: number) => {
    if (controller.current) return;
    const c = new AbortController();
    controller.current = c;
    setBusy(true);
    setFeedback("");
    try {
      const cap = price === 0 ? 0 : Number(max);
      if (!Number.isSafeInteger(cap) || cap < price)
        throw Error(
          "This option costs 1 test P2PARTY. Set your limit to at least 1 or create a free link.",
        );
      if (!verified.current) {
        const [sdk, wasm] = await Promise.all([
          import("../../vendor/blind-rendezvous/trial.mjs"),
          loadSessionWasmBinary(),
        ]);
        if (!roomCryptoEnabled(sdk.trialRoomPolicy))
          throw Error("A required blind-chat algorithm has been retired.");
        const cadence = await sdk.inspectBrowserStores(
          wasm,
          hostedStores,
          c.signal,
        );
        if (cadence !== pilot.windowMs)
          throw Error(
            "The operator's stores have different settings from this release.",
          );
        verified.current = true;
      }
      let key: string;
      if (price === 0) {
        sponsored.current ||= checkoutKey();
        key = sponsored.current;
      } else {
        key = recovery || (pendingPayment.current ||= checkoutKey());
      }
      const result = await reserveHosted(key, price, cap, c.signal);
      c.signal.throwIfAborted();
      if (result.host && result.guest) onReady(result.host, result.guest);
      else if (result.paymentRequest) {
        setRecovery(key);
        setInvoice(result.paymentRequest);
      }
    } catch (e) {
      if (!c.signal.aborted)
        setFeedback(
          e instanceof Error && e.name !== "TypeError"
            ? e.message
            : "The hosted stores could not be reached. Try again shortly.",
        );
    } finally {
      if (controller.current === c) {
        controller.current = null;
        if (!c.signal.aborted) setBusy(false);
      }
    }
  };
  useEffect(() => {
    if (!invoice || !recovery) return;
    const c = new AbortController();
    let pending = false;
    const interval = window.setInterval(async () => {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const r = await reserveHosted(
          recovery,
          pilot.price,
          pilot.price,
          c.signal,
        );
        if (!c.signal.aborted && r.host && r.guest) onReady(r.host, r.guest);
      } catch (e) {
        if (!c.signal.aborted && e instanceof Error) setFeedback(e.message);
      } finally {
        pending = false;
      }
    }, 4000);
    return () => {
      clearInterval(interval);
      c.abort();
    };
  }, [invoice, recovery, onReady]);
  return (
    <div>
      {!invoice && !recovery && (
        <>
          <p className='blind-setup-intro'>
            When your guest is ready, create a link and send it privately. Keep
            this tab open. Use a Chromium browser such as desktop Chrome or
            Edge.
          </p>
          <button
            className='ex-button'
            disabled={!hydrated || busy || customPending}
            onClick={() => void ready(0)}
          >
            {busy ? "Checking stores…" : "Create free invite link"}
          </button>
          <p className='blind-privacy-note'>
            Free for both of you. Neither person needs a wallet.
          </p>
          <p className='blind-session-limit'>
            Both choose <strong>Connect to peer</strong> within three minutes.
            The chat closes one minute after the first person starts, including
            time spent waiting.
          </p>
          <details className='blind-paid' name='blind-setup-option'>
            <summary>Try paying with test P2PARTY</summary>
            <p>
              To try the wallet checkout, pay p2party, the server operator,
              <strong> 1 test P2PARTY total</strong>. That covers both people
              for the same one-minute chat. Only you approve a payment.
            </p>
            <label>
              Your spending limit (test P2PARTY)
              <input
                type='number'
                min='0'
                step='1'
                value={max}
                onChange={(e) => setMax(e.target.value)}
              />
            </label>
            <button
              className='ex-button'
              disabled={!hydrated || busy || customPending}
              onClick={() => void ready(pilot.price)}
            >
              Continue to checkout
            </button>
          </details>
          <div inert={busy}>{children}</div>
        </>
      )}
      {recovery && (
        <div className='blind-paid'>
          <h3>Your payment request</h3>
          {invoice && (
            <>
              <p>
                Save your checkout link, then open your wallet to review
                <strong> 1 test P2PARTY</strong>. Return here after approving it
                to get the invite link. If the hosted servers are full, your
                saved checkout lets you claim the unused chat later.
              </p>
              <a
                className='ex-button'
                target='_blank'
                rel='noreferrer'
                href={
                  "/wallet/#invoice=" +
                  encodeURIComponent(JSON.stringify(invoice))
                }
              >
                Review payment in wallet
              </a>
            </>
          )}
          <p>
            <a
              href={"#booking=" + recovery}
              onClick={(e) => {
                e.preventDefault();
                void navigator.clipboard
                  .writeText(
                    location.origin +
                      location.pathname +
                      "#booking=" +
                      recovery,
                  )
                  .then(
                    () => setFeedback("Private checkout link copied."),
                    () =>
                      setFeedback(
                        "Copy the checkout link using your browser’s link menu.",
                      ),
                  );
              }}
            >
              Copy private checkout link
            </a>
          </p>
          <button
            className='ex-text-button'
            disabled={busy}
            onClick={() => void ready(pilot.price)}
          >
            Check payment
          </button>
          <button
            className='ex-text-button'
            disabled={busy}
            onClick={() => {
              setRecovery("");
              pendingPayment.current = "";
              setInvoice(undefined);
              setFeedback("");
            }}
          >
            Back to invitations
          </button>
        </div>
      )}
      <p role='status'>{feedback}</p>
    </div>
  );
}
