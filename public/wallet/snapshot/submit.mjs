import { endpoint } from "./broker.mjs";
import { testnet1Protocol } from "./receipt.mjs";

async function request(method, params, fetcher) {
  const response = await fetcher(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(6000),
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (!response.ok) throw Error();
  const reply = await response.json();
  if (reply?.jsonrpc !== "2.0" || reply.id !== 1) throw Error();
  return reply;
}

// The first request is public and identical for every wallet. Only a deliberate
// submit can disclose a signed record, after the validator advertises its rules.
export async function walletRpc(action, fetcher = fetch) {
  if (action?.type === "suite-policy" && Object.keys(action).length === 1) {
    const { result } = await request("demos_getSuitePolicy", [], fetcher);
    if (
      result?.chainId !== testnet1Protocol.chainId ||
      result.genesisHash !== testnet1Protocol.genesisHash
    )
      throw Error("This validator serves a different network.");
    return result;
  }
  const probe = action?.type === "status" && Object.keys(action).length === 1;
  const wire = action?.wire;
  if (
    !probe &&
    (typeof wire !== "string" ||
      wire.length > 66000 ||
      !/^0x50(?:43|4c)02(?:[0-9a-f]{2})+$/.test(wire))
  )
    throw Error();
  const { result } = await request("demos_getProtocol", [], fetcher);
  const ready = Object.entries(testnet1Protocol).every(
    ([name, value]) => result?.[name] === value,
  );
  if (probe || !ready) return { ready };
  const accepted = await request("demos_sendRawTransfer", [wire], fetcher);
  if (!/^0x[0-9a-f]{128}$/.test(accepted.result)) throw Error();
  return { id: accepted.result };
}

if (
  typeof WorkerGlobalScope !== "undefined" &&
  self instanceof WorkerGlobalScope
) {
  self.onmessage = async ({ data }) => {
    try {
      self.postMessage(await walletRpc(data));
    } catch {
      self.postMessage({
        error:
          "The validator did not confirm the request. Check your connection and try again.",
      });
    }
  };
}
