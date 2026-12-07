import type { Db } from "./db";
import { newId, nowIso } from "./utils";

/**
 * Double-entry ledger. The M-Pesa rail moves money; this is the truth.
 * Every entry balances: sum(debits) === sum(credits).
 */
export const ACCOUNTS = {
  mpesaCash: "mpesa_cash", // asset: money received into the paybill
  heldForShift: "held_for_shift", // liability: client money held for an unpaid shift
  caregiverPayable: "caregiver_payable", // liability: earned, not yet paid out
  serviceFeeRevenue: "service_fee_revenue", // income
  refundsOwed: "refunds_owed", // liability: owed back to clients
  agentWallet: "agent_wallet", // liability: agent prepaid balance
} as const;

export type Account = (typeof ACCOUNTS)[keyof typeof ACCOUNTS] | `agent_wallet:${string}`;
export type Direction = "debit" | "credit";

/** Each agent's prepaid balance is its own ledger account. */
export function agentWalletAccount(agentId: string): Account {
  return `agent_wallet:${agentId}`;
}

export type JournalLine = {
  account: Account;
  direction: Direction;
  amountCents: number;
};

function natureOf(account: Account): "asset" | "liability" | "income" {
  if (account === ACCOUNTS.mpesaCash) return "asset";
  if (account === ACCOUNTS.serviceFeeRevenue) return "income";
  return "liability";
}

export async function postEntry(
  db: Db,
  input: {
    refType: string;
    refId: string;
    memo: string;
    lines: JournalLine[];
    shiftId?: string | null;
  },
): Promise<string> {
  const lines = input.lines.filter((l) => l.amountCents !== 0);
  if (lines.length < 2) throw new Error("journal entry needs at least two lines");
  for (const line of lines) {
    if (!Number.isInteger(line.amountCents) || line.amountCents < 0) {
      throw new Error(`invalid amount on ${line.account}`);
    }
  }
  const debits = lines.filter((l) => l.direction === "debit").reduce((s, l) => s + l.amountCents, 0);
  const credits = lines
    .filter((l) => l.direction === "credit")
    .reduce((s, l) => s + l.amountCents, 0);
  if (debits !== credits) {
    throw new Error(`unbalanced journal entry: debits ${debits} vs credits ${credits}`);
  }

  const entryId = newId("je");
  const at = nowIso();
  await db.run(
    "INSERT INTO journal_entries (id, ref_type, ref_id, memo, created_at) VALUES (?, ?, ?, ?, ?)",
    [entryId, input.refType, input.refId, input.memo, at],
  );
  for (const line of lines) {
    await db.run(
      "INSERT INTO journal_lines (id, entry_id, account, direction, amount_cents, shift_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [newId("jl"), entryId, line.account, line.direction, line.amountCents, input.shiftId ?? null, at],
    );
  }
  return entryId;
}

/** Positive balance in the account's natural direction. */
export async function accountBalance(db: Db, account: Account): Promise<number> {
  const row = await db.first<{ d: number | null; c: number | null }>(
    `SELECT
       SUM(CASE WHEN direction = 'debit' THEN amount_cents ELSE 0 END) AS d,
       SUM(CASE WHEN direction = 'credit' THEN amount_cents ELSE 0 END) AS c
     FROM journal_lines WHERE account = ?`,
    [account],
  );
  const debit = row?.d ?? 0;
  const credit = row?.c ?? 0;
  return natureOf(account) === "asset" ? debit - credit : credit - debit;
}

export async function trialBalance(db: Db) {
  const rows = await db.all<{ account: Account; d: number; c: number }>(
    `SELECT account,
       SUM(CASE WHEN direction = 'debit' THEN amount_cents ELSE 0 END) AS d,
       SUM(CASE WHEN direction = 'credit' THEN amount_cents ELSE 0 END) AS c
     FROM journal_lines GROUP BY account ORDER BY account`,
  );
  const accounts = rows.map((r) => ({
    account: r.account,
    nature: natureOf(r.account),
    balance: natureOf(r.account) === "asset" ? r.d - r.c : r.c - r.d,
    debit: r.d,
    credit: r.c,
  }));
  const totalDebits = rows.reduce((s, r) => s + r.d, 0);
  const totalCredits = rows.reduce((s, r) => s + r.c, 0);
  return { accounts, totalDebits, totalCredits, balanced: totalDebits === totalCredits };
}

export async function shiftEntries(db: Db, shiftId: string) {
  return db.all<{
    entry_id: string;
    memo: string;
    created_at: string;
    account: Account;
    direction: Direction;
    amount_cents: number;
  }>(
    `SELECT jl.entry_id, je.memo, je.created_at, jl.account, jl.direction, jl.amount_cents
     FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id
     WHERE jl.shift_id = ? ORDER BY je.created_at, jl.id`,
    [shiftId],
  );
}
