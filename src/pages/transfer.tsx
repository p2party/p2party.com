import { createSeatRelayIssuer, relayLeasePool } from "@p2party/net";
import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import { setWasmSourceUrl } from "@p2party/crypto";
import {
  browserSink,
  cachePieces,
  countFor,
  direct,
  fragment,
  pickup,
  readFragment,
  swarmIntroductions,
  upload,
  type Endpoint,
  type Invitation,
  type Term,
} from "@p2party/transfers";
import {
  idleCover,
  privateTransport,
  type Route,
  type TicketPolicy,
} from "@p2party/transfers/routing";
import { displayFileName, downloadRoomFile } from "../lib/roomAttachment";
import { SELF_HOSTED_WASM_PATH } from "../protocol/wasm";
import { useHydrated } from "../hooks/useHydrated";

interface Pilot {
  turnOperators?: { origin: string; seconds: number }[];
  operators: [Endpoint, Endpoint];
  routes: Route[];
  introductions?: {
    policy: TicketPolicy;
    admission: string;
    lookupUrls?: string[];
  };
}
const inputClass =
  "block w-full rounded border border-gray-400 bg-transparent p-2";
const buttonClass =
  "rounded bg-indigo-700 px-4 py-2 text-white disabled:opacity-50";
export default function Transfer() {
  const { hash } = useLocation();
  const fragment = useHydrated() ? hash : "";
  let inv: Invitation | undefined;
  try {
    if (fragment) inv = readFragment(fragment);
  } catch {
    return (
      <main className='mx-auto max-w-2xl px-5 py-12'>
        <h1>Transfer link</h1>
        <p role='status'>This transfer link is invalid.</p>
      </main>
    );
  }
  return <TransferPanel key={fragment} inv={inv} />;
}

function TransferPanel({ inv }: { inv?: Invitation }) {
  const [seats, setSeats] = useState<Record<string, string>>({});
  const [directAllowed, setDirectAllowed] = useState(false);
  const [pilot, setPilot] = useState<Pilot>(),
    [file, setFile] = useState<File>();
  const [hours, setHours] = useState<Term>(72),
    [admission, setAdmission] = useState(["", ""]);
  const [recipients, setRecipients] = useState("");
  const expectedRecipients = Number(recipients);
  const validRecipients =
    Number.isSafeInteger(expectedRecipients) && expectedRecipients > 0;
  const [cacheMiB, setCache] = useState(64),
    [up, setUp] = useState(32),
    [down, setDown] = useState(64),
    [slots, setSlots] = useState(3);
  const [cover, setCover] = useState(0),
    [coverUsed, setCoverUsed] = useState(0),
    [peers, setPeers] = useState(true);
  const [links, setLinks] = useState<string[]>(),
    [status, setStatus] = useState(""),
    [bytes, setBytes] = useState(0);
  const [sources, setSources] = useState<Record<string, number>>({}),
    [running, setRunning] = useState(false);
  const releaseDisk = useRef<(() => void) | undefined>(undefined);
  const [saved, setSaved] = useState<{
      name: string;
      save: () => Promise<void>;
    }>(),
    ctrl = useRef<AbortController | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    setWasmSourceUrl(new URL(SELF_HOSTED_WASM_PATH, location.origin));
    void fetch("/swarm-config.json", {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: abort.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const config: Pilot = await r.json();
        if (!Array.isArray(config.operators) || config.operators.length !== 2)
          throw Error();
        setPilot(config);
      })
      .catch(() => {
        if (!abort.signal.aborted)
          setStatus("This site has no configured transfer operators.");
      });
    return () => {
      abort.abort();
      ctrl.current?.abort();
      releaseDisk.current?.();
    };
  }, []);
  async function run() {
    if (!pilot || running) return;
    const c = new AbortController();
    ctrl.current = c;
    releaseDisk.current?.();
    releaseDisk.current = undefined;
    setRunning(true);
    setBytes(0);
    setCoverUsed(0);
    setSources({});
    setSaved(undefined);
    let closePeer: (() => void) | undefined,
      removeCache: (() => Promise<void>) | undefined,
      stopCover: (() => void) | undefined;
    try {
      if (!pilot.routes.length && !directAllowed)
        throw Error(
          "A private route is required. Direct contact needs your consent.",
        );
      const send = pilot.routes.length
        ? privateTransport(pilot.routes)
        : direct;
      if (cover > 0 && pilot.routes.length && pilot.introductions)
        stopCover = idleCover(
          send,
          pilot.introductions.policy.origin,
          cover,
          setCoverUsed,
          60000,
          Math.max(...pilot.routes.map((r) => r.hops.length)),
        );
      const eligible = (pilot.turnOperators ?? [])
        .filter((op) => seats[op.origin])
        .map((op) => ({
          issuer: createSeatRelayIssuer({
            storeOrigin: op.origin,
            seat: seats[op.origin],
          }),
          seconds: op.seconds,
        }));
      const turn = eligible.length ? relayLeasePool(eligible) : undefined;
      const intro = pilot.introductions
        ? {
            ...pilot.introductions,
            send,
            signal: c.signal,
            turn,
            relayOnly: !!turn,
          }
        : undefined;
      if (!inv) {
        if (!file) throw Error("Choose a file");
        if (!validRecipients)
          throw Error("Enter the expected number of recipients");
        setLinks(undefined);
        setStatus("Uploading encrypted pieces");
        const hosts = pilot.operators.map((e, i) => ({
          ...e,
          admission: admission[i],
        })) as Parameters<typeof upload>[1];
        const result = await upload(file, hosts, hours, {
          send,
          expectedRecipients,
          slots,
          uploadBytesPerSecond: up * 1048576,
          signal: c.signal,
          progress: setBytes,
        });
        setLinks(
          (result.helperPieces
            ? [result.pickup, result.helper]
            : [result.pickup]
          ).map((x) => location.origin + location.pathname + fragment(x)),
        );
        setStatus("Two signed custody receipts verified");
      } else if (inv.type === "helper") {
        if (!intro) throw Error("A private introduction service is required");
        setStatus("Caching encrypted pieces");
        const cache = await cachePieces(
          inv,
          {
            storageBytes: cacheMiB * 1048576,
            uploadBytesPerSecond: up * 1048576,
            downloadBytesPerSecond: down * 1048576,
            slots,
          },
          { send, signal: c.signal, progress: setBytes },
        );
        removeCache = cache.close;
        if (!cache.inventory.some(Boolean)) {
          setStatus("The swarm has enough cached pieces.");
          return;
        }
        const swarm = swarmIntroductions(inv, cache.count, intro, cache);
        closePeer = swarm.close;
        setStatus("Serving verified pieces");
        const ticker = setInterval(
          () => setSources({ browser: swarm.servedBytes() }),
          500,
        );
        try {
          await swarm.started;
        } finally {
          clearInterval(ticker);
        }
      } else {
        setStatus("Checking custody receipts");
        const disk = await browserSink(inv);
        releaseDisk.current = disk.release;
        setStatus("Downloading verified pieces");
        const result = await pickup(inv, disk.sink, {
          send,
          downloadBytesPerSecond: down * 1048576,
          discoverHelpers: async (index) => {
            if (!peers || !intro || !index.helperPlan?.pieces) return [];
            const swarm = swarmIntroductions(inv, index.count, intro);
            closePeer = swarm.close;
            await swarm.waitForPeer(16000).catch(() => {});
            return [swarm.source];
          },
          signal: c.signal,
          slots,
          progress: (n, s) => {
            setBytes(n);
            setSources({ ...s });
          },
          waiting: () => setStatus("Waiting for complementary pieces"),
        });
        const name = displayFileName(result.name);
        setSaved({
          name,
          save: async () => {
            // The file picker needs the original click. Other browsers can download a disk-backed File.
            const picker = (
              window as Window & {
                showSaveFilePicker?: (options: {
                  suggestedName: string;
                }) => Promise<FileSystemFileHandle>;
              }
            ).showSaveFilePicker;
            if (picker) {
              const dest = await picker.call(window, { suggestedName: name });
              await disk.copyTo(
                countFor(result.size),
                await dest.createWritable(),
              );
            } else {
              await disk.exportFile(countFor(result.size), (file) =>
                downloadRoomFile(file, name),
              );
            }
            await disk.clear();
          },
        });
        setStatus("File verified");
        setSources({ ...result.sourceBytes, resumed: result.resumedBytes });
      }
    } catch (e) {
      releaseDisk.current?.();
      releaseDisk.current = undefined;
      setStatus(
        c.signal.aborted
          ? "Paused"
          : e instanceof Error
            ? e.message
            : "Transfer interrupted",
      );
    } finally {
      stopCover?.();
      closePeer?.();
      try {
        await removeCache?.();
      } finally {
        setRunning(false);
      }
    }
  }
  async function save() {
    if (!saved || running) return;
    setRunning(true);
    setStatus("Saving verified file");
    try {
      await saved.save();
      setSaved(undefined);
      setStatus("File saved");
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Save interrupted");
    } finally {
      setRunning(false);
    }
  }
  return (
    <main className='mx-auto max-w-2xl space-y-5 px-5 py-12'>
      <h1 className='text-3xl font-semibold'>
        {inv?.type === "pickup"
          ? "Pick up a file"
          : inv?.type === "helper"
            ? "Help this transfer"
            : "Send a file"}
      </h1>
      <p>
        {inv?.type === "helper"
          ? "This tab can store and serve encrypted pieces. Browsers you connect to can see your network address."
          : inv?.type === "pickup"
            ? "Anyone with this complete link can read the file."
            : "Two volunteer operators each keep part of your encrypted file. The recipient can pick it up after you leave."}
      </p>
      {!inv && (
        <>
          <label className='block'>
            File
            <input
              type='file'
              className={inputClass}
              disabled={running}
              onChange={(e) => setFile(e.target.files?.[0])}
            />
          </label>
          <label className='block'>
            Size and retention
            <select
              className={inputClass}
              value={hours}
              onChange={(e) => setHours(Number(e.target.value) as Term)}
            >
              <option value='24'>5 GB · 1 day</option>
              <option value='72'>10 GB · 3 days</option>
              <option value='120'>20 GB · 5 days</option>
            </select>
          </label>
          <label className='block'>
            Expected recipients
            <input
              type='number'
              min='1'
              step='1'
              required
              disabled={running}
              className={inputClass}
              value={recipients}
              onChange={(e) => setRecipients(e.target.value)}
            />
          </label>
          <p>
            One recipient uses the two storage operators. Larger audiences can
            also draw on volunteer caches. Anyone with the pickup link can
            download until it expires.
          </p>
          {admission.map((v, i) => (
            <label className='block' key={i}>
              Operator {i + 1} upload capability
              <input
                className={inputClass}
                type='password'
                autoComplete='off'
                value={v}
                onChange={(e) =>
                  setAdmission(
                    admission.map((a, j) => (j === i ? e.target.value : a)),
                  )
                }
              />
            </label>
          ))}
        </>
      )}
      <details>
        <summary>Swarm settings</summary>
        <div className='grid gap-3 py-3'>
          {(
            [
              ["Upload MiB/s", up, setUp],
              ["Download MiB/s", down, setDown],
              ["Concurrent pieces", slots, setSlots],
              ...(inv?.type === "helper"
                ? [["Cache MiB", cacheMiB, setCache]]
                : []),
              ["Idle cover byte budget", cover, setCover],
            ] as [string, number, (n: number) => void][]
          ).map(([label, n, set]) => (
            <label key={label}>
              {label}
              <input
                className={inputClass}
                type='number'
                min={
                  label.includes("budget") || label.includes("Cache") ? 0 : 1
                }
                value={n}
                onChange={(e) => set(Number(e.target.value))}
              />
            </label>
          ))}
          {pilot && !pilot.routes.length && (
            <label>
              <input
                type='checkbox'
                checked={directAllowed}
                onChange={(event) => setDirectAllowed(event.target.checked)}
              />{" "}
              Allow storage operators to see my network address through a direct
              connection
            </label>
          )}
          {inv &&
            pilot?.turnOperators?.map((op) => (
              <label key={op.origin}>
                Optional TURN seat for {new URL(op.origin).host}
                <input
                  className={inputClass}
                  type='password'
                  autoComplete='off'
                  value={seats[op.origin] ?? ""}
                  onChange={(event) =>
                    setSeats({ ...seats, [op.origin]: event.target.value })
                  }
                />
              </label>
            ))}
          {inv?.type === "pickup" && (
            <label>
              <input
                type='checkbox'
                checked={peers}
                onChange={(e) => setPeers(e.target.checked)}
              />{" "}
              Connect to browser helpers and share my network address with them
            </label>
          )}
        </div>
      </details>
      <button
        className={buttonClass}
        disabled={running || !pilot || (!inv && (!file || !validRecipients))}
        onClick={() => void run()}
      >
        {inv?.type === "helper"
          ? "Volunteer while this tab is open"
          : inv?.type === "pickup"
            ? "Download or resume"
            : "Create transfer"}
      </button>
      {running && (
        <button
          className='ml-3 underline'
          onClick={() => ctrl.current?.abort()}
        >
          Pause
        </button>
      )}
      {status && <p role='status'>{status}</p>}
      {bytes > 0 && (
        <p>
          <output aria-label='Verified bytes'>{bytes}</output> bytes
        </p>
      )}
      {Object.entries(sources).map(([s, n]) => (
        <p key={s}>
          {s} <output aria-label={s + " bytes"}>{n}</output> bytes
        </p>
      ))}
      {cover > 0 && (
        <p>
          Idle cover used up to {coverUsed} of {cover} bytes
        </p>
      )}
      {links?.map((link, i) => (
        <label className='block' key={i}>
          {i ? "Blind helper link" : "Pickup link"}
          <input
            className={inputClass}
            readOnly
            value={link}
            onFocus={(e) => e.target.select()}
          />
        </label>
      ))}
      {saved && (
        <button
          className={buttonClass}
          disabled={running}
          onClick={() => void save()}
        >
          Save {saved.name}
        </button>
      )}
    </main>
  );
}
