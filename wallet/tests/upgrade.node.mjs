import sitePolicy from "../../src/content/crypto-policy.json" with { type: "json" };
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { prepareNewWallet, restoreWallet } from "@p2party/wallet/core";
import { createReplay } from "@p2party/wallet/public-ledger";
import { parsePaymentRequest, composeTransfer } from "@p2party/wallet/receive";
import { publicReceipt } from "../../public/wallet/snapshot/receipt.mjs";

test("a restored backup claims a unit, sends it, and an offline recipient recovers its balance by replay", async () => {
  const base = JSON.parse(
    await readFile(
      new URL("../../public/wallet/snapshot/checkpoint.json", import.meta.url),
      "utf8",
    ),
  );
  const legacy = await prepareNewWallet(1, sitePolicy.wallet),
    destination = await prepareNewWallet(2, sitePolicy.wallet);
  const first = legacy.archive,
    code = legacy.getRecoveryCode(),
    second = destination.archive,
    secondCode = destination.getRecoveryCode();
  const payer = await restoreWallet(first, code, sitePolicy.wallet),
    receiver = await restoreWallet(second, secondCode, sitePolicy.wallet);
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
    const replacement = await restoreWallet(first, code, sitePolicy.wallet);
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
    const fresh = await restoreWallet(second, secondCode, sitePolicy.wallet);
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

test("an offline wallet keeps an older unit and an unused receive request across activation", async () => {
  const checkpoint = JSON.parse(
    await readFile(
      new URL("../../public/wallet/snapshot/checkpoint.json", import.meta.url),
      "utf8",
    ),
  );
  const payerKit = await prepareNewWallet(1, sitePolicy.wallet);
  const receiverKit = await prepareNewWallet(2, sitePolicy.wallet);
  const open = (kit) =>
    restoreWallet(kit.archive, kit.getRecoveryCode(), sitePolicy.wallet);
  const payer = await open(payerKit);
  let receiver = await open(receiverKit);
  try {
    const request = receiver.paymentRequest(receiver.accounts[0].commitment, 1);
    receiver.lock();
    const old = checkpoint.snapshot.units[0];
    Object.assign(old, {
      suite: payer.accounts[0].suite,
      commitment: payer.accounts[0].commitment,
    });
    const input = { ...old, createdHeight: "0x0", spentHeight: null };
    const expected = (height, units) => ({
      ...checkpoint.snapshot,
      height,
      units: [units, ...checkpoint.snapshot.units.slice(1)],
    });
    const paid = await payer.signPayment(
      composeTransfer(input, request, "0x9"),
    );
    assert.ok(paid.wire.startsWith("0x504c0201"));
    const output = {
      ...parsePaymentRequest(request).recipient,
      id: paid.outputId,
      weight: "0x1",
    };
    const replay = createReplay(checkpoint, "0x4", paid.moveId);
    await replay.append("0x3", [paid.wire]);
    const at4 = replay.finish(expected("0x4", output));
    receiver = await open(receiverKit);
    assert.equal((await receiver.balance(at4.snapshot)).amount, "1");
    assert.equal((await payer.balance(at4.snapshot)).amount, "0");
    const next = await prepareNewWallet(1, sitePolicy.wallet);
    const recipient = await open(next);
    try {
      const onwardRequest = recipient.paymentRequest(
        recipient.accounts[0].commitment,
        2,
      );
      const onward = await receiver.signPayment(
        composeTransfer(
          { ...output, createdHeight: "0x4", spentHeight: null },
          onwardRequest,
          "0x9",
        ),
        "0x4",
      );
      const history = createReplay(checkpoint, "0x5", onward.moveId);
      await history.append("0x3", [paid.wire, onward.wire]);
      const at5 = history.finish(
        expected("0x5", {
          ...parsePaymentRequest(onwardRequest).recipient,
          id: onward.outputId,
          weight: "0x1",
        }),
      );
      assert.equal((await recipient.balance(at5.snapshot)).amount, "1");
      assert.equal((await receiver.balance(at5.snapshot)).amount, "0");
    } finally {
      recipient.lock();
      next.cancel();
    }
  } finally {
    payer.lock();
    receiver.lock();
    payerKit.cancel();
    receiverKit.cancel();
  }
});
