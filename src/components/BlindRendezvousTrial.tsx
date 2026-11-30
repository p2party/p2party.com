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
  const [fast, setFast] = useState(true);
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
            deliveryProfile: fast
              ? "experimental-compact-v1"
              : "experimental-early-read-v1",
            deliveryWindowMs: windowMs,
          },
        );
      };
      let outcome: DiscoveryResult & { totalMs?: number };
      if (fast) {
        try {
          outcome = await attempt(115n, 3000);
        } catch (error) {
          if (controller.signal.aborted || !deadline?.aborted) throw error;
          setStatus("Trying a longer interval on this device…");
          const retry = await attempt(250n, 6000);
          outcome = { ...retry, totalMs: performance.now() - started };
        }
      } else {
        outcome = await runBrowserTrial(wasm, controller.signal, progress);
      }
      if (active.current === controller) setResult(outcome);
    } catch {
      if (active.current === controller)
        setStatus(
          deadline?.aborted
            ? "The fast trial timed out on this device. Choose the two-second reference schedule to try again."
            : "The peers could not finish discovery. Keep this tab open and try again.",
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
        room name? Try it with two peers and two temporary stores in this tab.
      </p>
      <label className='discovery-speed'>
        <input
          type='checkbox'
          checked={!fast}
          disabled={running || !hydrated}
          onChange={(event) => {
            setFast(!event.currentTarget.checked);
            setResult(null);
            setStatus("");
          }}
        />
        Compare with the two-second reference schedule
      </label>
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
            Verified in{" "}
            {((result.totalMs ?? result.milliseconds) / 1000).toFixed(2)}{" "}
            seconds across {result.stores} local stores.{" "}
            {result.totalMs
              ? "The first attempt timed out. At a 250 ms interval, the successful attempt made "
              : "The peers made "}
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
          ends. The standard trial reads every two seconds. The fast trial reads
          compact batches every 115 ms and took 0.63–0.71 seconds on a test
          laptop. If that schedule misses its deadline, it retries once at 250
          ms. A successful fast trial handles roughly 4 MB inside the tab.
          Meeting someone on another device in a named room still uses signaling
          v5.
        </p>
        <a href='/blog/what-twelve-seconds-of-blind-discovery-costs/'>
          Read the timing study and two-browser results
        </a>
      </details>
    </section>
  );
}
