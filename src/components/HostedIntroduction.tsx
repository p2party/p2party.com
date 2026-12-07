import { useEffect, useRef, useState, type ReactNode } from "react";
import { useHydrated } from "../hooks/useHydrated";
import {
  checkoutKey,
  hostedStores,
  offersPaidIntroductions,
  passPattern,
  reserveHosted,
  type PaidRequest,
} from "@p2party/rooms";
import { hostedPilot as pilot } from "../lib/siteServers";
import { roomCryptoEnabled } from "../lib/inviteProblems";
import profiles from "../../vendor/blind-rendezvous/profiles.json";
import { loadSessionWasmBinary } from "../protocol/wasm";

export function HostedIntroduction({
  advancedOnly = false,
  onReady,
  onStatus: setFeedback,
  customPending,
  conditions,
  children,
}: {
  advancedOnly?: boolean;
  onStatus: (message: string) => void;
  children: ReactNode;
  conditions: ReactNode;
  customPending: boolean;
  onReady: (host: string, guest: string) => void;
}) {
  const hydrated = useHydrated();
  const bookingPrefix = advancedOnly ? "#group-booking=" : "#booking=";
  const [busy, setBusy] = useState(false),
    [max, setMax] = useState(String(pilot.price));
  const [invoice, setInvoice] = useState<PaidRequest>();
  const [recovery, setRecovery] = useState("");
  const controller = useRef<AbortController | null>(null);
  const sponsored = useRef("");
  const pendingPayment = useRef("");
  const verified = useRef(false);
  const termsRequest = useRef<AbortController | null>(null);
  const [paidAvailable, setPaidAvailable] = useState<boolean>();
  const [termsFailed, setTermsFailed] = useState(false);
  const checkTerms = async () => {
    if (termsRequest.current || paidAvailable !== undefined) return;
    const request = new AbortController();
    termsRequest.current = request;
    setTermsFailed(false);
    try {
      const available = await offersPaidIntroductions(request.signal);
      if (!request.signal.aborted) setPaidAvailable(available);
    } catch {
      if (!request.signal.aborted) setTermsFailed(true);
    } finally {
      if (termsRequest.current === request) termsRequest.current = null;
    }
  };
  useEffect(() => () => termsRequest.current?.abort(), []);
  useEffect(() => {
    const read = () => {
      const h = location.hash;
      if (!h.startsWith(bookingPrefix)) return;
      history.replaceState(history.state, "", location.pathname);
      const key = h.slice(bookingPrefix.length);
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
  }, [setFeedback, bookingPrefix]);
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
          "This option costs " +
            pilot.price +
            " test P2PARTY. Set your limit to at least " +
            pilot.price +
            " or create a free link.",
        );
      if (!roomCryptoEnabled(profiles.roomPolicy, undefined, "Ed25519"))
        throw Error("A required blind-chat algorithm has been retired.");
      // Paid checkout verifies the operators before offering a payment. Both participants
      // pin the signed descriptors again when connecting, including free guests.
      if (price > 0 && !verified.current) {
        const [sdk, wasm] = await Promise.all([
          import("../../vendor/blind-rendezvous/trial.mjs"),
          loadSessionWasmBinary(),
        ]);
        const cadence = await sdk.inspectBrowserStores(
          wasm,
          hostedStores(),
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
      const result = await reserveHosted(
        key,
        price,
        cap,
        c.signal,
        undefined,
        () => setFeedback("Waiting for a free introduction."),
      );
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
  }, [invoice, recovery, onReady, setFeedback]);
  return (
    <div>
      {!invoice && !recovery && (
        <>
          {!advancedOnly && (
            <>
              <p className='blind-setup-intro'>
                Send a private link to one person. You can both join for free
                without a wallet.
              </p>
              <button
                className='ex-button'
                disabled={!hydrated || busy || customPending}
                onClick={() => void ready(0)}
              >
                {busy ? "Preparing invitation…" : "Create free invite link"}
              </button>
              {conditions}
            </>
          )}
          <details
            className='blind-paid'
            name='blind-setup-option'
            onToggle={(event) => {
              if (event.currentTarget.open) void checkTerms();
            }}
          >
            <summary>Operator’s introduction terms</summary>
            {paidAvailable === false ? (
              <p>This operator offers free introductions only.</p>
            ) : paidAvailable === undefined ? (
              termsFailed ? (
                <button
                  className='ex-text-button'
                  onClick={() => void checkTerms()}
                >
                  Retry checking terms
                </button>
              ) : (
                <p>Checking the operator’s terms…</p>
              )
            ) : (
              <>
                <p>
                  Pay the servers’ operator{" "}
                  <strong>{pilot.price} test P2PARTY total</strong> from your
                  testnet wallet. The price covers the introduction for both
                  people. Your guest pays nothing. If you approve the payment,
                  the testnet records a public transfer and the operator can
                  match it to this booking.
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
              </>
            )}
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
                <strong> {pilot.price} test P2PARTY</strong>. Return here after
                approving it to get the invite link. If the hosted servers are
                full, your saved checkout lets you claim the unused chat later.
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
              href={bookingPrefix + recovery}
              onClick={(e) => {
                e.preventDefault();
                void navigator.clipboard
                  .writeText(
                    location.origin +
                      location.pathname +
                      bookingPrefix +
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
    </div>
  );
}
