import { Form } from "@/lib/link";
import Link from "@/lib/link";
import { notFound } from "@/lib/nav";
import {
  clockInAction,
  clockOutAction,
  reportIncidentAction,
  sosAction,
} from "@/app/actions/caregiver";
import { ClockInButton } from "@/components/ClockInButton";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { Banner, Card, SectionTitle, StatusBadge } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { INCIDENT_TYPES } from "@/lib/safety";
import { getOrg } from "@/lib/rules";
import { getShiftView, vitalsFlags } from "@/lib/shifts";
import { getDb } from "@/lib/db";
import { fmtDateTime, hours, json, km, timeAgo } from "@/lib/utils";

const VITAL_FIELDS = [
  { name: "bp_systolic", label: "BP systolic", placeholder: "120" },
  { name: "bp_diastolic", label: "BP diastolic", placeholder: "80" },
  { name: "rbs", label: "Blood sugar (mmol/L)", placeholder: "5.5" },
  { name: "spo2", label: "SpO₂ (%)", placeholder: "97" },
  { name: "temp", label: "Temp (°C)", placeholder: "36.8" },
  { name: "pulse", label: "Pulse (bpm)", placeholder: "72" },
];

export default async function VisitPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireRole("caregiver");
  const db = getDb();
  const view = await getShiftView(id);
  if (!view) notFound();
  const { shift, visit, recipient } = view;
  if (shift.assigned_caregiver_id !== user.id) notFound();

  const org = await getOrg(db);
  const tasks = json<{ tasks: string[] }>(recipient?.care_plan ?? "", { tasks: [] }).tasks;
  const checklist = json<Record<string, boolean>>(visit?.checklist ?? "", {});
  const vitals = json<Record<string, number | null>>(visit?.vitals ?? "", {});
  const flagged = vitalsFlags(vitals as never);
  const done = Boolean(visit?.clock_out_at);

  return (
    <div className="space-y-4">
      <Link href="/caregiver" className="text-xs font-medium text-muted underline">
        ← Home
      </Link>

      {sp.error ? <Banner tone="danger">{sp.error}</Banner> : null}
      {sp.in ? <Banner tone="ok">Clocked in. Have a calm shift.</Banner> : null}
      {sp.done ? (
        <Banner tone="info">
          Visit submitted. The client has {org.auto_approve_hours}h to approve, after which it
          auto-approves and your pay is released.
        </Banner>
      ) : null}
      {sp.sos ? (
        <Banner tone="danger">
          SOS sent. Your coordinator has your live location and is being alerted now.
        </Banner>
      ) : null}
      {sp.reported ? <Banner tone="ok">Report received confidentially.</Banner> : null}

      <Card>
        <div className="flex items-start justify-between gap-2">
          <div>
            <h1 className="text-lg font-semibold">{recipient?.name}</h1>
            <p className="text-xs text-muted">
              {fmtDateTime(shift.start_at)} · {shift.address}
            </p>
          </div>
          <StatusBadge status={shift.status} />
        </div>
        {recipient?.emergency_name ? (
          <p className="mt-2 text-xs text-ink-soft">
            Emergency: {recipient.emergency_name} · {recipient.emergency_phone}
          </p>
        ) : null}
        {recipient?.conditions ? (
          <p className="mt-1 text-xs text-muted">Conditions: {recipient.conditions}</p>
        ) : null}
      </Card>

      {!visit ? (
        <Card>
          <SectionTitle sub="Your time and location are recorded for the coordinator.">
            Start the visit
          </SectionTitle>
          <ClockInButton action={clockInAction} shiftId={shift.id} />
          {shift.status !== "confirmed" ? (
            <Banner tone="warn">
              This shift is not paid and confirmed yet. You cannot clock in until it is.
            </Banner>
          ) : null}
        </Card>
      ) : null}

      {visit && !done ? (
        <>
          <Card>
            <div className="flex items-center justify-between text-sm">
              <div>
                <div className="font-semibold">Clocked in</div>
                <div className="text-xs text-muted">
                  {fmtDateTime(visit.clock_in_at)} · {timeAgo(visit.clock_in_at)}
                </div>
              </div>
              {visit.clock_in_distance_m != null ? (
                <div className="text-right text-xs text-muted">
                  {km(visit.clock_in_distance_m)} from address
                </div>
              ) : null}
            </div>
            {visit.clock_in_flag ? (
              <div className="mt-2">
                <Banner tone="warn">
                  Flagged: {visit.clock_in_flag.replace(/,/g, ", ")} — the coordinator can see this.
                </Banner>
              </div>
            ) : null}
          </Card>

          <Form action={clockOutAction} className="space-y-4">
            <input type="hidden" name="shiftId" value={shift.id} />

            <Card>
              <SectionTitle sub="Tick what you did during the visit">Visit checklist</SectionTitle>
              <div className="space-y-2">
                {tasks.map((task, index) => (
                  <label key={task} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      name="task"
                      value={String(index)}
                      defaultChecked={checklist[task]}
                      className="h-4 w-4 accent-[#0f766e]"
                    />
                    <input type="hidden" name="tasklabel" value={task} />
                    {task}
                  </label>
                ))}
              </div>
            </Card>

            <Card>
              <SectionTitle sub="Leave blank anything you did not measure">Vitals</SectionTitle>
              <div className="grid grid-cols-2 gap-3">
                {VITAL_FIELDS.map((field) => (
                  <label key={field.name} className="block">
                    <span className="label">{field.label}</span>
                    <input
                      name={field.name}
                      type="number"
                      step="0.1"
                      inputMode="decimal"
                      placeholder={field.placeholder}
                      defaultValue={vitals[field.name] ?? ""}
                      className="field"
                    />
                  </label>
                ))}
              </div>
            </Card>

            <Card>
              <SectionTitle sub="Anything the family should know">Visit notes</SectionTitle>
              <textarea
                name="notes"
                rows={4}
                defaultValue={visit.notes ?? ""}
                className="field"
                placeholder="Ate well, walked to the garden, mild knee pain reported."
              />
            </Card>

            <button className="btn btn-primary w-full">Submit visit and clock out</button>
          </Form>

          <Card className="border-danger/30">
            <SectionTitle sub="Shares your live location with your coordinator immediately.">
              Emergency
            </SectionTitle>
            <Form action={sosAction} className="space-y-2">
              <input type="hidden" name="shiftId" value={shift.id} />
              <input type="hidden" name="details" value="SOS triggered from an active shift." />
              <ConfirmSubmit message="Send SOS to your coordinator now?" className="btn btn-danger w-full">
                🆘 Send SOS
              </ConfirmSubmit>
            </Form>

            <details className="mt-3">
              <summary className="cursor-pointer text-xs font-semibold text-ink-soft">
                Report an incident confidentially
              </summary>
              <Form action={reportIncidentAction} className="mt-3 space-y-2">
                <input type="hidden" name="shiftId" value={shift.id} />
                <input type="hidden" name="back" value={`/caregiver/visit/${shift.id}`} />
                <select name="type" className="field" defaultValue="harassment">
                  {INCIDENT_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
                <textarea
                  name="details"
                  rows={3}
                  required
                  className="field"
                  placeholder="What happened?"
                />
                <label className="flex items-center gap-2 text-xs text-ink-soft">
                  <input type="checkbox" name="severity" value="urgent" className="h-4 w-4" />
                  Urgent — I am not safe
                </label>
                <button className="btn btn-ghost w-full">Send confidential report</button>
              </Form>
            </details>
          </Card>
        </>
      ) : null}

      {visit && done ? (
        <>
          <Card>
            <SectionTitle sub="Submitted visit record">Visit summary</SectionTitle>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="label">Clocked in</dt>
                <dd>{fmtDateTime(visit.clock_in_at)}</dd>
              </div>
              <div>
                <dt className="label">Clocked out</dt>
                <dd>{visit.clock_out_at ? fmtDateTime(visit.clock_out_at) : "—"}</dd>
              </div>
              <div>
                <dt className="label">Total time</dt>
                <dd>
                  {visit.clock_out_at
                    ? hours(
                        Math.round(
                          (new Date(visit.clock_out_at).getTime() -
                            new Date(visit.clock_in_at).getTime()) /
                            60_000,
                        ),
                      )
                    : "—"}
                </dd>
              </div>
              <div>
                <dt className="label">Approval</dt>
                <dd>
                  {visit.approved_at
                    ? `${visit.auto_approved ? "Auto-approved" : "Approved"} · ${fmtDateTime(visit.approved_at)}`
                    : "Waiting for client"}
                </dd>
              </div>
            </dl>
            {flagged.length > 0 ? (
              <div className="mt-3">
                <Banner tone="warn">
                  Out-of-range vitals were sent to the coordinator: {flagged.join(", ")}.
                </Banner>
              </div>
            ) : null}
          </Card>

          <Card>
            <SectionTitle>Checklist</SectionTitle>
            <ul className="space-y-1 text-sm">
              {Object.entries(checklist).map(([task, checked]) => (
                <li key={task} className="flex items-center gap-2">
                  <span className={checked ? "text-ok" : "text-muted"}>{checked ? "✓" : "✗"}</span>
                  <span className={checked ? "" : "text-muted"}>{task}</span>
                </li>
              ))}
            </ul>
            {visit.notes ? (
              <p className="mt-3 rounded-xl bg-canvas px-3 py-2 text-sm text-ink-soft">{visit.notes}</p>
            ) : null}
          </Card>

          <Card className="border-danger/30">
            <Form action={sosAction}>
              <input type="hidden" name="shiftId" value={shift.id} />
              <input type="hidden" name="details" value="SOS triggered after the visit." />
              <ConfirmSubmit message="Send SOS to your coordinator now?" className="btn btn-danger w-full">
                🆘 Send SOS
              </ConfirmSubmit>
            </Form>
          </Card>
        </>
      ) : null}
    </div>
  );
}
