import {
  testnet1Protocol,
  publicSignatureSuites,
} from "../public/wallet/snapshot/registry.mjs";
import { expect, test } from "bun:test";
import { signatureSuites, testnet1Upgrade } from "@p2party/ledger-client";
import { walletRpc } from "../public/wallet/snapshot/submit.mjs";

test("a status check sends no wallet data and a signed record only reaches a compatible validator", async () => {
  const wire = "0x504302abcd",
    id = "0x" + "ab".repeat(64);
  let protocol = null;
  const requests = [];
  const fetcher = async (_url, init) => {
    const rpc = JSON.parse(init.body);
    requests.push([rpc.method, rpc.params]);
    return Response.json({
      jsonrpc: "2.0",
      id: 1,
      result: rpc.method === "demos_getProtocol" ? protocol : id,
    });
  };
  expect(await walletRpc({ type: "status" }, fetcher)).toEqual({
    ready: false,
  });
  for (const field of Object.keys(testnet1Upgrade)) {
    protocol = { ...testnet1Upgrade, [field]: "0x0" };
    expect(await walletRpc({ wire }, fetcher)).toEqual({ ready: false });
  }
  expect(
    requests.every(
      ([method, params]) =>
        method === "demos_getProtocol" && params.length === 0,
    ),
  ).toBe(true);
  protocol = testnet1Upgrade;
  expect(await walletRpc({ type: "status" }, fetcher)).toEqual({ ready: true });
  expect(await walletRpc({ wire }, fetcher)).toEqual({ id });
  expect(requests.slice(-2)).toEqual([
    ["demos_getProtocol", []],
    ["demos_sendRawTransfer", [wire]],
  ]);
});

test("the signing-suite lookup sends the same public request for every wallet", async () => {
  const params = {
    chainId: testnet1Upgrade.chainId,
    genesisHash: testnet1Upgrade.genesisHash,
    forHeight: "0x4",
    receiveSuites: [1, 2],
    spendSuites: [1, 2],
    retirements: [],
  };
  const fetcher = async (_url, init) => {
    const rpc = JSON.parse(init.body);
    expect([rpc.method, rpc.params]).toEqual(["demos_getSuitePolicy", []]);
    return Response.json({ jsonrpc: "2.0", id: rpc.id, result: params });
  };
  expect(await walletRpc({ type: "suite-policy" }, fetcher)).toEqual(params);
  params.genesisHash = "0x00";
  await expect(walletRpc({ type: "suite-policy" }, fetcher)).rejects.toThrow();
});

test("standalone wallet workers use the installed network identity and suite widths", () => {
  expect(testnet1Protocol).toEqual(testnet1Upgrade);
  for (const [id, key, signature] of publicSignatureSuites)
    expect(signatureSuites.find((suite) => suite.id === id)).toMatchObject({
      key,
      signature,
    });
});
