import { Form } from "@/lib/link";
import Link from "@/lib/link";
import { notFound } from "@/lib/nav";
import { applyForShift, withdrawApplicationAction } from "@/app/actions/caregiver";
import { Banner, Card, SectionTitle, StatusBadge, Stars } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getT, statusText } from "@/lib/i18n";
import { scheduleConflicts, blocking } from "@/lib/rules";
import { getShiftView } from "@/lib/shifts";
import { fmtDateTime, hoursBetween, json, ksh, km } from "@/lib/utils";

export default async function ShiftDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireRole("caregiver");
  const { lang, t } = await getT();
  const db = getDb();
  const view = await getShiftView(id);
  if (!view) notFound();

  const { shift, recipient, client, caregiver } = view;
  const mine = view.applications.find((a) => a.caregiver_id === user.id);
  const conflicts = await scheduleConflicts(db, {
    caregiverId: user.id,
    startAt: shift.start_at,
    endAt: shift.end_at,
    excludeShiftId: shift.id,
  });
  const blocks = blocking(conflicts);
  const skills = json<string[]>(shift.skills_required, []);
  const tasks = json<{ tasks: string[] }>(recipient?.care_plan ?? "", { tasks: [] }).tasks;
  const me = await db.first<{ lat: number | null; lng: number | null }>(
    "SELECT lat, lng FROM caregiver_profiles WHERE user_id = ?",
    [user.id],
  );
  const distance =
    me?.lat != null && me?.lng != null && shift.lat != null && shift.lng != null
      ? km(
          Math.round(
            Math.hypot((me.lat - shift.lat) * 111_000, (me.lng - shift.lng) * 108_000),
          ),
        )
      : null;

  return (
    <div className="space-y-4">
      <Link href="/caregiver/shifts" className="text-xs font-medium text-muted underline">
        ← {t("shift.openShifts")}
      </Link>

      {sp.applied ? <Banner tone="ok">Application sent. You will hear back shortly.</Banner> : null}
      {sp.error ? <Banner tone="danger">{sp.error}</Banner> : null}

      <Card>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold tracking-tight">
              {fmtDateTime(shift.start_at)}
            </h1>
            <p className="text-sm text-muted">
              {hoursBetween(shift.start_at, shift.end_at).toFixed(1)}h · {shift.shift_type.replace(/_/g, " ")} ·{" "}
              {ksh(shift.pay_cents)}
            </p>
          </div>
          <StatusBadge status={shift.status} label={statusText(lang, shift.status)} />
        </div>

        <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
          <div>
            <dt className="label">Care recipient</dt>
            <dd>{recipient?.name ?? "—"}{recipient?.age ? `, ${recipient.age}` : ""}</dd>
          </div>
          <div>
            <dt className="label">Location</dt>
            <dd>{shift.area ?? shift.address}{distance ? ` · ${distance}` : ""}</dd>
          </div>
          <div className="col-span-2">
            <dt className="label">Address</dt>
            <dd>{shift.address}</dd>
          </div>
          {recipient?.conditions ? (
            <div className="col-span-2">
              <dt className="label">Conditions</dt>
              <dd>{recipient.conditions}</dd>
            </div>
          ) : null}
          {skills.length ? (
            <div className="col-span-2">
              <dt className="label">{t("shift.skills")}</dt>
              <dd className="flex flex-wrap gap-1">
                {skills.map((s) => (
                  <span key={s} className="rounded-full border border-line bg-chip px-2 py-0.5 text-xs">
                    {s}
                  </span>
                ))}
              </dd>
            </div>
          ) : null}
          {shift.notes ? (
            <div className="col-span-2">
              <dt className="label">{t("shift.notes")}</dt>
              <dd className="text-ink-soft">{shift.notes}</dd>
            </div>
          ) : null}
          <div>
            <dt className="label">Meals</dt>
            <dd>{shift.meals_provided ? "Provided by client" : "Not stated"}</dd>
          </div>
          <div>
            <dt className="label">Gender preference</dt>
            <dd className="capitalize">{shift.gender_preference}</dd>
          </div>
          {shift.sleep_arrangement ? (
            <div className="col-span-2">
              <dt className="label">Sleep arrangement</dt>
              <dd>
                {shift.sleep_arrangement}
                {shift.sleep_break_min ? ` · ${shift.sleep_break_min} min break` : ""}
              </dd>
            </div>
          ) : null}
        </dl>
      </Card>

      {tasks.length > 0 ? (
        <Card>
          <SectionTitle sub="What the visit covers">Care plan</SectionTitle>
          <ul className="grid gap-1 text-sm text-ink-soft sm:grid-cols-2">
            {tasks.map((task) => (
              <li key={task}>· {task}</li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card>
        <SectionTitle sub="Contact details are shared once the shift is confirmed">Client</SectionTitle>
        <div className="flex items-center justify-between">
          <div className="text-sm">{client?.name}</div>
          {caregiver ? <Stars value={0} /> : null}
        </div>
      </Card>

      {blocks.length > 0 ? (
        <Banner tone="warn">
          You cannot take this shift: {blocks.map((b) => b.message).join(" ")}
        </Banner>
      ) : null}
      {conflicts.some((c) => c.severity === "warn") ? (
        <Banner tone="info">{conflicts.find((c) => c.severity === "warn")?.message}</Banner>
      ) : null}

      {mine ? (
        <Card>
          <div className="flex items-center justify-between">
            <div className="text-sm font-semibold capitalize">Your application: {mine.status}</div>
            <StatusBadge status={mine.status} />
          </div>
          {mine.status === "applied" ? (
            <Form action={withdrawApplicationAction} className="mt-3">
              <input type="hidden" name="applicationId" value={mine.id} />
              <button className="btn btn-ghost w-full">Withdraw application</button>
            </Form>
          ) : null}
        </Card>
      ) : shift.status === "open" && shift.posted_by !== user.id ? (
        <Card>
          <Form action={applyForShift} className="space-y-3">
            <input type="hidden" name="shiftId" value={shift.id} />
            <label className="block">
              <span className="label">Note to the client (optional)</span>
              <textarea
                name="note"
                rows={3}
                className="field"
                placeholder="I have 4 years of dementia care experience and live 2 km away."
              />
            </label>
            <button className="btn btn-primary w-full" disabled={blocks.length > 0}>
              {t("common.apply")} — {ksh(shift.pay_cents)}
            </button>
          </Form>
        </Card>
      ) : null}
    </div>
  );
}
