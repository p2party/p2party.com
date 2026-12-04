import { walletHistoryAnchor } from "./registry.mjs";
import {
  hexBytes,
  publicReceipt as checkReceipt,
  testnet1Protocol,
} from "./receipt.mjs";
// Every wallet reads the same public ledger range. RPC requests contain only
// the network, anchor and consecutive heights.
export const endpoint = "https://signaling.p2party.com/rpc";
const { chainId: chain, genesisHash: genesis } = testnet1Protocol;
const baseHash =
  "3aeb1475828e14b942527ecd70f04f0dec2a6e088acadc1c30610ece82a37fe5a3d9ebfe7be4d77e6f4f8811601b0fcfd7bbac337812ace1b41a095d6835f5a1";
const hex = (bytes) => hexBytes(bytes).slice(2);
const quantity = (n) => "0x" + n.toString(16);
async function readBytes(response, max) {
  if (!response.ok || !response.body)
    throw Error("The public ledger data is unavailable.");
  const chunks = [],
    reader = response.body.getReader();
  let length = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      length += next.value.length;
      if (length > max) {
        await reader.cancel();
        throw Error("Public ledger reply exceeds the read limit.");
      }
      chunks.push(next.value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return bytes;
}
async function rpc(calls, signal, fetcher) {
  const requested = calls.map(([method, params], id) => ({
    jsonrpc: "2.0",
    id,
    method,
    params,
  }));
  const response = await fetcher(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(requested),
    signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
  });
  const result = JSON.parse(
    new TextDecoder().decode(await readBytes(response, 256 * 1024)),
  );
  if (!Array.isArray(result) || result.length !== calls.length)
    throw Error("Incomplete public RPC response.");
  const map = new Map();
  for (const item of result) {
    if (
      !item ||
      item.jsonrpc !== "2.0" ||
      !Number.isInteger(item.id) ||
      item.id < 0 ||
      item.id >= calls.length ||
      map.has(item.id) ||
      !Object.hasOwn(item, "result")
    )
      throw Error("The public RPC did not return a requested receipt.");
    map.set(item.id, item.result);
  }
  return requested.map((_, id) => map.get(id));
}
async function pinnedCheckpoint(fetcher, signal) {
  const response = await fetcher(
    new URL("./checkpoint.json", import.meta.url),
    {
      signal,
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
    },
  );
  const data = await readBytes(response, 180000);
  if (
    hex(new Uint8Array(await crypto.subtle.digest("SHA-512", data))) !==
    baseHash
  )
    throw Error("Starting checkpoint checksum mismatch.");
  return JSON.parse(new TextDecoder().decode(data));
}
async function trustedStart(fetcher, signal) {
  const [{ snapshot, spent }, [head, network, anchor]] = await Promise.all([
    pinnedCheckpoint(fetcher, signal),
    rpc(
      [
        ["demos_getHead", []],
        ["eth_chainId", []],
        ["demos_getTransferByHeight", [walletHistoryAnchor.height]],
      ],
      signal,
      fetcher,
    ),
  ]);
  if (snapshot.height !== walletHistoryAnchor.height)
    throw Error("Unexpected checkpoint height.");
  const from = BigInt(snapshot.height);
  await checkReceipt(anchor, from);
  if (
    anchor.id !== walletHistoryAnchor.id ||
    network !== "0x50325054" ||
    head?.chainId !== chain ||
    typeof head.height !== "string" ||
    !/^0x(?:0|[1-9a-f][0-9a-f]{0,15})$/.test(head.height)
  )
    throw Error("Unexpected testnet history.");
  if (BigInt(head.height) < from)
    throw Error("The validator is behind the trusted checkpoint.");
  return { snapshot, spent, headHeight: head.height, anchorId: anchor.id };
}

function checkSignal(signal) {
  signal.throwIfAborted();
}

async function completeSnapshot(start, { fetcher, signal, deliverPage }) {
  const { snapshot, spent, headHeight } = start;
  const target = BigInt(headHeight);
  const utxos = new Map(snapshot.units.map((unit) => [unit.id, unit]));
  const all = [...spent, ...snapshot.units];
  const ids = new Set(all.map((unit) => unit.id)),
    owners = new Set(all.map((unit) => unit.commitment));
  let current = BigInt(snapshot.height);
  while (current < target) {
    const afterHeight = quantity(current);
    const receipts = [];
    // Four maximum-size replies fit one bounded RPC body. Never hold more
    // than 32 wires while waiting for the signer to verify this page.
    while (receipts.length < 32 && current < target) {
      checkSignal(signal);
      // Fetch two bounded four-record responses in parallel. Hash each wire
      // independently and apply its ownership change in canonical height order.
      const heights = [];
      while (heights.length < 8 && current < target) heights.push(++current);
      const groups = [heights.slice(0, 4), heights.slice(4)].filter(
        (group) => group.length,
      );
      const batches = await Promise.all(
        groups.map((group) =>
          rpc(
            group.map((h) => ["demos_getTransferByHeight", [quantity(h)]]),
            signal,
            fetcher,
          ),
        ),
      );
      const batch = batches.flat();
      const checked = await Promise.all(
        batch.map((receipt, i) => checkReceipt(receipt, heights[i])),
      );
      for (const [i, receipt] of batch.entries()) {
        const receiptData = checked[i],
          source = utxos.get(receipt.inputId);
        const dest = receiptData.destination;
        if (
          !source ||
          source.suite !== receiptData.suite ||
          BigInt(source.weight) !== receiptData.weight ||
          ids.has(receipt.outputId) ||
          owners.has(dest)
        )
          throw Error("Inconsistent public output set.");
        ids.add(receipt.outputId);
        owners.add(dest);
        utxos.delete(receipt.inputId);
        utxos.set(receipt.outputId, {
          id: receipt.outputId,
          weight: source.weight,
          suite: receiptData.suiteOut,
          commitment: dest,
        });
        receipts.push(receipt.wire);
        if (
          start.headMoveId &&
          heights[i] === target &&
          receipt.id !== start.headMoveId
        )
          throw Error("The pinned public head changed during replay.");
      }
    }
    checkSignal(signal);
    await deliverPage(afterHeight, receipts, quantity(current));
  }
  checkSignal(signal);
  return {
    ...snapshot,
    height: headHeight,
    units: [...utxos.values()].sort((a, b) => (a.id < b.id ? -1 : 1)),
  };
}

export async function readPublicSnapshot({
  fetcher = fetch,
  signal = AbortSignal.timeout(30000),
} = {}) {
  const start = await trustedStart(fetcher, signal);
  if (BigInt(start.headHeight) - BigInt(start.snapshot.height) > 256n)
    throw Error("This release needs a newer verified starting checkpoint.");
  const receipts = [];
  let wireBytes = 0;
  const snapshot = await completeSnapshot(start, {
    fetcher,
    signal,
    deliverPage: (_after, page) => {
      for (const wire of page) {
        wireBytes += wire.length;
        if (wireBytes > 8 * 1024 * 1024)
          throw Error("Public history exceeds this release's refresh limit.");
        receipts.push(wire);
      }
    },
  });
  return {
    type: "p2party.wallet.snapshot.v1",
    chainId: chain,
    genesisHash: genesis,
    fromHeight: start.snapshot.height,
    headHeight: start.headHeight,
    receipts,
    snapshot,
  };
}

// The start snapshot comes from the release-pinned file and the RPC checkpoint
// check above. The signer independently verifies every native signature.
export async function streamPinnedHistory(
  start,
  { fetcher, signal, nonce, sendAndWait },
) {
  const { snapshot, headHeight, anchorId } = start;
  const target = BigInt(headHeight);
  let headMoveId = anchorId;
  if (headHeight !== snapshot.height) {
    const [tip] = await rpc(
      [["demos_getTransferByHeight", [headHeight]]],
      signal,
      fetcher,
    );
    await checkReceipt(tip, target);
    headMoveId = tip.id;
  }
  const fromHeight = snapshot.height;
  checkSignal(signal);
  await sendAndWait(
    {
      type: "p2party.wallet.catchup.start.v1",
      nonce,
      chainId: chain,
      genesisHash: genesis,
      fromHeight,
      headHeight,
      headMoveId,
    },
    fromHeight,
  );
  const result = await completeSnapshot(
    { ...start, headMoveId },
    {
      fetcher,
      signal,
      deliverPage: async (afterHeight, receipts, height) => {
        await sendAndWait(
          {
            type: "p2party.wallet.catchup.page.v1",
            nonce,
            afterHeight,
            receipts,
          },
          height,
        );
      },
    },
  );
  // Fresh additions after the original head are for a later sync. Re-check
  // both ends of the selected range before releasing its completed snapshot.
  const calls = [
    ["demos_getHead", []],
    ["eth_chainId", []],
    ["demos_getTransferByHeight", [fromHeight]],
  ];
  if (headHeight !== fromHeight)
    calls.push(["demos_getTransferByHeight", [headHeight]]);
  const [head, network, anchor, last] = await rpc(calls, signal, fetcher);
  await checkReceipt(anchor, BigInt(fromHeight));
  if (headHeight !== fromHeight) await checkReceipt(last, target);
  if (
    network !== "0x50325054" ||
    head?.chainId !== chain ||
    typeof head.height !== "string" ||
    !/^0x(?:0|[1-9a-f][0-9a-f]{0,15})$/.test(head.height) ||
    BigInt(head.height) < target ||
    anchor.id !== anchorId ||
    (last ?? anchor).id !== headMoveId
  )
    throw Error("The pinned public history changed during replay.");
  checkSignal(signal);
  return { type: "p2party.wallet.catchup.done.v1", nonce, snapshot: result };
}

export async function readPublicCatchup({
  fetcher = fetch,
  signal,
  nonce,
  sendAndWait,
}) {
  const start = await trustedStart(fetcher, signal);
  return streamPinnedHistory(start, { fetcher, signal, nonce, sendAndWait });
}

// The wallet creates a fresh dedicated worker for each refresh. Only this
// wallet can talk to it; the nonce and verified height bind each ACK to a page.
export function servePublicHistory(channel, readHistory = readPublicCatchup) {
  async function start({ data }) {
    if (data?.type !== "sync" || Object.keys(data).length !== 1) return;
    channel.removeEventListener("message", start);
    const nonce = hex(crypto.getRandomValues(new Uint8Array(32)));
    const controller = new AbortController();
    try {
      const result = await readHistory({
        nonce,
        signal: controller.signal,
        sendAndWait: (message, height) =>
          new Promise((resolve, reject) => {
            function stopWaiting() {
              channel.removeEventListener("message", acknowledge);
              clearTimeout(timer);
            }
            function acknowledge(event) {
              const ack = event.data;
              if (
                ack?.type !== "p2party.wallet.catchup.ack.v1" ||
                Object.keys(ack).length !== 3 ||
                ack.nonce !== nonce ||
                ack.height !== height
              )
                return;
              stopWaiting();
              resolve();
            }
            const timer = setTimeout(() => {
              stopWaiting();
              reject(Error("The wallet did not confirm the public history."));
            }, 45000);
            channel.addEventListener("message", acknowledge);
            try {
              channel.postMessage(message);
            } catch (error) {
              stopWaiting();
              reject(error);
            }
          }),
      });
      channel.postMessage(result);
    } catch {
      channel.postMessage({ type: "error" });
    } finally {
      controller.abort();
      channel.close();
    }
  }
  channel.addEventListener("message", start);
}
