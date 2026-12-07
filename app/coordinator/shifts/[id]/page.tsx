import { Form } from "@/lib/link";
import Link from "@/lib/link";
import { notFound } from "@/lib/nav";
import {
  assignCaregiverAction,
  coordinatorCancelShiftAction,
} from "@/app/actions/staff";
import { Banner, Card, Empty, SectionTitle, StatusBadge } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { shiftEntries } from "@/lib/ledger";
import { getShiftView, listApplicants, vitalsFlags } from "@/lib/shifts";
import { fmtDateTime, json, km, ksh } from "@/lib/utils";

export default async function CoordinatorShiftPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  await requireStaff();
  const db = getDb();
  const view = await getShiftView(id);
  if (!view) notFound();
  const { shift, recipient, client, caregiver, visit, applications } = view;
  const applicants = await listApplicants(db, shift.id);
  const entries = await shiftEntries(db, shift.id);
  const vitals = json<Record<string, number | null>>(visit?.vitals ?? "", {});
  const flags = vitalsFlags(vitals as never);

  return (
    <div className="space-y-4">
      <Link href="/coordinator" className="text-xs font-medium text-muted underline">
        ← Board
      </Link>

      {sp.error ? <Banner tone="danger">{sp.error}</Banner> : null}
      {sp.offered ? <Banner tone="info">Offer sent to the caregiver.</Banner> : null}
      {sp.cancelled ? <Banner tone="warn">Shift cancelled.</Banner> : null}

      <Card>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold">{fmtDateTime(shift.start_at)}</h1>
            <p className="text-sm text-muted">
              {recipient?.name} · {shift.address}
            </p>
          </div>
          <StatusBadge status={shift.status} />
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div>
            <div className="label">Client</div>
            <div>{client?.name}</div>
            <div className="text-xs text-muted">{client?.phone}</div>
          </div>
          <div>
            <div className="label">Caregiver</div>
            <div>{caregiver?.name ?? "Unassigned"}</div>
            <div className="text-xs text-muted">{caregiver?.phone ?? "—"}</div>
          </div>
          <div>
            <div className="label">Pay / fee</div>
            <div>
              {ksh(shift.pay_cents)} / {ksh(shift.fee_cents)}
            </div>
          </div>
          <div>
            <div className="label">Total</div>
            <div className="font-semibold">{ksh(shift.total_cents)}</div>
          </div>
        </div>
      </Card>

      {visit ? (
        <Card>
          <SectionTitle sub="EVV record">Visit</SectionTitle>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <div className="label">Clock in</div>
              <div>{fmtDateTime(visit.clock_in_at)}</div>
            </div>
            <div>
              <div className="label">Clock out</div>
              <div>{visit.clock_out_at ? fmtDateTime(visit.clock_out_at) : "on shift"}</div>
            </div>
            <div>
              <div className="label">Distance</div>
              <div>
                {visit.clock_in_distance_m != null ? km(visit.clock_in_distance_m) : "no GPS"}
              </div>
            </div>
            <div>
              <div className="label">Flags</div>
              <div className="capitalize">{visit.clock_in_flag?.replace(/,/g, ", ") ?? "none"}</div>
            </div>
          </div>
          {flags.length ? <div className="mt-3"><Banner tone="warn">Vitals: {flags.join(", ")}</Banner></div> : null}
          {visit.notes ? (
            <p className="mt-2 rounded-xl bg-canvas px-3 py-2 text-xs text-ink-soft">{visit.notes}</p>
          ) : null}
        </Card>
      ) : null}

      <section>
        <SectionTitle sub="Coordinator override — assign or re-offer directly.">Applicants</SectionTitle>
        {applications.length === 0 ? (
          <Empty>No applications yet.</Empty>
        ) : (
          <div className="space-y-2">
            {applicants.map((a) => (
              <Card key={a.id}>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold">{a.name}</div>
                    <div className="text-xs text-muted">
                      {a.rating_count ? `${a.rating_avg.toFixed(1)}★ (${a.rating_count})` : "no ratings"} ·{" "}
                      {a.area ?? a.county ?? "—"} · {a.phone}
                    </div>
                  </div>
                  <StatusBadge status={a.status} />
                </div>
                {["applied", "offered"].includes(a.status) &&
                ["open", "offered"].includes(shift.status) ? (
                  <Form action={assignCaregiverAction} className="mt-2">
                    <input type="hidden" name="shiftId" value={shift.id} />
                    <input type="hidden" name="applicationId" value={a.id} />
                    <button className="btn btn-ghost w-full text-xs">Offer this shift</button>
                  </Form>
                ) : null}
              </Card>
            ))}
          </div>
        )}
      </section>

      <Card>
        <SectionTitle sub="Every shilling, from and to.">Ledger for this shift</SectionTitle>
        {entries.length === 0 ? (
          <Empty>No ledger entries yet — nothing has been paid.</Empty>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {entries.map((entry, index) => (
              <li key={`${entry.entry_id}-${index}`} className="flex items-center justify-between py-2">
                <div>
                  <div>{entry.account.replace("agent_wallet:", "agent wallet ")}</div>
                  <div className="text-xs text-muted">{entry.memo}</div>
                </div>
                <div className={entry.direction === "debit" ? "text-ink" : "text-muted"}>
                  {entry.direction} {ksh(entry.amount_cents)}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {["open", "offered", "awaiting_payment", "confirmed"].includes(shift.status) ? (
        <Card>
          <SectionTitle sub="Refunds are recorded as owed if the shift was already paid.">
            Cancel shift
          </SectionTitle>
          <Form action={coordinatorCancelShiftAction} className="flex gap-2">
            <input type="hidden" name="shiftId" value={shift.id} />
            <input name="reason" className="field" placeholder="Reason" required />
            <button className="btn btn-danger shrink-0">Cancel</button>
          </Form>
        </Card>
      ) : null}
    </div>
  );
}
