import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { prepareNewWallet, restoreWallet } from "../browser/core.mjs";
import { createReplay } from "../browser/public-ledger.mjs";
import { parsePaymentRequest, composeTransfer } from "../browser/receive.mjs";
import { publicReceipt } from "../../public/wallet/snapshot/receipt.mjs";

test("a restored backup claims a unit, sends it, and an offline recipient recovers its balance by replay", async () => {
  const base = JSON.parse(
    await readFile(
      new URL("../../public/wallet/snapshot/checkpoint.json", import.meta.url),
      "utf8",
    ),
  );
  const legacy = await prepareNewWallet(1),
    destination = await prepareNewWallet(2);
  const first = legacy.archive,
    code = legacy.getRecoveryCode(),
    second = destination.archive,
    secondCode = destination.getRecoveryCode();
  const payer = await restoreWallet(first, code),
    receiver = await restoreWallet(second, secondCode);
  try {
    const account = payer.accounts[0],
      old = base.snapshot.units[0];
    Object.assign(old, {
      suite: account.suite,
      commitment: account.commitment,
    });
    const input = { ...old, createdHeight: "0x0", spentHeight: null };
    const claim = await payer.claimUnit(input, 4n);
    const asReceipt = (r, height) => ({
      height,
      id: r.moveId,
      inputId: r.inputId,
      outputId: r.outputId,
      wire: r.wire,
    });
    const c = await publicReceipt(asReceipt(claim, "0x4"), 4n);
    assert.equal(c.kind, "claim");
    assert.equal(
      c.destination,
      payer.upgradedOwner(account.commitment).commitment,
    );
    const upgraded = {
      id: claim.outputId,
      weight: "0x1",
      suite: 1,
      commitment: c.destination,
    };
    const snapshot = {
      ...base.snapshot,
      height: "0x4",
      units: [upgraded, ...base.snapshot.units.slice(1)],
    };
    const replacement = await restoreWallet(first, code);
    assert.equal((await replacement.balance(snapshot)).amount, "1");
    const request = receiver.paymentRequest(receiver.accounts[0].commitment, 2);
    assert.equal(parsePaymentRequest(request).version, 2);
    const proposal = composeTransfer(
      { ...upgraded, createdHeight: "0x4", spentHeight: null },
      request,
      "0x9",
    );
    const payment = await replacement.signPayment(proposal, "0x4");
    replacement.lock();
    const p = await publicReceipt(asReceipt(payment, "0x5"), 5n);
    assert.equal(p.kind, "payment");
    assert.equal(p.suiteOut, 2);
    const final = {
      ...snapshot,
      height: "0x5",
      units: [
        {
          id: payment.outputId,
          weight: "0x1",
          suite: 2,
          commitment: p.destination,
        },
        ...snapshot.units.slice(1),
      ],
    };
    const stream = createReplay(base, "0x5", payment.moveId);
    await stream.append("0x3", [claim.wire, payment.wire]);
    const evidence = stream.finish(final);
    const fresh = await restoreWallet(second, secondCode);
    assert.equal((await fresh.balance(evidence.snapshot)).amount, "1");
    assert.equal((await payer.balance(evidence.snapshot)).amount, "0");
    fresh.lock();
    const tampered = createReplay(base, "0x4", claim.moveId);
    const altered =
      claim.wire.slice(0, -2) + (claim.wire.endsWith("00") ? "01" : "00");
    await assert.rejects(tampered.append("0x3", [altered]));
  } finally {
    payer.lock();
    receiver.lock();
    legacy.cancel();
    destination.cancel();
  }
});
