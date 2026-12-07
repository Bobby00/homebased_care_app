import { Form } from "@/lib/link";
import Link from "@/lib/link";
import { topUpWalletAction } from "@/app/actions/client";
import { ShiftCard } from "@/components/ShiftCard";
import { Banner, Card, Empty, SectionTitle, Stat } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { accountBalance, agentWalletAccount } from "@/lib/ledger";
import { clientShifts } from "@/lib/shifts";
import { fmtDateTime, ksh } from "@/lib/utils";

export default async function ClientHome({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const user = await requireRole("client", "agent");
  const db = getDb();
  const shifts = await clientShifts(user.id);
  const isAgent = user.roles.includes("agent");

  const walletBalance = isAgent ? await accountBalance(db, agentWalletAccount(user.id)) : 0;
  const awaitingPayment = shifts.filter((s) => s.status === "awaiting_payment");
  const needsApproval = shifts.filter((s) => s.status === "completed");
  const upcoming = shifts.filter((s) => ["confirmed", "in_progress", "offered"].includes(s.status));
  const past = shifts.filter((s) => ["approved", "paid", "cancelled"].includes(s.status));

  const recipients = await db.first<{ n: number }>(
    "SELECT COUNT(*) AS n FROM care_recipients WHERE client_id = ? OR agent_id = ?",
    [user.id, user.id],
  );

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Hello, {user.name.split(" ")[0]}</h1>
          <p className="text-sm text-muted">
            {isAgent ? "Agent account · book and pay for clients" : "Post a shift and choose a caregiver"}
          </p>
        </div>
        <Link href="/client/new-shift" className="btn btn-primary">
          Post a shift
        </Link>
      </div>

      {sp.posted ? <Banner tone="ok">{sp.posted} shift(s) posted. Caregivers can apply now.</Banner> : null}
      {sp.topup ? <Banner tone="ok">Wallet topped up (simulated M-Pesa collection).</Banner> : null}
      {sp.error ? <Banner tone="danger">{sp.error}</Banner> : null}
      {sp.welcome ? (
        <Banner tone="info">
          Welcome. Check your email for the agent review — a coordinator must approve your
          registration documents before you can post shifts.
        </Banner>
      ) : null}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Open shifts" value={shifts.filter((s) => s.status === "open").length} />
        <Stat label="Awaiting payment" value={awaitingPayment.length} tone={awaitingPayment.length ? "warn" : "default"} />
        <Stat label="Upcoming" value={upcoming.length} />
        <Stat label="Care recipients" value={recipients?.n ?? 0} />
      </div>

      {isAgent ? (
        <Card>
          <SectionTitle sub="Prepaid balance — shifts above this cannot be booked.">
            Agent wallet: {ksh(walletBalance)}
          </SectionTitle>
          <Form action={topUpWalletAction} className="flex gap-2">
            <input
              name="amount"
              type="number"
              min="100"
              step="100"
              placeholder="10,000"
              className="field"
            />
            <button className="btn btn-primary shrink-0">Top up</button>
          </Form>
        </Card>
      ) : null}

      {awaitingPayment.length > 0 ? (
        <section>
          <SectionTitle sub="A caregiver accepted. Pay to lock the shift — it reopens if unpaid.">
            Needs payment
          </SectionTitle>
          <div className="space-y-3">
            {awaitingPayment.map((shift) => (
              <ShiftCard
                key={shift.id}
                shift={shift}
                href={`/client/shifts/${shift.id}`}
                footer={<span className="text-xs font-semibold text-warn">Pay {ksh(shift.total_cents)} →</span>}
              />
            ))}
          </div>
        </section>
      ) : null}

      {needsApproval.length > 0 ? (
        <section>
          <SectionTitle sub="Approve within 24 hours or the shift auto-approves.">
            Visits to approve
          </SectionTitle>
          <div className="space-y-3">
            {needsApproval.map((shift) => (
              <ShiftCard
                key={shift.id}
                shift={shift}
                href={`/client/shifts/${shift.id}`}
                footer={<span className="text-xs font-semibold text-brand-deep">Review visit →</span>}
              />
            ))}
          </div>
        </section>
      ) : null}

      <section>
        <SectionTitle>{upcoming.length ? "Upcoming" : "No upcoming shifts"}</SectionTitle>
        {upcoming.length === 0 ? (
          <Empty>
            Post your first shift and choose from verified caregivers.{" "}
            <Link href="/client/new-shift" className="underline">
              Post a shift
            </Link>
          </Empty>
        ) : (
          <div className="space-y-3">
            {upcoming.map((shift) => (
              <ShiftCard
                key={shift.id}
                shift={shift}
                href={`/client/shifts/${shift.id}`}
                footer={
                  shift.applicant_count > 0 ? (
                    <span className="text-xs font-semibold text-brand-deep">
                      {shift.applicant_count} applicant{shift.applicant_count > 1 ? "s" : ""} →
                    </span>
                  ) : null
                }
              />
            ))}
          </div>
        )}
      </section>

      {past.length > 0 ? (
        <section>
          <SectionTitle>History</SectionTitle>
          <Card className="p-0">
            <ul className="divide-y divide-line">
              {past.slice(0, 8).map((shift) => (
                <li key={shift.id}>
                  <Link
                    href={`/client/shifts/${shift.id}`}
                    className="flex items-center justify-between px-4 py-2.5 text-sm"
                  >
                    <span>
                      {fmtDateTime(shift.start_at).split(",")[0]} · {shift.recipient_name}
                    </span>
                    <span className="text-xs capitalize text-muted">{shift.status}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      ) : null}
    </div>
  );
}
