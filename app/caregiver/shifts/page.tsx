import { ShiftCard } from "@/components/ShiftCard";
import { Banner, Empty, SectionTitle } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { caregiverOpenShifts } from "@/lib/shifts";

export default async function BrowseShifts({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const user = await requireRole("caregiver");
  const { t } = await getT();
  const shifts = await caregiverOpenShifts(user.id);

  return (
    <div className="space-y-4">
      <SectionTitle sub={`${shifts.length} shifts open near your area`}>{t("shift.openShifts")}</SectionTitle>

      {sp.withdrawn ? <Banner tone="info">Application withdrawn.</Banner> : null}
      {sp.error ? <Banner tone="danger">{sp.error}</Banner> : null}

      {shifts.length === 0 ? (
        <Empty>No open shifts match your profile right now. We will notify you when one appears.</Empty>
      ) : (
        <div className="space-y-3">
          {shifts.map((shift) => (
            <ShiftCard
              key={shift.id}
              shift={shift}
              href={`/caregiver/shifts/${shift.id}`}
              footer={
                <span className="text-xs font-semibold text-brand-deep">
                  {shift.applied > 0 ? t("common.applied") : `${t("common.view")} →`}
                </span>
              }
            />
          ))}
        </div>
      )}
    </div>
  );
}
