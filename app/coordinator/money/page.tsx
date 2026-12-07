import { Form } from "@/lib/link";
import {
  payoutShiftAction,
  recordRefundAction,
  runPayoutBatchAction,
} from "@/app/actions/staff";
import { Banner, Card, Empty, SectionTitle, Stat, StatusBadge } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { ACCOUNTS, accountBalance, trialBalance } from "@/lib/ledger";
import { fmtDate, ksh } from "@/lib/utils";

export default async function MoneyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  await requireStaff();
  const db = getDb();

  const payable = await db.all<{
    id: string;
    start_at: string;
    pay_cents: number;
    caregiver: string;
    phone: string;
    address: string;
  }>(
    `SELECT s.id, s.start_at, s.pay_cents, u.name AS caregiver, u.phone, s.address
     FROM shifts s JOIN users u ON u.id = s.assigned_caregiver_id
     WHERE s.status = 'approved' ORDER BY s.start_at`,
  );

  const refunds = await db.all<{
    id: string;
    amount_cents: number;
    status: string;
    receipt: string | null;
    created_at: string;
    payer: string;
  }>(
    `SELECT p.id, p.amount_cents, p.status, p.receipt, p.created_at, u.name AS payer
     FROM payments p JOIN users u ON u.id = p.user_id
     WHERE p.status IN ('orphaned','refunded','owed') ORDER BY p.created_at DESC`,
  );

  const held = await accountBalance(db, ACCOUNTS.heldForShift);
  const caregiverPayable = await accountBalance(db, ACCOUNTS.caregiverPayable);
  const cash = await accountBalance(db, ACCOUNTS.mpesaCash);
  const revenue = await accountBalance(db, ACCOUNTS.serviceFeeRevenue);
  const trial = await trialBalance(db);

  const totalPayable = payable.reduce((s, p) => s + p.pay_cents, 0);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Money</h1>
        <p className="text-sm text-muted">
          M-Pesa is the rail; this ledger is the truth. Payouts are simulated in this environment.
        </p>
      </div>

      {sp.error ? <Banner tone="danger">{sp.error}</Banner> : null}
      {sp.paid ? <Banner tone="ok">Payout sent (simulated B2C).</Banner> : null}
      {sp.batch ? (
        <Banner tone="ok">
          Batch complete: {sp.batch} payouts, {ksh(Number(sp.total ?? 0))} total.
        </Banner>
      ) : null}
      {sp.refunded ? <Banner tone="ok">Refund recorded.</Banner> : null}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Held for shifts" value={ksh(held)} note="Client money, not yet earned" />
        <Stat label="Caregiver payable" value={ksh(caregiverPayable)} tone="brand" />
        <Stat label="M-Pesa cash" value={ksh(cash)} />
        <Stat label="Service fees" value={ksh(revenue)} />
      </div>

      <section>
        <SectionTitle sub={`${payable.length} shifts · ${ksh(totalPayable)}`}>
          Payouts due
        </SectionTitle>
        {payable.length === 0 ? (
          <Empty>No approved shifts waiting for payout.</Empty>
        ) : (
          <Card className="p-0">
            <ul className="divide-y divide-line">
              {payable.map((row) => (
                <li key={row.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <div className="text-sm font-medium">
                      {row.caregiver} · {ksh(row.pay_cents)}
                    </div>
                    <div className="text-xs text-muted">
                      {fmtDate(row.start_at)} · {row.phone} · {row.address}
                    </div>
                  </div>
                  <Form action={payoutShiftAction}>
                    <input type="hidden" name="shiftId" value={row.id} />
                    <button className="btn btn-ghost shrink-0 whitespace-nowrap text-xs">Pay now</button>
                  </Form>
                </li>
              ))}
            </ul>
            <Form action={runPayoutBatchAction} className="border-t border-line p-3">
              <button className="btn btn-primary w-full">
                Run payout batch — {ksh(totalPayable)}
              </button>
            </Form>
          </Card>
        )}
      </section>

      <section>
        <SectionTitle sub="Money received for a lapsed or cancelled shift.">Refunds owed</SectionTitle>
        {refunds.length === 0 ? (
          <Empty>No refunds outstanding.</Empty>
        ) : (
          <Card className="p-0">
            <ul className="divide-y divide-line">
              {refunds.map((refund) => (
                <li key={refund.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <div className="text-sm font-medium">
                      {refund.payer} · {ksh(refund.amount_cents)}
                    </div>
                    <div className="text-xs text-muted">
                      {refund.receipt ? `receipt ${refund.receipt} · ` : ""}
                      {fmtDate(refund.created_at)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={refund.status} />
                    {refund.status === "orphaned" ? (
                      <Form action={recordRefundAction}>
                        <input type="hidden" name="paymentId" value={refund.id} />
                        <button className="btn btn-ghost text-xs">Record refund</button>
                      </Form>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>

      <section>
        <SectionTitle sub={trial.balanced ? "Debits equal credits" : "Ledger is out of balance — stop and investigate"}>
          Trial balance
        </SectionTitle>
        <Card className="p-0">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-muted">
                <th className="px-4 py-2 font-semibold">Account</th>
                <th className="hidden px-4 py-2 font-semibold sm:table-cell">Nature</th>
                <th className="px-4 py-2 text-right font-semibold">Balance</th>
              </tr>
            </thead>
            <tbody>
              {trial.accounts.map((account) => (
                <tr key={account.account} className="border-b border-line/60 last:border-0">
                  {/* Nature sits under the account on phones so the balance keeps one line. */}
                  <td className="px-4 py-2">
                    <div className="break-words">
                      {account.account.replace("agent_wallet:", "agent wallet ")}
                    </div>
                    <div className="text-xs capitalize text-muted sm:hidden">{account.nature}</div>
                  </td>
                  <td className="hidden px-4 py-2 capitalize text-muted sm:table-cell">{account.nature}</td>
                  <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">
                    {ksh(account.balance)}
                  </td>
                </tr>
              ))}
              <tr className="bg-canvas">
                <td className="px-4 py-2 font-semibold">Control total</td>
                <td className="hidden px-4 py-2 sm:table-cell">
                  {trial.balanced ? <span className="text-ok">balanced</span> : <span className="text-danger">unbalanced</span>}
                </td>
                <td className="whitespace-nowrap px-4 py-2 text-right font-semibold tabular-nums">
                  {ksh(trial.totalDebits)}
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
      </section>

      <p className="text-xs text-muted">
        Nightly reconciliation against the M-Pesa statement is part of the production cut-over; in
        this pilot every entry originates from the simulated rail.
      </p>
    </div>
  );
}
