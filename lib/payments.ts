import { getDb, transaction, type Db } from "./db";
import { ACCOUNTS, accountBalance, agentWalletAccount, postEntry } from "./ledger";
import { fakeReceipt, initiateStk, parseStkCallback, providerName, simulatedCallback } from "./mpesa";
import { audit, notify, notifyStaff } from "./notify";
import { addHours, ksh, newId, nowIso } from "./utils";

type ShiftRow = {
  id: string;
  posted_by: string;
  agent_id: string | null;
  assigned_caregiver_id: string | null;
  pay_cents: number;
  fee_cents: number;
  total_cents: number;
  status: string;
  address: string;
};

async function loadShift(db: Db, shiftId: string) {
  return db.first<ShiftRow>(
    "SELECT id, posted_by, agent_id, assigned_caregiver_id, pay_cents, fee_cents, total_cents, status, address FROM shifts WHERE id = ?",
    [shiftId],
  );
}

/**
 * Creates an STK (customer-initiated) collection for a shift. The shift is not
 * confirmed until the callback succeeds — that is the prepay gate.
 */
export async function createStkCollection(input: {
  shiftId: string;
  payerId: string;
  amountCents: number;
  phone: string;
  holdHours?: number;
}) {
  const db = getDb();
  const paymentId = newId("pay");
  const amount = Math.max(1, input.amountCents);

  await db.run(
    `INSERT INTO payments (id, shift_id, user_id, kind, provider, amount_cents, phone, status, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?, 'pending', ?, ?)`,
    [paymentId, input.shiftId, input.payerId, "stk", providerName(), amount, input.phone, nowIso(), nowIso()],
  );

  try {
    const stk = await initiateStk({
      amountCents: amount,
      phone: input.phone,
      reference: `SHIFT${input.shiftId.slice(-6).toUpperCase()}`,
      description: "Zamu care shift",
      callbackUrl: `${process.env.APP_ORIGIN ?? "http://127.0.0.1:3000"}/api/mpesa/callback/stk`,
    });
    await db.run(
      "UPDATE payments SET checkout_request_id = ?, merchant_request_id = ?, result_desc = ? WHERE id = ?",
      [stk.checkoutRequestId, stk.merchantRequestId, stk.customerMessage, paymentId],
    );
    await audit({
      actorId: input.payerId,
      action: "payment.stk_initiated",
      entity: "shift",
      entityId: input.shiftId,
      detail: `${ksh(amount)} → ${input.phone}`,
    });
    return {
      paymentId,
      checkoutRequestId: stk.checkoutRequestId,
      prompt: ksh(amount),
      simulated: providerName() === "simulator",
    };
  } catch (error) {
    await db.run("UPDATE payments SET status = 'failed', result_desc = ? WHERE id = ?", [
      error instanceof Error ? error.message : "STK failed",
      paymentId,
    ]);
    throw error;
  }
}

/** Pay from a prepaid agent wallet — settles immediately, no STK prompt. */
export async function payFromWallet(input: { shiftId: string; agentId: string }) {
  const db = getDb();
  const shift = await loadShift(db, input.shiftId);
  if (!shift) return { ok: false as const, error: "Shift not found." };
  if (shift.status !== "awaiting_payment") return { ok: false as const, error: "Nothing to pay for." };

  const walletAccount = agentWalletAccount(input.agentId);
  const paymentId = newId("pay");
  // Checked inside the write unit so a double tap cannot debit the wallet twice.
  let failure: string | null = null;
  await transaction(async (tx) => {
    const current = await tx.first<{ status: string }>("SELECT status FROM shifts WHERE id = ?", [
      shift.id,
    ]);
    if (!current || current.status !== "awaiting_payment") {
      failure = "Nothing to pay for.";
      return;
    }
    const balance = await accountBalance(tx, walletAccount);
    if (balance < shift.total_cents) {
      failure = `Wallet balance ${ksh(balance)} is below ${ksh(shift.total_cents)}.`;
      return;
    }
    await tx.run(
      `INSERT INTO payments (id, shift_id, user_id, kind, provider, amount_cents, status, receipt, created_at, updated_at)
       VALUES (?,?,?,?,?,?, 'success', ?, ?, ?)`,
      [paymentId, shift.id, input.agentId, "stk", "wallet", shift.total_cents, `WAL-${paymentId.slice(-6)}`, nowIso(), nowIso()],
    );
    await postEntry(tx, {
      refType: "payment",
      refId: paymentId,
      memo: `Agent wallet payment for shift ${shift.id.slice(0, 10)}`,
      shiftId: shift.id,
      lines: [
        { account: walletAccount, direction: "debit", amountCents: shift.total_cents },
        { account: ACCOUNTS.heldForShift, direction: "credit", amountCents: shift.total_cents },
      ],
    });
    await tx.run("UPDATE shifts SET status = 'confirmed', confirmed_at = ? WHERE id = ?", [nowIso(), shift.id]);
    await audit({
      actorId: input.agentId,
      action: "payment.wallet_settled",
      entity: "shift",
      entityId: shift.id,
      detail: ksh(shift.total_cents),
    });
  });
  if (failure) return { ok: false as const, error: failure };
  await notify({
    userId: shift.assigned_caregiver_id ?? shift.posted_by,
    title: "Shift confirmed",
    body: `Paid from the agent wallet: ${ksh(shift.total_cents)} held for the shift.`,
    link: "/caregiver",
    sms: true,
  });
  return { ok: true as const };
}

export type CallbackOutcome = {
  ok: boolean;
  status: "confirmed" | "failed" | "duplicate" | "unknown" | "ignored" | "orphaned";
};

/**
 * Idempotent STK callback handler. Safaricom may resend the same callback, so
 * the payment row is the lock: a non-pending payment is a no-op.
 */
export async function handleStkCallback(body: unknown): Promise<CallbackOutcome> {
  const parsed = parseStkCallback(body);
  if (!parsed) return { ok: true, status: "ignored" };

  const db = getDb();
  const payment = await db.first<{
    id: string;
    shift_id: string | null;
    user_id: string;
    amount_cents: number;
    status: string;
  }>("SELECT id, shift_id, user_id, amount_cents, status FROM payments WHERE checkout_request_id = ?", [
    parsed.checkoutRequestId,
  ]);
  if (!payment) return { ok: true, status: "unknown" };
  if (payment.status !== "pending") return { ok: true, status: "duplicate" };

  if (parsed.resultCode !== "0") {
    await db.run(
      "UPDATE payments SET status = 'failed', result_code = ?, result_desc = ?, updated_at = ? WHERE id = ?",
      [parsed.resultCode, parsed.resultDesc, nowIso(), payment.id],
    );
    await audit({
      actorId: null,
      action: "payment.stk_failed",
      entity: "payment",
      entityId: payment.id,
      detail: parsed.resultDesc,
    });
    return { ok: true, status: "failed" };
  }

  const shift = payment.shift_id ? await loadShift(db, payment.shift_id) : null;
  if (!shift || shift.status !== "awaiting_payment") {
    // Money arrived but the reservation lapsed (or the shift moved on). Never
    // silently confirm: flag for a refund instead.
    await db.run(
      "UPDATE payments SET status = 'orphaned', receipt = ?, result_code = ?, result_desc = ?, updated_at = ? WHERE id = ?",
      [parsed.receipt, parsed.resultCode, parsed.resultDesc, nowIso(), payment.id],
    );
    await notifyStaff(
      "Payment received for a lapsed shift",
      `${ksh(payment.amount_cents)} received (${parsed.receipt ?? "no receipt"}) but the shift is ${shift?.status ?? "missing"}. Refund required.`,
      "/coordinator/money",
    );
    return { ok: true, status: "orphaned" };
  }

  // The pending check is repeated inside the write unit: two deliveries of the
  // same callback can overlap between the read above and the ledger post.
  let outcome = "confirmed" as string;
  await transaction(async (tx) => {
    const current = await tx.first<{ status: string }>("SELECT status FROM payments WHERE id = ?", [
      payment.id,
    ]);
    if (!current || current.status !== "pending") {
      outcome = "duplicate";
      return;
    }
    const stillWaiting = await tx.first<{ status: string }>("SELECT status FROM shifts WHERE id = ?", [
      shift!.id,
    ]);
    if (!stillWaiting || stillWaiting.status !== "awaiting_payment") {
      await tx.run(
        "UPDATE payments SET status = 'orphaned', receipt = ?, result_code = ?, result_desc = ?, updated_at = ? WHERE id = ?",
        [parsed.receipt, parsed.resultCode, parsed.resultDesc, nowIso(), payment.id],
      );
      outcome = "orphaned";
      return;
    }
    await tx.run(
      "UPDATE payments SET status = 'success', receipt = ?, result_code = ?, result_desc = ?, updated_at = ? WHERE id = ? AND status = 'pending'",
      [parsed.receipt, parsed.resultCode, parsed.resultDesc, nowIso(), payment.id],
    );
    await tx.run("UPDATE shifts SET status = 'confirmed', confirmed_at = ? WHERE id = ? AND status = 'awaiting_payment'", [
      nowIso(),
      shift!.id,
    ]);
    await postEntry(tx, {
      refType: "payment",
      refId: payment.id,
      memo: `Prepaid shift ${shift!.id.slice(0, 10)}`,
      shiftId: shift!.id,
      lines: [
        { account: ACCOUNTS.mpesaCash, direction: "debit", amountCents: payment.amount_cents },
        { account: ACCOUNTS.heldForShift, direction: "credit", amountCents: payment.amount_cents },
      ],
    });
    await audit({
      actorId: null,
      action: "payment.confirmed",
      entity: "shift",
      entityId: shift!.id,
      detail: `${ksh(payment.amount_cents)} receipt ${parsed.receipt ?? "-"}`,
    });
  });

  if (outcome === "duplicate") return { ok: true, status: "duplicate" };
  if (outcome === "orphaned") {
    await notifyStaff(
      "Payment received for a lapsed shift",
      `${ksh(payment.amount_cents)} received (${parsed.receipt ?? "no receipt"}) but the shift is no longer awaiting payment. Refund required.`,
      "/coordinator/money",
    );
    return { ok: true, status: "orphaned" };
  }

  if (shift.assigned_caregiver_id) {
    await notify({
      userId: shift.assigned_caregiver_id,
      title: "Shift confirmed and paid",
      body: `${ksh(shift.pay_cents)} will be paid to you after the visit is approved.`,
      link: "/caregiver",
      sms: true,
    });
  }
  await notify({
    userId: shift.posted_by,
    title: "Payment received — shift confirmed",
    body: `${ksh(payment.amount_cents)} held for the shift at ${shift.address}.`,
    link: "/client",
    sms: true,
  });
  return { ok: true, status: "confirmed" };
}

/** Used by the simulator UI to settle a fake prompt through the real handler. */
export async function simulatePromptOutcome(input: {
  paymentId: string;
  outcome: "success" | "cancelled";
}) {
  const db = getDb();
  const payment = await db.first<{
    id: string;
    checkout_request_id: string | null;
    amount_cents: number;
    phone: string | null;
    status: string;
  }>("SELECT id, checkout_request_id, amount_cents, phone, status FROM payments WHERE id = ?", [
    input.paymentId,
  ]);
  if (!payment || !payment.checkout_request_id) {
    return { ok: false as const, error: "Payment not found." };
  }
  const body = simulatedCallback({
    checkoutRequestId: payment.checkout_request_id,
    resultCode: input.outcome === "success" ? "0" : "1032",
    resultDesc:
      input.outcome === "success" ? "The service request is processed successfully." : "Request cancelled by user",
    receipt: input.outcome === "success" ? fakeReceipt() : null,
    amountCents: payment.amount_cents,
    phone: payment.phone,
  });
  const result = await handleStkCallback(body);
  return { ok: true as const, result };
}

/** Simulated B2C payout to the caregiver's M-Pesa number. */
export async function payOutShift(input: {
  shiftId: string;
  actorId: string;
}): Promise<{ ok: boolean; error?: string }> {
  const db = getDb();
  const shift = await db.first<ShiftRow & { assigned_caregiver_id: string }>(
    "SELECT * FROM shifts WHERE id = ?",
    [input.shiftId],
  );
  if (!shift) return { ok: false, error: "Shift not found." };
  if (shift.status !== "approved") return { ok: false, error: "Only approved shifts can be paid out." };

  const caregiver = await db.first<{ phone: string; name: string }>(
    "SELECT phone, name FROM users WHERE id = ?",
    [shift.assigned_caregiver_id],
  );
  const paymentId = newId("pay");
  const receipt = fakeReceipt();

  let alreadyPaid = false;
  await transaction(async (tx) => {
    const current = await tx.first<{ status: string }>("SELECT status FROM shifts WHERE id = ?", [
      shift.id,
    ]);
    if (!current || current.status !== "approved") {
      alreadyPaid = true;
      return;
    }
    await tx.run(
      `INSERT INTO payments (id, shift_id, user_id, kind, provider, amount_cents, phone, status, receipt, result_desc, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?, 'success', ?, ?, ?, ?)`,
      [
        paymentId,
        shift.id,
        shift.assigned_caregiver_id,
        "b2c",
        providerName(),
        shift.pay_cents,
        caregiver?.phone ?? null,
        receipt,
        "Simulated B2C payout",
        nowIso(),
        nowIso(),
      ],
    );
    await tx.run("UPDATE shifts SET status = 'paid' WHERE id = ? AND status = 'approved'", [shift.id]);
    await postEntry(tx, {
      refType: "payout",
      refId: paymentId,
      memo: `B2C payout for shift ${shift.id.slice(0, 10)}`,
      shiftId: shift.id,
      lines: [
        { account: ACCOUNTS.caregiverPayable, direction: "debit", amountCents: shift.pay_cents },
        { account: ACCOUNTS.mpesaCash, direction: "credit", amountCents: shift.pay_cents },
      ],
    });
    await audit({
      actorId: input.actorId,
      action: "shift.paid_out",
      entity: "shift",
      entityId: shift.id,
      detail: `${ksh(shift.pay_cents)} → ${caregiver?.phone ?? "unknown"} (${receipt})`,
    });
  });
  if (alreadyPaid) return { ok: false, error: "This shift has already been paid out." };

  await notify({
    userId: shift.assigned_caregiver_id,
    title: `Paid ${ksh(shift.pay_cents)}`,
    body: `M-Pesa receipt ${receipt}.`,
    link: "/caregiver/earnings",
    sms: true,
    phone: caregiver?.phone,
  });
  return { ok: true };
}

export async function runPayoutBatch(actorId: string) {
  const db = getDb();
  const rows = await db.all<{ id: string; pay_cents: number }>(
    "SELECT id, pay_cents FROM shifts WHERE status = 'approved' ORDER BY start_at",
  );
  let paid = 0;
  let total = 0;
  for (const row of rows) {
    const res = await payOutShift({ shiftId: row.id, actorId });
    if (res.ok) {
      paid += 1;
      total += row.pay_cents;
    }
  }
  return { paid, total, pending: rows.length - paid };
}

/** Refund an orphaned payment back to the payer (recorded, manually released). */
export async function markRefundOwed(paymentId: string, actorId: string) {
  const db = getDb();
  const payment = await db.first<{ id: string; shift_id: string | null; amount_cents: number }>(
    "SELECT id, shift_id, amount_cents FROM payments WHERE id = ?",
    [paymentId],
  );
  if (!payment) return { ok: false as const, error: "Payment not found." };

  let alreadyRefunded = false;
  await transaction(async (tx) => {
    const current = await tx.first<{ status: string }>("SELECT status FROM payments WHERE id = ?", [
      payment.id,
    ]);
    if (current?.status === "refunded") {
      alreadyRefunded = true;
      return;
    }
    await postEntry(tx, {
      refType: "refund",
      refId: payment.id,
      memo: `Refund for payment ${payment.id.slice(0, 10)}`,
      shiftId: payment.shift_id,
      lines: [
        { account: ACCOUNTS.heldForShift, direction: "debit", amountCents: payment.amount_cents },
        { account: ACCOUNTS.refundsOwed, direction: "credit", amountCents: payment.amount_cents },
      ],
    });
    await tx.run("UPDATE payments SET status = 'refunded', updated_at = ? WHERE id = ?", [nowIso(), payment.id]);
    await audit({
      actorId,
      action: "payment.refund_recorded",
      entity: "payment",
      entityId: payment.id,
      detail: ksh(payment.amount_cents),
    });
  });
  if (alreadyRefunded) return { ok: false as const, error: "This payment was already refunded." };
  return { ok: true as const };
}

export function expiryForAccepted(acceptedAt: string, windowHours: number) {
  return addHours(acceptedAt, windowHours);
}
