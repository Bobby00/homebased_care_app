import Link from "@/lib/link";
import { Card, Empty, SectionTitle, Stat, StatusBadge } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { expiringDocuments } from "@/lib/documents";
import { fmtDateTime, ksh, nowIso } from "@/lib/utils";

export default async function CoordinatorHome() {
  const user = await requireStaff();
  const db = getDb();

  const counts = await db.first<{
    open: number;
    awaiting: number;
    completed: number;
    approved: number;
    incidents: number;
    pending_caregivers: number;
    pending_agents: number;
    pending_docs: number;
  }>(
    `SELECT
      (SELECT COUNT(*) FROM shifts WHERE status = 'open') AS open,
      (SELECT COUNT(*) FROM shifts WHERE status = 'awaiting_payment') AS awaiting,
      (SELECT COUNT(*) FROM shifts WHERE status = 'completed') AS completed,
      (SELECT COUNT(*) FROM shifts WHERE status = 'approved') AS approved,
      (SELECT COUNT(*) FROM incidents WHERE status = 'open') AS incidents,
      (SELECT COUNT(*) FROM caregiver_profiles WHERE status = 'pending') AS pending_caregivers,
      (SELECT COUNT(*) FROM agent_profiles WHERE status = 'pending') AS pending_agents,
      (SELECT COUNT(*) FROM documents WHERE status = 'pending') AS pending_docs`,
  );

  const payable = await db.first<{ total: number | null }>(
    "SELECT SUM(pay_cents) AS total FROM shifts WHERE status = 'approved'",
  );

  const board = await db.all<{
    id: string;
    start_at: string;
    end_at: string;
    status: string;
    address: string;
    recipient_name: string;
    caregiver_name: string | null;
    pay_cents: number;
  }>(
    `SELECT s.id, s.start_at, s.end_at, s.status, s.address, cr.name AS recipient_name,
            u.name AS caregiver_name, s.pay_cents
     FROM shifts s
     JOIN care_recipients cr ON cr.id = s.care_recipient_id
     LEFT JOIN users u ON u.id = s.assigned_caregiver_id
     WHERE s.start_at BETWEEN ? AND datetime(?, '+2 days')
       AND s.status NOT IN ('cancelled')
     ORDER BY s.start_at`,
    [nowIso(), nowIso()],
  );

  const expiring = await expiringDocuments(30);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Operations board</h1>
        <p className="text-sm text-muted">Signed in as {user.name}</p>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Open shifts" value={counts?.open ?? 0} />
        <Stat label="Awaiting payment" value={counts?.awaiting ?? 0} tone={(counts?.awaiting ?? 0) > 0 ? "warn" : "default"} />
        <Stat label="Visits to approve" value={counts?.completed ?? 0} />
        <Stat label="Open incidents" value={counts?.incidents ?? 0} tone={(counts?.incidents ?? 0) > 0 ? "warn" : "default"} />
      </div>

      <section>
        <SectionTitle sub="Everything the team must act on today.">Needs attention</SectionTitle>
        <div className="grid gap-2 sm:grid-cols-2">
          <Link href="/coordinator/queue" className="card flex items-center justify-between p-4">
            <div>
              <div className="text-sm font-semibold">Approval queue</div>
              <div className="text-xs text-muted">
                {counts?.pending_caregivers ?? 0} caregivers · {counts?.pending_agents ?? 0} agents ·{" "}
                {counts?.pending_docs ?? 0} documents
              </div>
            </div>
            <span className="text-lg text-muted">→</span>
          </Link>
          <Link href="/coordinator/money" className="card flex items-center justify-between p-4">
            <div>
              <div className="text-sm font-semibold">Payouts due</div>
              <div className="text-xs text-muted">
                {counts?.approved ?? 0} approved shifts · {ksh(payable?.total ?? 0)}
              </div>
            </div>
            <span className="text-lg text-muted">→</span>
          </Link>
          <Link href="/coordinator/incidents" className="card flex items-center justify-between p-4">
            <div>
              <div className="text-sm font-semibold">Incidents</div>
              <div className="text-xs text-muted">{counts?.incidents ?? 0} open · escalate urgent first</div>
            </div>
            <span className="text-lg text-muted">→</span>
          </Link>
          <div className="card p-4">
            <div className="text-sm font-semibold">Documents expiring</div>
            <div className="text-xs text-muted">
              {expiring.length === 0
                ? "Nothing expiring in 30 days"
                : `${expiring.length} within 30 days — caregivers auto-pause when a required document expires`}
            </div>
          </div>
        </div>
      </section>

      <section>
        <SectionTitle sub="Next 48 hours">Live shift board</SectionTitle>
        {board.length === 0 ? (
          <Empty>No shifts in the next 48 hours.</Empty>
        ) : (
          <Card className="p-0">
            <ul className="divide-y divide-line">
              {board.map((shift) => (
                <li key={shift.id}>
                  <Link
                    href={`/coordinator/shifts/${shift.id}`}
                    className="flex items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium">
                        {fmtDateTime(shift.start_at).replace(",", " ·")}
                      </div>
                      <div className="truncate text-xs text-muted">
                        {shift.recipient_name} · {shift.address}
                        {shift.caregiver_name ? ` · ${shift.caregiver_name}` : " · unassigned"}
                      </div>
                    </div>
                    <StatusBadge status={shift.status} />
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>

      {expiring.length > 0 ? (
        <section>
          <SectionTitle>Documents expiring soon</SectionTitle>
          <Card className="p-0">
            <ul className="divide-y divide-line">
              {expiring.map((doc) => (
                <li key={doc.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
                  <span>
                    {doc.owner_name} · <span className="capitalize text-muted">{doc.type.replace(/_/g, " ")}</span>
                  </span>
                  <span className="text-xs text-warn">expires {doc.expires_at.slice(0, 10)}</span>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      ) : null}
    </div>
  );
}
