import { Form } from "@/lib/link";
import Link from "@/lib/link";
import { acceptOfferAction, declineOfferAction, wellbeingCheckIn } from "@/app/actions/caregiver";
import { ClockInButton } from "@/components/ClockInButton";
import { ShiftCard } from "@/components/ShiftCard";
import { Banner, Card, Empty, SectionTitle, Stat, StatusBadge } from "@/components/ui";
import { clockInAction } from "@/app/actions/caregiver";
import { getDb } from "@/lib/db";
import { complianceStatus } from "@/lib/documents";
import { getT, statusText } from "@/lib/i18n";
import { wellbeingThisWeek } from "@/lib/safety";
import { requireRole } from "@/lib/auth";
import {
  caregiverEarnings,
  caregiverOpenShifts,
  caregiverUpcoming,
  openOffers,
} from "@/lib/shifts";
import { fmtDateTime, hoursBetween, ksh } from "@/lib/utils";

export default async function CaregiverHome({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const user = await requireRole("caregiver");
  const { lang, t } = await getT();
  const db = getDb();

  const profile = await db.first<{
    status: string;
    rating_avg: number;
    rating_count: number;
    skills: string;
    county: string | null;
    area: string | null;
  }>("SELECT status, rating_avg, rating_count, skills, county, area FROM caregiver_profiles WHERE user_id = ?", [
    user.id,
  ]);

  const compliance = await complianceStatus(user);
  const offers = await openOffers(user.id);
  const upcoming = await caregiverUpcoming(user.id);
  const earnings = await caregiverEarnings(user.id);
  const open = await caregiverOpenShifts(user.id);
  const checkedIn = await wellbeingThisWeek(user.id);

  const next = upcoming[0];
  const canClockIn =
    next &&
    next.status === "confirmed" &&
    Date.now() >= new Date(next.start_at).getTime() - 30 * 60_000 &&
    Date.now() <= new Date(next.end_at).getTime();

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">
          {t("caregiver.dashboard")}, {user.name.split(" ")[0]}
        </h1>
        <p className="text-sm text-muted">
          {profile?.area ? `${profile.area}${profile.county ? `, ${profile.county}` : ""} · ` : ""}
          {profile?.status === "active" ? "Approved caregiver" : "Application under review"}
        </p>
      </div>

      {sp.accepted ? (
        <Banner tone="info">
          Offer accepted. The shift confirms as soon as the client pays — you will get an SMS.
        </Banner>
      ) : null}
      {sp.error ? <Banner tone="danger">{sp.error}</Banner> : null}
      {sp.checkin ? <Banner tone="ok">Check-in saved. Thank you for telling us.</Banner> : null}

      {profile?.status !== "active" ? (
        <Banner tone="warn">
          {profile?.status === "rejected"
            ? "Your application was not approved. Contact your coordinator."
            : "Your profile is not active yet — a coordinator is reviewing your documents."}{" "}
          <Link href="/caregiver/profile" className="underline">
            See what is missing
          </Link>
        </Banner>
      ) : null}

      {offers.length > 0 ? (
        <section>
          <SectionTitle sub="Confirm within the offer window or the shift reopens.">
            Shift offers ({offers.length})
          </SectionTitle>
          <div className="space-y-3">
            {offers.map((offer) => (
              <Card key={offer.id} className="border-brand/30 bg-brand-wash/40">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold">{fmtDateTime(offer.start_at)}</div>
                    <div className="text-xs text-muted">
                      {offer.recipient_name} · {offer.address}
                    </div>
                    <div className="mt-1 text-sm font-semibold text-brand-deep">
                      {ksh(offer.pay_cents)}
                    </div>
                  </div>
                  <StatusBadge status="offered" label={statusText(lang, "offered")} />
                </div>
                <div className="mt-3 flex gap-2">
                  <Form action={acceptOfferAction} className="flex-1">
                    <input type="hidden" name="applicationId" value={offer.id} />
                    <button className="btn btn-primary w-full">{t("common.accept")}</button>
                  </Form>
                  <Form action={declineOfferAction}>
                    <input type="hidden" name="applicationId" value={offer.id} />
                    <button className="btn btn-ghost">{t("common.decline")}</button>
                  </Form>
                </div>
              </Card>
            ))}
          </div>
        </section>
      ) : null}

      {next ? (
        <section>
          <SectionTitle action={<Link href="/caregiver/shifts" className="text-xs font-semibold text-brand-deep underline">All shifts</Link>}>
            Next shift
          </SectionTitle>
          <Card>
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-sm font-semibold">{fmtDateTime(next.start_at)}</div>
                <div className="text-xs text-muted">
                  {next.recipient_name} · {next.address}
                </div>
              </div>
              <StatusBadge status={next.status} label={statusText(lang, next.status)} />
            </div>
            <div className="mt-3 rounded-xl bg-canvas px-3 py-2 text-xs text-ink-soft">
              {hoursBetween(next.start_at, next.end_at).toFixed(0)}h · {ksh(next.pay_cents)} ·{" "}
              {next.status === "confirmed"
                ? "Paid and confirmed"
                : next.status === "awaiting_payment"
                  ? "Waiting for the client to pay"
                  : "Offer pending"}
            </div>
            <div className="mt-3">
              {next.status === "in_progress" ? (
                <Link href={`/caregiver/visit/${next.id}`} className="btn btn-primary w-full">
                  Open visit
                </Link>
              ) : canClockIn ? (
                <ClockInButton action={clockInAction} shiftId={next.id} />
              ) : (
                <p className="text-xs text-muted">
                  You can clock in from 30 minutes before {fmtDateTime(next.start_at).split(", ").pop()}.
                </p>
              )}
            </div>
          </Card>
        </section>
      ) : null}

      <section>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Stat label="Payable" value={ksh(earnings.payable)} tone="brand" note="Approved, awaiting payout" />
          <Stat label="Paid to you" value={ksh(earnings.paid)} />
          <Stat
            label="Rating"
            value={profile?.rating_count ? `${profile.rating_avg.toFixed(1)} ★` : "—"}
            note={profile?.rating_count ? `${profile.rating_count} ratings` : "No ratings yet"}
          />
        </div>
      </section>

      {!checkedIn ? (
        <section>
          <SectionTitle sub={t("caregiver.checkinNote")}>{t("caregiver.checkin")}</SectionTitle>
          <Card>
            <Form action={wellbeingCheckIn} className="space-y-3">
              <div className="flex gap-2">
                {[1, 2, 3, 4, 5].map((score) => (
                  <label key={score} className="flex-1 cursor-pointer">
                    <input type="radio" name="score" value={score} className="peer sr-only" required />
                    <span className="grid place-items-center rounded-xl border border-line py-2 text-sm font-semibold peer-checked:border-brand peer-checked:bg-brand-wash">
                      {["😖", "😔", "😐", "🙂", "😄"][score - 1]}
                    </span>
                  </label>
                ))}
              </div>
              <textarea
                name="comment"
                rows={2}
                className="field"
                placeholder="Anything you want the coordinator to know? (optional)"
              />
              <button className="btn btn-primary w-full">Submit check-in</button>
            </Form>
          </Card>
        </section>
      ) : null}

      <section>
        <SectionTitle
          sub={
            open.length === 0
              ? t("shift.noOpen")
              : `${open.length} shift${open.length === 1 ? "" : "s"} open near your area`
          }
          action={
            <Link href="/caregiver/shifts" className="text-xs font-semibold text-brand-deep underline">
              See all
            </Link>
          }
        >
          {t("shift.openShifts")}
        </SectionTitle>
        {open.length === 0 ? (
          <Empty>No open shifts right now. We will SMS you when one matches.</Empty>
        ) : (
          <div className="space-y-2">
            {open.slice(0, 3).map((shift) => (
              <ShiftCard
                key={shift.id}
                shift={shift}
                href={`/caregiver/shifts/${shift.id}`}
                showStatus={false}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
