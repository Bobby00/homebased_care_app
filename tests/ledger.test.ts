import "./support/harness";
import test from "node:test";
import assert from "node:assert/strict";
import { getDb } from "../lib/db";
import {
  ACCOUNTS,
  accountBalance,
  agentWalletAccount,
  postEntry,
  trialBalance,
} from "../lib/ledger";
import { resetAll, seedBase } from "./support/harness";

async function entryCount() {
  const row = await getDb().first<{ n: number }>("SELECT COUNT(*) AS n FROM journal_entries");
  return row?.n ?? 0;
}

/** Money-flow sub-tests start from an empty journal so balances are absolute. */
async function resetLedger() {
  const db = getDb();
  await db.run("DELETE FROM journal_lines");
  await db.run("DELETE FROM journal_entries");
  await db.run("DELETE FROM payments");
}

test("ledger", async (t) => {
  await resetAll();
  await seedBase();
  const db = getDb();

  await t.test("refuses an entry whose debits and credits differ, and writes nothing", async () => {
    const before = await entryCount();
    await assert.rejects(
      postEntry(db, {
        refType: "test",
        refId: "r1",
        memo: "bad",
        lines: [
          { account: ACCOUNTS.mpesaCash, direction: "debit", amountCents: 100_000 },
          { account: ACCOUNTS.heldForShift, direction: "credit", amountCents: 90_000 },
        ],
      }),
      /unbalanced journal entry/,
    );
    assert.equal(await entryCount(), before);
  });

  await t.test("refuses a single-line entry", async () => {
    await assert.rejects(
      postEntry(db, {
        refType: "test",
        refId: "r2",
        memo: "one line",
        lines: [{ account: ACCOUNTS.mpesaCash, direction: "debit", amountCents: 1_000 }],
      }),
      /at least two lines/,
    );
  });

  await t.test("refuses negative and fractional amounts", async () => {
    await assert.rejects(
      postEntry(db, {
        refType: "test",
        refId: "r3",
        memo: "negative",
        lines: [
          { account: ACCOUNTS.mpesaCash, direction: "debit", amountCents: -5_000 },
          { account: ACCOUNTS.heldForShift, direction: "credit", amountCents: -5_000 },
        ],
      }),
      /invalid amount/,
    );
    await assert.rejects(
      postEntry(db, {
        refType: "test",
        refId: "r4",
        memo: "cents fraction",
        lines: [
          { account: ACCOUNTS.mpesaCash, direction: "debit", amountCents: 1_000.5 },
          { account: ACCOUNTS.heldForShift, direction: "credit", amountCents: 1_000.5 },
        ],
      }),
      /invalid amount/,
    );
  });

  await t.test("ignores zero-amount lines but still requires both sides", async () => {
    await assert.rejects(
      postEntry(db, {
        refType: "test",
        refId: "r5",
        memo: "zero",
        lines: [
          { account: ACCOUNTS.mpesaCash, direction: "debit", amountCents: 0 },
          { account: ACCOUNTS.heldForShift, direction: "credit", amountCents: 0 },
        ],
      }),
      /at least two lines/,
    );
    const entryId = await postEntry(db, {
      refType: "test",
      refId: "r6",
      memo: "one real line",
      lines: [
        { account: ACCOUNTS.mpesaCash, direction: "debit", amountCents: 50_000 },
        { account: ACCOUNTS.heldForShift, direction: "credit", amountCents: 50_000 },
        { account: ACCOUNTS.serviceFeeRevenue, direction: "credit", amountCents: 0 },
      ],
    });
    const lines = await db.all<{ n: number }>(
      "SELECT amount_cents AS n FROM journal_lines WHERE entry_id = ?",
      [entryId],
    );
    assert.equal(lines.length, 2);
  });

  await t.test("hold → release → payout nets to the fee, and the books stay balanced", async () => {
    await resetLedger();
    // Client pays KSh 1,000: cash in, held for the shift.
    await postEntry(db, {
      refType: "payment",
      refId: "p1",
      memo: "hold",
      shiftId: "shf_ledger",
      lines: [
        { account: ACCOUNTS.mpesaCash, direction: "debit", amountCents: 100_000 },
        { account: ACCOUNTS.heldForShift, direction: "credit", amountCents: 100_000 },
      ],
    });
    // Visit approved: 900 to the caregiver, 100 service fee.
    await postEntry(db, {
      refType: "shift_release",
      refId: "shf_ledger",
      memo: "release",
      shiftId: "shf_ledger",
      lines: [
        { account: ACCOUNTS.heldForShift, direction: "debit", amountCents: 100_000 },
        { account: ACCOUNTS.caregiverPayable, direction: "credit", amountCents: 90_000 },
        { account: ACCOUNTS.serviceFeeRevenue, direction: "credit", amountCents: 10_000 },
      ],
    });
    // Payout to the caregiver.
    await postEntry(db, {
      refType: "payout",
      refId: "p2",
      memo: "payout",
      shiftId: "shf_ledger",
      lines: [
        { account: ACCOUNTS.caregiverPayable, direction: "debit", amountCents: 90_000 },
        { account: ACCOUNTS.mpesaCash, direction: "credit", amountCents: 90_000 },
      ],
    });

    const trial = await trialBalance(db);
    assert.equal(trial.balanced, true);
    assert.equal(trial.totalDebits, trial.totalCredits);
    assert.equal(await accountBalance(db, ACCOUNTS.mpesaCash), 10_000);
    assert.equal(await accountBalance(db, ACCOUNTS.heldForShift), 0);
    assert.equal(await accountBalance(db, ACCOUNTS.caregiverPayable), 0);
    assert.equal(await accountBalance(db, ACCOUNTS.serviceFeeRevenue), 10_000);
  });

  await t.test("releasing more than was held shows the shortfall instead of hiding it", async () => {
    await resetLedger();
    await postEntry(db, {
      refType: "shift_release",
      refId: "shf_over",
      memo: "release more than held",
      shiftId: "shf_over",
      lines: [
        { account: ACCOUNTS.heldForShift, direction: "debit", amountCents: 20_000 },
        { account: ACCOUNTS.caregiverPayable, direction: "credit", amountCents: 20_000 },
      ],
    });
    const trial = await trialBalance(db);
    assert.equal(trial.balanced, true);
    assert.ok((await accountBalance(db, ACCOUNTS.heldForShift)) < 0);
  });

  await t.test("each agent wallet is its own account", async () => {
    await resetLedger();
    const agentA = agentWalletAccount("agt_a");
    const agentB = agentWalletAccount("agt_b");
    await postEntry(db, {
      refType: "wallet_topup",
      refId: "top_a",
      memo: "top up A",
      lines: [
        { account: ACCOUNTS.mpesaCash, direction: "debit", amountCents: 500_000 },
        { account: agentA, direction: "credit", amountCents: 500_000 },
      ],
    });
    await postEntry(db, {
      refType: "wallet_payment",
      refId: "pay_a",
      memo: "spend A",
      lines: [
        { account: agentA, direction: "debit", amountCents: 276_000 },
        { account: ACCOUNTS.heldForShift, direction: "credit", amountCents: 276_000 },
      ],
    });
    assert.equal(await accountBalance(db, agentA), 224_000);
    assert.equal(await accountBalance(db, agentB), 0);
  });
});
