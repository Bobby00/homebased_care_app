import { Form } from "@/lib/link";
import Link from "@/lib/link";
import { notFound } from "@/lib/nav";
import {
  approveShiftAction,
  cancelShiftAction,
  payFromWalletAction,
  payNowAction,
  rateAction,
  selectApplicantAction,
  simulatePaymentAction,
} from "@/app/actions/client";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { Banner, Card, Empty, SectionTitle, StatusBadge, Stars } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getT, statusText } from "@/lib/i18n";
import { getShiftView, listApplicants, vitalsFlags } from "@/lib/shifts";
import { fmtDateTime, haversineMeters, hoursBetween, json, km, ksh, timeAgo } from "@/lib/utils";

export default async function ClientShiftPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireRole("client", "agent");
  const { lang, t } = await getT();
  const db = getDb();
  const view = await getShiftView(id);
  if (!view) notFound();
  const { shift, recipient, visit, payment, caregiver } = view;

  const allowed =
    shift.client_id === user.id || shift.posted_by === user.id || shift.agent_id === user.id;
  if (!allowed) notFound();

  const applicants = shift.status === "open" || shift.status === "offered"
    ? await listApplicants(db, shift.id)
    : [];
  const pendingPayment =
    sp.pay && payment && payment.id === sp.pay
      ? await db.first<{ id: string; amount_cents: number; phone: string | null; status: string; checkout_request_id: string | null }>(
          "SELECT id, amount_cents, phone, status, checkout_request_id FROM payments WHERE id = ?",
          [sp.pay],
        )
      : null;
  const skills = json<string[]>(shift.skills_required, []);
  const checklist = json<Record<string, boolean>>(visit?.checklist ?? "", {});
  const vitals = json<Record<string, number | null>>(visit?.vitals ?? "", {});
  const flags = vitalsFlags(vitals as never);
  const isAgent = user.roles.includes("agent");

  return (
    <div className="space-y-4">
      <Link href="/client" className="text-xs font-medium text-muted underline">
        ← Home
      </Link>

      {sp.error ? <Banner tone="danger">{sp.error}</Banner> : null}
      {sp.offered ? <Banner tone="info">Offer sent. The shift confirms when the caregiver accepts and you pay.</Banner> : null}
      {sp.settled === "success" ? <Banner tone="ok">Payment received. Shift confirmed.</Banner> : null}
      {sp.settled === "cancelled" ? <Banner tone="warn">Payment cancelled. The shift stays unpaid and will reopen.</Banner> : null}
      {sp.paid === "wallet" ? <Banner tone="ok">Paid from the agent wallet. Shift confirmed.</Banner> : null}
      {sp.approved ? <Banner tone="ok">Visit approved. Caregiver earnings are now payable.</Banner> : null}
      {sp.rated ? <Banner tone="ok">Thanks — your rating helps other families.</Banner> : null}
      {sp.cancelled ? (
        <Banner tone="warn">
          {sp.cancelled === "refund"
            ? "Shift cancelled. The held amount is recorded as a refund owed to you."
            : "Shift cancelled."}
        </Banner>
      ) : null}

      <Card>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold tracking-tight">
              {fmtDateTime(shift.start_at).replace(",", " ·")}
            </h1>
            <p className="text-sm text-muted">
              {hoursBetween(shift.start_at, shift.end_at).toFixed(1)}h · {recipient?.name} ·{" "}
              {shift.shift_type.replace(/_/g, " ")}
            </p>
          </div>
          <StatusBadge status={shift.status} label={statusText(lang, shift.status)} />
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          <div>
            <div className="label">Caregiver pay</div>
            <div>{ksh(shift.pay_cents)}</div>
          </div>
          <div>
            <div className="label">Service fee</div>
            <div>{ksh(shift.fee_cents)}</div>
          </div>
          <div>
            <div className="label">Total</div>
            <div className="font-semibold">{ksh(shift.total_cents)}</div>
          </div>
          <div>
            <div className="label">Caregiver</div>
            <div>{caregiver?.name ?? "—"}</div>
          </div>
        </div>
        <p className="mt-3 text-xs text-muted">📍 {shift.address}</p>
        {skills.length ? <p className="mt-1 text-xs text-muted">Skills: {skills.join(", ")}</p> : null}
      </Card>

      {shift.status === "awaiting_payment" ? (
        <Card className="border-warn/40">
          <SectionTitle sub={t("pay.confirmedGate")}>Payment</SectionTitle>
          {pendingPayment && pendingPayment.status === "pending" ? (
            <div className="space-y-3">
              <div className="rounded-xl bg-warn-wash px-3 py-2 text-sm text-warn">
                Simulated M-Pesa prompt sent to {pendingPayment.phone}. Amount{" "}
                {ksh(pendingPayment.amount_cents)}.
                <div className="mt-0.5 text-xs opacity-80">
                  This environment has no live Safaricom connection — settle the prompt below the way
                  the customer would on their handset.
                </div>
              </div>
              <div className="flex gap-2">
                <Form action={simulatePaymentAction} className="flex-1">
                  <input type="hidden" name="paymentId" value={pendingPayment.id} />
                  <input type="hidden" name="shiftId" value={shift.id} />
                  <input type="hidden" name="outcome" value="success" />
                  <button className="btn btn-primary w-full">Customer paid</button>
                </Form>
                <Form action={simulatePaymentAction}>
                  <input type="hidden" name="paymentId" value={pendingPayment.id} />
                  <input type="hidden" name="shiftId" value={shift.id} />
                  <input type="hidden" name="outcome" value="cancelled" />
                  <button className="btn btn-ghost">Cancel prompt</button>
                </Form>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-sm text-ink-soft">
                {caregiver?.name ?? "The caregiver"} accepted. Pay {ksh(shift.total_cents)} to
                confirm — if it is not paid, the shift reopens automatically.
              </p>
              <Form action={payNowAction}>
                <input type="hidden" name="shiftId" value={shift.id} />
                <button className="btn btn-primary w-full">Pay with M-Pesa</button>
              </Form>
              {isAgent ? (
                <Form action={payFromWalletAction}>
                  <input type="hidden" name="shiftId" value={shift.id} />
                  <button className="btn btn-ghost w-full">Pay from agent wallet</button>
                </Form>
              ) : null}
            </div>
          )}
        </Card>
      ) : null}

      {shift.status === "confirmed" ? (
        <Banner tone="ok">
          {ksh(shift.total_cents)} held for this shift.{payment?.receipt ? ` M-Pesa receipt ${payment.receipt}.` : ""} The
          caregiver is paid after you approve the visit.
        </Banner>
      ) : null}

      {(shift.status === "open" || shift.status === "offered") && (
        <section>
          <SectionTitle
            sub={
              shift.status === "offered"
                ? `Offer sent to ${caregiver?.name ?? "a caregiver"} · expires in about 2 hours`
                : "Select one caregiver — the others stay visible if the offer lapses."
            }
          >
            {t("shift.applicants")} ({applicants.length})
          </SectionTitle>
          {applicants.length === 0 ? (
            <Empty>No applications yet. Caregivers nearby are notified when a shift is posted.</Empty>
          ) : (
            <div className="space-y-3">
              {applicants.map((applicant) => {
                const distance =
                  shift.lat != null && shift.lng != null && applicant.lat != null && applicant.lng != null
                    ? haversineMeters(
                        { lat: shift.lat, lng: shift.lng },
                        { lat: applicant.lat, lng: applicant.lng },
                      )
                    : null;
                const skills = json<string[]>(applicant.skills, []);
                return (
                  <Card key={applicant.id}>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold">{applicant.name}</div>
                        <Stars value={applicant.rating_avg} count={applicant.rating_count} />
                        <div className="mt-1 text-xs text-muted">
                          {applicant.area ?? applicant.county ?? "—"}
                          {distance != null ? ` · ${km(distance)} away` : ""} · {ksh(applicant.hourly_rate_cents)}/h ask
                        </div>
                      </div>
                      <StatusBadge status={applicant.status} />
                    </div>
                    {skills.length ? (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {skills.slice(0, 5).map((skill) => (
                          <span key={skill} className="rounded-full border border-line bg-chip px-2 py-0.5 text-[11px]">
                            {skill}
                          </span>
                        ))}
                      </div>
                    ) : null}
                    {applicant.note ? (
                      <p className="mt-2 rounded-xl bg-canvas px-3 py-2 text-xs text-ink-soft">
                        “{applicant.note}”
                      </p>
                    ) : null}
                    {applicant.status === "applied" ? (
                      <Form action={selectApplicantAction} className="mt-3">
                        <input type="hidden" name="shiftId" value={shift.id} />
                        <input type="hidden" name="applicationId" value={applicant.id} />
                        <button className="btn btn-primary w-full">Choose {applicant.name.split(" ")[0]}</button>
                      </Form>
                    ) : null}
                  </Card>
                );
              })}
            </div>
          )}
        </section>
      )}

      {visit ? (
        <Card>
          <SectionTitle sub="Clock-in is geofenced and timestamped.">Visit record</SectionTitle>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <div className="label">Clocked in</div>
              <div>{fmtDateTime(visit.clock_in_at)}</div>
              <div className="text-xs text-muted">{timeAgo(visit.clock_in_at)}</div>
            </div>
            <div>
              <div className="label">Clocked out</div>
              <div>{visit.clock_out_at ? fmtDateTime(visit.clock_out_at) : "Still on shift"}</div>
            </div>
            <div>
              <div className="label">Location check</div>
              <div>
                {visit.clock_in_distance_m != null
                  ? `${km(visit.clock_in_distance_m)} from address`
                  : "No location shared"}
              </div>
            </div>
            <div>
              <div className="label">Flags</div>
              <div className="capitalize">{visit.clock_in_flag?.replace(/,/g, ", ") ?? "None"}</div>
            </div>
          </div>

          {flags.length ? (
            <div className="mt-3">
              <Banner tone="warn">Vitals out of range: {flags.join(", ")}.</Banner>
            </div>
          ) : null}

          {Object.keys(checklist).length ? (
            <div className="mt-3">
              <div className="label">Checklist</div>
              <ul className="mt-1 grid grid-cols-2 gap-1 text-xs">
                {Object.entries(checklist).map(([task, checked]) => (
                  <li key={task} className={checked ? "" : "text-muted"}>
                    {checked ? "✓" : "✗"} {task}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {visit.notes ? (
            <p className="mt-2 rounded-xl bg-canvas px-3 py-2 text-xs text-ink-soft">{visit.notes}</p>
          ) : null}

          {shift.status === "completed" ? (
            <Form action={approveShiftAction} className="mt-3">
              <input type="hidden" name="shiftId" value={shift.id} />
              <button className="btn btn-primary w-full">
                Approve visit and release {ksh(shift.pay_cents)}
              </button>
            </Form>
          ) : null}
          {visit.approved_at ? (
            <p className="mt-3 text-xs text-ok">
              {visit.auto_approved ? "Auto-approved" : "Approved"} on {fmtDateTime(visit.approved_at)}.
            </p>
          ) : null}
        </Card>
      ) : null}

      {["approved", "paid"].includes(shift.status) && caregiver ? (
        <Card>
          <SectionTitle sub="Two-way ratings keep the roster honest.">Rate your caregiver</SectionTitle>
          <Form action={rateAction} className="space-y-2">
            <input type="hidden" name="shiftId" value={shift.id} />
            <input type="hidden" name="rateeId" value={caregiver.id} />
            <div className="flex gap-2">
              {[1, 2, 3, 4, 5].map((stars) => (
                <label key={stars} className="flex-1">
                  <input type="radio" name="stars" value={stars} className="peer sr-only" defaultChecked={stars === 5} />
                  <span className="grid place-items-center rounded-lg border border-line py-1.5 text-sm peer-checked:border-warn peer-checked:bg-warn-wash">
                    {stars}★
                  </span>
                </label>
              ))}
            </div>
            <textarea name="comment" rows={2} className="field" placeholder="What went well? (optional)" />
            <button className="btn btn-ghost w-full">Submit rating</button>
          </Form>
        </Card>
      ) : null}

      {["open", "offered", "awaiting_payment", "confirmed"].includes(shift.status) ? (
        <Card>
          <SectionTitle sub="Held money is recorded as a refund owed if already paid.">Cancel this shift</SectionTitle>
          <Form action={cancelShiftAction} className="space-y-2">
            <input type="hidden" name="shiftId" value={shift.id} />
            <input name="reason" className="field" placeholder="Reason (shared with the caregiver)" required />
            <ConfirmSubmit message="Cancel this shift?" className="btn btn-danger w-full">
              Cancel shift
            </ConfirmSubmit>
          </Form>
        </Card>
      ) : null}
    </div>
  );
}
