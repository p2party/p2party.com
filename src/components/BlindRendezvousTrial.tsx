import { useHydrated } from "../hooks/useHydrated";
import { useEffect, useRef, useState } from "react";
import type {
  DiscoveryResult,
  DiscoveryStep,
} from "../../vendor/blind-rendezvous/trial.mjs";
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
  const [result, setResult] = useState<DiscoveryResult | null>(null);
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
    try {
      const [{ runBrowserTrial, trialRoomPolicy }, wasm] = await Promise.all([
        import("../../vendor/blind-rendezvous/trial.mjs"),
        loadSessionWasmBinary(),
      ]);
      controller.signal.throwIfAborted();
      if (!roomCryptoEnabled(trialRoomPolicy)) {
        setStatus(
          "Discovery is paused because this release retired a required algorithm.",
        );
        return;
      }
      const outcome = await runBrowserTrial(wasm, controller.signal, (step) => {
        if (active.current === controller) setStatus(labels[step]);
      });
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
        Try blind rendezvous
      </h2>
      <p>
        Can two peers find each other without giving a signaling server their
        room name? Run two peers and two temporary stores in this tab. In local
        trials they found each other in about 12 seconds.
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
        {result && (
          <p>
            Verified in {(result.milliseconds / 1000).toFixed(1)} seconds across{" "}
            {result.stores} local stores. The peers made{" "}
            {result.requests.toLocaleString()} local store requests and
            exchanged{" "}
            {((result.sentBytes + result.receivedBytes) / 1_000_000).toFixed(1)}{" "}
            MB inside this tab.
          </p>
        )}
      </div>
      <details>
        <summary>What does this test?</summary>
        <p>
          Each peer starts with its own identity and the same random invitation.
          Each checks signed introductions from the encrypted batches. The trial
          ends when both have verified the same channel and matched the other
          peer’s connection fingerprint. The stores disappear when the trial
          ends. Shortening the interval between batches speeds up discovery and
          increases the traffic per second while peers are looking. Meeting
          someone on another device in a named room still uses signaling v5.
        </p>
        <a href='/protocol/#blind-rendezvous'>
          Read the design and timing studies
        </a>
      </details>
    </section>
  );
}
