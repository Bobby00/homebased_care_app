import "./support/harness";
import test from "node:test";
import assert from "node:assert/strict";
import { getDb } from "../lib/db";
import { ACCOUNTS, accountBalance, agentWalletAccount, postEntry, trialBalance } from "../lib/ledger";
import { handleStkCallback, payFromWallet } from "../lib/payments";
import { simulatedCallback } from "../lib/mpesa";
import { approveShift, cancelShift } from "../lib/shifts";
import { nowIso } from "../lib/utils";
import {
  addAwaitingPayment,
  addShift,
  journalLineCount,
  journalLineTotal,
  paymentRow,
  resetAll,
  seedBase,
  shiftStatus,
  type Fixture,
} from "./support/harness";

function successBody(checkoutRequestId: string, amountCents: number, receipt = "QK37XYZ123") {
  return simulatedCallback({
    checkoutRequestId,
    resultCode: "0",
    resultDesc: "The service request is processed successfully.",
    receipt,
    amountCents,
    phone: "254722000001",
  });
}

test("M-Pesa STK callbacks", async (t) => {
  let fixture: Fixture;

  async function fresh() {
    await resetAll();
    fixture = await seedBase();
    return fixture;
  }

  await t.test("a successful callback confirms the shift and holds the money exactly once", async () => {
    const f = await fresh();
    const { shiftId, paymentId, amountCents } = await addAwaitingPayment({
      fixture: f,
      checkoutRequestId: "ws_CO_1001",
    });

    const result = await handleStkCallback(successBody("ws_CO_1001", amountCents));
    assert.equal(result.status, "confirmed");
    assert.equal(await shiftStatus(shiftId), "confirmed");

    const payment = await paymentRow(paymentId);
    assert.equal(payment?.status, "success");
    assert.equal(payment?.receipt, "QK37XYZ123");

    assert.equal(await journalLineCount(shiftId), 2);
    assert.equal(await journalLineTotal(shiftId), amountCents * 2);
    assert.equal(await accountBalance(getDb(), ACCOUNTS.heldForShift), amountCents);
    assert.equal(await accountBalance(getDb(), ACCOUNTS.mpesaCash), amountCents);
    assert.equal((await trialBalance(getDb())).balanced, true);
  });

  await t.test("replaying the same callback twice does not post again or re-confirm", async () => {
    const f = await fresh();
    const { shiftId, paymentId, amountCents } = await addAwaitingPayment({
      fixture: f,
      checkoutRequestId: "ws_CO_1002",
    });
    const body = successBody("ws_CO_1002", amountCents);

    const first = await handleStkCallback(body);
    const second = await handleStkCallback(body);
    const third = await handleStkCallback(body);

    assert.equal(first.status, "confirmed");
    assert.equal(second.status, "duplicate");
    assert.equal(third.status, "duplicate");
    assert.equal(await shiftStatus(shiftId), "confirmed");
    assert.equal(await journalLineCount(shiftId), 2);
    assert.equal(await accountBalance(getDb(), ACCOUNTS.heldForShift), amountCents);
    const rows = await getDb().all("SELECT id FROM payments WHERE shift_id = ?", [shiftId]);
    assert.equal(rows.length, 1);
    assert.equal((await paymentRow(paymentId))?.status, "success");
    assert.equal((await trialBalance(getDb())).balanced, true);
  });

  await t.test("a failed prompt marks the payment failed and leaves the shift unpaid", async () => {
    const f = await fresh();
    const { shiftId, paymentId } = await addAwaitingPayment({
      fixture: f,
      checkoutRequestId: "ws_CO_1003",
    });

    const result = await handleStkCallback(
      simulatedCallback({
        checkoutRequestId: "ws_CO_1003",
        resultCode: "1032",
        resultDesc: "Request cancelled by user",
      }),
    );

    assert.equal(result.status, "failed");
    assert.equal(await shiftStatus(shiftId), "awaiting_payment");
    const payment = await paymentRow(paymentId);
    assert.equal(payment?.status, "failed");
    assert.equal(payment?.result_code, "1032");
    assert.equal(await journalLineCount(shiftId), 0);
    assert.equal((await trialBalance(getDb())).balanced, true);
  });

  await t.test("two simultaneous deliveries of the same callback only settle once", async () => {
    const f = await fresh();
    const { shiftId, amountCents } = await addAwaitingPayment({
      fixture: f,
      checkoutRequestId: "ws_CO_RACE",
    });
    const body = successBody("ws_CO_RACE", amountCents);

    const results = await Promise.all([
      handleStkCallback(body),
      handleStkCallback(body),
      handleStkCallback(body),
    ]);

    assert.equal(results.filter((r) => r.status === "confirmed").length, 1);
    assert.equal(results.filter((r) => r.status === "duplicate").length, 2);
    assert.equal(await shiftStatus(shiftId), "confirmed");
    assert.equal(await journalLineCount(shiftId), 2);
    assert.equal(await accountBalance(getDb(), ACCOUNTS.heldForShift), amountCents);
    assert.equal((await trialBalance(getDb())).balanced, true);
  });

  await t.test("simultaneous wallet payments only charge the wallet once", async () => {
    const f = await fresh();
    const { shiftId, amountCents } = await addAwaitingPayment({
      fixture: f,
      checkoutRequestId: "ws_CO_1009",
      amountCents: 276000,
    });
    await postEntry(getDb(), {
      refType: "wallet_topup",
      refId: "top_race",
      memo: "top up",
      lines: [
        { account: ACCOUNTS.mpesaCash, direction: "debit", amountCents: amountCents * 2 },
        { account: agentWalletAccount("agt_race"), direction: "credit", amountCents: amountCents * 2 },
      ],
    });

    const results = await Promise.all([
      payFromWallet({ shiftId, agentId: "agt_race" }),
      payFromWallet({ shiftId, agentId: "agt_race" }),
    ]);

    assert.equal(results.filter((r) => r.ok).length, 1);
    assert.equal(await journalLineCount(shiftId), 2);
    assert.equal(await accountBalance(getDb(), agentWalletAccount("agt_race")), amountCents);
    assert.equal((await trialBalance(getDb())).balanced, true);
  });

  await t.test("a callback for an unknown checkout id changes nothing", async () => {
    await fresh();
    const result = await handleStkCallback(successBody("ws_CO_NOPE", 100_000));
    assert.equal(result.status, "unknown");
    assert.equal((await trialBalance(getDb())).balanced, true);
  });

  await t.test("a malformed callback body is ignored", async () => {
    await fresh();
    assert.equal((await handleStkCallback({})).status, "ignored");
    assert.equal((await handleStkCallback({ Body: { stkCallback: { Foo: 1 } } })).status, "ignored");
    assert.equal((await handleStkCallback(null)).status, "ignored");
  });

  await t.test("money that arrives after the reservation lapsed is flagged for refund, not confirmed", async () => {
    const f = await fresh();
    // Reservation lapsed: the shift reopened, but the customer still paid.
    const shiftId = await addShift({
      fixture: f,
      startAt: new Date(Date.now() + 86_400_000).toISOString(),
      endAt: new Date(Date.now() + 86_400_000 + 4 * 3_600_000).toISOString(),
      status: "open",
      totalCents: 276000,
    });
    const paymentId = "pay_orphan";
    await getDb().run(
      `INSERT INTO payments (id, shift_id, user_id, kind, provider, amount_cents, phone, status,
         checkout_request_id, created_at, updated_at)
       VALUES (?, ?, ?, 'stk', 'simulator', 276000, '254722000001', 'pending', 'ws_CO_1004', ?, ?)`,
      [paymentId, shiftId, f.clientId, nowIso(), nowIso()],
    );

    const result = await handleStkCallback(successBody("ws_CO_1004", 276000));
    assert.equal(result.status, "orphaned");
    assert.equal(await shiftStatus(shiftId), "open");
    assert.equal((await paymentRow(paymentId))?.status, "orphaned");
    assert.equal(await journalLineCount(shiftId), 0);
    assert.equal((await trialBalance(getDb())).balanced, true);
  });

  await t.test("a duplicate success cannot re-open an already confirmed shift", async () => {
    const f = await fresh();
    const { shiftId, amountCents } = await addAwaitingPayment({
      fixture: f,
      checkoutRequestId: "ws_CO_1005",
    });
    await handleStkCallback(successBody("ws_CO_1005", amountCents));
    await handleStkCallback(
      simulatedCallback({
        checkoutRequestId: "ws_CO_1005",
        resultCode: "0",
        resultDesc: "ok",
        receipt: "SECOND",
        amountCents,
      }),
    );
    assert.equal(await shiftStatus(shiftId), "confirmed");
    assert.equal(await journalLineCount(shiftId), 2);
    assert.equal((await paymentRow((await getDb().first<{ id: string }>(
      "SELECT id FROM payments WHERE shift_id = ?",
      [shiftId],
    ))!.id))?.receipt, "QK37XYZ123");
  });

  await t.test("paying an agent wallet twice only charges the wallet once", async () => {
    const f = await fresh();
    const { shiftId, amountCents } = await addAwaitingPayment({
      fixture: f,
      checkoutRequestId: "ws_CO_1006",
      amountCents: 276000,
    });
    await postEntry(getDb(), {
      refType: "wallet_topup",
      refId: "top_1",
      memo: "top up",
      lines: [
        { account: ACCOUNTS.mpesaCash, direction: "debit", amountCents: amountCents },
        { account: agentWalletAccount("agt_1"), direction: "credit", amountCents: amountCents },
      ],
    });

    const first = await payFromWallet({ shiftId, agentId: "agt_1" });
    const second = await payFromWallet({ shiftId, agentId: "agt_1" });

    assert.equal(first.ok, true);
    assert.equal(second.ok, false);
    assert.equal(await shiftStatus(shiftId), "confirmed");
    assert.equal(await journalLineCount(shiftId), 2);
    assert.equal(await accountBalance(getDb(), agentWalletAccount("agt_1")), 0);
    assert.equal((await trialBalance(getDb())).balanced, true);
  });

  await t.test("an underfunded wallet is refused without touching the shift", async () => {
    const f = await fresh();
    const { shiftId, amountCents } = await addAwaitingPayment({
      fixture: f,
      checkoutRequestId: "ws_CO_1007",
      amountCents: 276000,
    });
    await postEntry(getDb(), {
      refType: "wallet_topup",
      refId: "top_2",
      memo: "small top up",
      lines: [
        { account: ACCOUNTS.mpesaCash, direction: "debit", amountCents: amountCents - 1 },
        { account: agentWalletAccount("agt_2"), direction: "credit", amountCents: amountCents - 1 },
      ],
    });
    const res = await payFromWallet({ shiftId, agentId: "agt_2" });
    assert.equal(res.ok, false);
    assert.equal(await shiftStatus(shiftId), "awaiting_payment");
    assert.equal(await journalLineCount(shiftId), 0);
  });

  await t.test("approving the same visit twice releases the held funds once", async () => {
    const f = await fresh();
    const { shiftId, amountCents } = await addAwaitingPayment({
      fixture: f,
      checkoutRequestId: "ws_CO_1010",
    });
    await handleStkCallback(successBody("ws_CO_1010", amountCents));
    await getDb().run("UPDATE shifts SET status = 'completed' WHERE id = ?", [shiftId]);
    await getDb().run(
      `INSERT INTO visits (id, shift_id, caregiver_id, clock_in_at, clock_out_at, created_at)
       VALUES ('vis_1', ?, ?, ?, ?, ?)`,
      [shiftId, f.caregiverId, nowIso(), nowIso(), nowIso()],
    );

    const results = await Promise.all([
      approveShift({ shiftId, actorId: f.clientId }),
      approveShift({ shiftId, actorId: f.clientId }),
    ]);

    assert.equal(results.every((r) => r.ok), true);
    assert.equal(await shiftStatus(shiftId), "approved");
    assert.equal(await journalLineCount(shiftId), 5); // 2 on payment + 3 on release
    assert.equal(await accountBalance(getDb(), ACCOUNTS.heldForShift), 0);
    assert.equal(await accountBalance(getDb(), ACCOUNTS.caregiverPayable), 240000);
    assert.equal(await accountBalance(getDb(), ACCOUNTS.serviceFeeRevenue), 36000);
    assert.equal((await trialBalance(getDb())).balanced, true);
  });

  await t.test("cancelling a paid shift releases the hold into refunds owed", async () => {
    const f = await fresh();
    const { shiftId, amountCents } = await addAwaitingPayment({
      fixture: f,
      checkoutRequestId: "ws_CO_1008",
    });
    await handleStkCallback(successBody("ws_CO_1008", amountCents));

    const res = await cancelShift({ shiftId, actorId: f.clientId, reason: "Recipient admitted" });
    assert.equal(res.ok, true);
    assert.equal(res.refunded, true);
    assert.equal(await shiftStatus(shiftId), "cancelled");
    assert.equal(await accountBalance(getDb(), ACCOUNTS.heldForShift), 0);
    assert.equal(await accountBalance(getDb(), ACCOUNTS.refundsOwed), amountCents);
    assert.equal((await trialBalance(getDb())).balanced, true);
  });
});
