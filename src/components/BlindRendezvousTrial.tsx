import { useHydrated } from "../hooks/useHydrated";
import { useEffect, useRef, useState } from "react";
import type {
  DiscoveryResult,
  DiscoveryStep,
} from "../../vendor/blind-rendezvous/localTrial.mjs";
import { roomCryptoEnabled } from "../lib/inviteProblems";
import { loadSessionWasmBinary } from "../protocol/wasm";

const labels: Record<DiscoveryStep, string> = {
  discovery: "Searching the encrypted batches…",
  identity: "Peer identity verified. Comparing the connection details…",
  handoff: "Both peers verified the same connection.",
};

export default function BlindRendezvousTrial() {
  const hydrated = useHydrated();
  const active = useRef<AbortController | null>(null);
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState("");
  const [result, setResult] = useState<
    (DiscoveryResult & { totalMs?: number }) | null
  >(null);
  const stop = () => {
    active.current?.abort();
    active.current = null;
  };
  useEffect(() => {
    const leave = () => {
      if (active.current) {
        stop();
        setRunning(false);
        setStatus("Experiment stopped.");
      }
    };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      stop();
    };
  }, []);
  const start = async () => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setResult(null);
    setRunning(true);
    setStatus("Loading the cryptography on this device…");
    let deadline: AbortSignal | undefined;
    try {
      const [{ runBrowserTrial, trialRoomPolicy }, wasm] = await Promise.all([
        import("../../vendor/blind-rendezvous/localTrial.mjs"),
        loadSessionWasmBinary(),
      ]);
      controller.signal.throwIfAborted();
      if (!roomCryptoEnabled(trialRoomPolicy, undefined, "Ed25519")) {
        setStatus(
          "Discovery is paused because this release retired a required algorithm.",
        );
        return;
      }
      const started = performance.now();
      const progress = (step: DiscoveryStep) => {
        if (active.current === controller) setStatus(labels[step]);
      };
      const attempt = (windowMs: bigint, timeoutMs: number) => {
        deadline = AbortSignal.timeout(timeoutMs);
        return runBrowserTrial(
          wasm,
          AbortSignal.any([controller.signal, deadline]),
          progress,
          {
            deliveryProfile: "experimental-compact-v1",
            deliveryWindowMs: windowMs,
          },
        );
      };
      let outcome: DiscoveryResult & { totalMs?: number };
      try {
        outcome = await attempt(115n, 3000);
      } catch (error) {
        if (controller.signal.aborted || !deadline?.aborted) throw error;
        setStatus("The peers are still searching…");
        const retry = await attempt(250n, 6000);
        outcome = { ...retry, totalMs: performance.now() - started };
      }
      if (active.current === controller) setResult(outcome);
    } catch {
      if (active.current === controller)
        setStatus(
          "The peers could not finish discovery. Keep this tab open and try again.",
        );
    } finally {
      if (active.current === controller) {
        active.current = null;
        setRunning(false);
      }
    }
  };
  return (
    <section
      id='blind-rendezvous'
      aria-labelledby='discovery-title'
      className='site-paper rendezvous-trial'
    >
      <h2 id='discovery-title' className='site-section-title'>
        Run blind discovery
      </h2>
      <p>
        This tab simulates two people and the two stores that introduce them.
        Each peer searches the encrypted batches for its invitation.
      </p>
      <button
        type='button'
        className='ex-button'
        disabled={!hydrated}
        onClick={
          running
            ? () => {
                stop();
                setRunning(false);
                setStatus("Experiment stopped.");
              }
            : start
        }
      >
        {running
          ? "Stop experiment"
          : result
            ? "Run discovery again"
            : "Run blind discovery"}
      </button>
      <div role='status' aria-live='polite'>
        {status && <p>{status}</p>}
      </div>
      {result && (
        <details>
          <summary>View this run’s measurements</summary>
          <p>
            Verified in{" "}
            {((result.totalMs ?? result.milliseconds) / 1000).toFixed(2)}{" "}
            seconds across {result.stores} local stores.{" "}
            {result.totalMs ? "The successful attempt" : "The trial"} made{" "}
            {result.requests.toLocaleString()} requests and exchanged{" "}
            {((result.sentBytes + result.receivedBytes) / 1_000_000).toFixed(1)}{" "}
            MB inside this tab.
          </p>
        </details>
      )}
      <details>
        <summary>What does this test?</summary>
        <p>
          Two fresh browser identities share a private invitation. Each finds
          the other’s signed introduction in encrypted batches, then checks the
          other peer’s connection fingerprint. Both stores run inside this tab
          and disappear when the trial ends.
        </p>
        <a href='/blog/what-twelve-seconds-of-blind-discovery-costs/'>
          Read the timing study and two-browser results
        </a>
      </details>
    </section>
  );
}
