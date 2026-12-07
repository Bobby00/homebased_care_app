import { Form } from "@/lib/link";
import {
  saveCaregiverProfile,
  signAgreement,
  uploadDocument,
} from "@/app/actions/caregiver";
import { Banner, Card, Field, SectionTitle, Stat, StatusBadge } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { CAREGIVER_DOCS, complianceStatus, docLabel, documentsFor } from "@/lib/documents";
import { fromCents, json } from "@/lib/utils";

const SKILL_OPTIONS = [
  "Elderly care",
  "Dementia",
  "Post-surgery",
  "Palliative",
  "Child / special needs",
  "Physiotherapy support",
];
const LANGUAGE_OPTIONS = ["English", "Kiswahili", "Kikuyu", "Luo", "Kalenjin"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default async function CaregiverProfile({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const user = await requireRole("caregiver");
  const db = getDb();
  const p = await db.first<{
    gender: string | null;
    bio: string | null;
    skills: string;
    languages: string;
    county: string | null;
    area: string | null;
    lat: number | null;
    lng: number | null;
    hourly_rate_cents: number;
    status: string;
    rating_avg: number;
    rating_count: number;
    agreement_signed_at: string | null;
    available_days: string;
    available_from: string | null;
    available_to: string | null;
    rejection_reason: string | null;
  }>("SELECT * FROM caregiver_profiles WHERE user_id = ?", [user.id]);

  const docs = await documentsFor(user.id);
  const compliance = await complianceStatus(user);
  const skills = json<string[]>(p?.skills ?? "", []);
  const languages = json<string[]>(p?.languages ?? "", ["English"]);
  const days = json<number[]>(p?.available_days ?? "", []);

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Your profile</h1>
          <p className="text-sm text-muted">
            Completing this unlocks shift matching. Coordinates are used for distance and geofencing.
          </p>
        </div>
        <StatusBadge status={p?.status ?? "pending"} />
      </div>

      {sp.saved ? <Banner tone="ok">Profile saved.</Banner> : null}
      {sp.uploaded ? <Banner tone="ok">Document uploaded — a coordinator will review it.</Banner> : null}
      {sp.signed ? <Banner tone="ok">Agreement signed.</Banner> : null}
      {sp.error ? <Banner tone="danger">{sp.error}</Banner> : null}
      {p?.status === "rejected" && p.rejection_reason ? (
        <Banner tone="danger">Rejected: {p.rejection_reason}</Banner>
      ) : null}

      <div className="grid grid-cols-3 gap-2">
        <Stat label="Rating" value={p?.rating_count ? `${p.rating_avg.toFixed(1)} ★` : "—"} note={`${p?.rating_count ?? 0} ratings`} />
        <Stat label="Documents" value={`${compliance.missing.length ? "Incomplete" : "Verified"}`} tone={compliance.missing.length ? "warn" : "brand"} />
        <Stat label="Rate" value={`KSh ${fromCents(p?.hourly_rate_cents ?? 0)}`} note="per hour" />
      </div>

      {compliance.missing.length > 0 ? (
        <Banner tone="warn">
          Missing documents: {compliance.missing.join(", ")}. You cannot be approved or take shifts
          until these are uploaded and reviewed.
        </Banner>
      ) : null}
      {compliance.expiring.length > 0 ? (
        <Banner tone="warn">Expiring within 30 days: {compliance.expiring.join(", ")}.</Banner>
      ) : null}
      {compliance.expired.length > 0 ? (
        <Banner tone="danger">
          Expired: {compliance.expired.join(", ")}. You have been paused from new shifts.
        </Banner>
      ) : null}

      <Card>
        <SectionTitle sub="Shown to clients when you apply">About you</SectionTitle>
        <Form action={saveCaregiverProfile} className="space-y-3">
          <Field label="Full name">
            <input name="name" className="field" defaultValue={user.name} required />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Gender">
              <select name="gender" className="field" defaultValue={p?.gender ?? ""}>
                <option value="">Prefer not to say</option>
                <option value="female">Female</option>
                <option value="male">Male</option>
              </select>
            </Field>
            <Field label="Hourly rate (KSh)">
              <input
                name="rate"
                type="number"
                min="0"
                step="10"
                className="field"
                defaultValue={fromCents(p?.hourly_rate_cents ?? 0)}
              />
            </Field>
          </div>
          <Field label="Short bio">
            <textarea name="bio" rows={3} className="field" defaultValue={p?.bio ?? ""} />
          </Field>

          <div>
            <span className="label">Skills</span>
            <div className="grid grid-cols-2 gap-1.5">
              {SKILL_OPTIONS.map((skill) => (
                <label key={skill} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="skills"
                    value={skill}
                    defaultChecked={skills.includes(skill)}
                    className="h-4 w-4 accent-[#0f766e]"
                  />
                  {skill}
                </label>
              ))}
            </div>
          </div>

          <div>
            <span className="label">Languages</span>
            <div className="flex flex-wrap gap-3">
              {LANGUAGE_OPTIONS.map((language) => (
                <label key={language} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="languages"
                    value={language}
                    defaultChecked={languages.includes(language)}
                    className="h-4 w-4 accent-[#0f766e]"
                  />
                  {language}
                </label>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="County">
              <input name="county" className="field" defaultValue={p?.county ?? ""} placeholder="Nairobi" />
            </Field>
            <Field label="Area / estate">
              <input name="area" className="field" defaultValue={p?.area ?? ""} placeholder="Kileleshwa" />
            </Field>
            <Field label="Latitude" hint="Optional — improves distance matching">
              <input name="lat" type="number" step="any" className="field" defaultValue={p?.lat ?? ""} />
            </Field>
            <Field label="Longitude">
              <input name="lng" type="number" step="any" className="field" defaultValue={p?.lng ?? ""} />
            </Field>
          </div>

          <div>
            <span className="label">Available days</span>
            <div className="flex flex-wrap gap-2">
              {DAYS.map((day, index) => (
                <label key={day} className="flex items-center gap-1.5 rounded-lg border border-line px-2 py-1 text-xs">
                  <input
                    type="checkbox"
                    name="days"
                    value={index}
                    defaultChecked={days.includes(index)}
                    className="h-3.5 w-3.5 accent-[#0f766e]"
                  />
                  {day}
                </label>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Available from">
              <input name="available_from" type="time" className="field" defaultValue={p?.available_from ?? "08:00"} />
            </Field>
            <Field label="Available to">
              <input name="available_to" type="time" className="field" defaultValue={p?.available_to ?? "18:00"} />
            </Field>
          </div>

          <button className="btn btn-primary w-full">Save profile</button>
        </Form>
      </Card>

      <Card>
        <SectionTitle sub="JPG, PNG or PDF under 700KB. A coordinator reviews each one.">
          Documents
        </SectionTitle>
        <ul className="divide-y divide-line">
          {CAREGIVER_DOCS.map((req) => {
            const mine = docs.find((d) => d.type === req.type);
            return (
              <li key={req.type} className="py-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-medium">
                      {req.label}
                      {req.required ? <span className="text-danger"> *</span> : null}
                    </div>
                    <div className="text-xs text-muted">
                      {mine
                        ? `${mine.file_name ?? "uploaded"} · ${mine.expires_at ? `expires ${mine.expires_at.slice(0, 10)}` : "no expiry"}`
                        : "Not uploaded"}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {mine ? <StatusBadge status={mine.status} /> : null}
                    {mine?.mime ? (
                      <a
                        href={`/api/documents/${mine.id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs underline text-muted"
                      >
                        View
                      </a>
                    ) : null}
                  </div>
                </div>
                {mine?.review_note ? (
                  <p
                    className={`mt-1 text-xs ${mine.status === "rejected" ? "text-danger" : "text-muted"}`}
                  >
                    {mine.review_note}
                  </p>
                ) : null}
                {/* Stacked: the file picker's intrinsic width overflows a phone
                    when it shares a row with the date and button. */}
                <Form action={uploadDocument} className="mt-2 space-y-2">
                  <input type="hidden" name="type" value={req.type} />
                  <input
                    type="file"
                    name="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    required
                    className="block w-full max-w-full text-xs"
                  />
                  <div className="flex items-center gap-2">
                    <input
                      type="date"
                      name="expires_at"
                      className="field min-w-0 flex-1 text-xs"
                      aria-label={`${docLabel(req.type)} expiry`}
                    />
                    <button className="btn btn-ghost shrink-0 text-xs">Upload</button>
                  </div>
                </Form>
              </li>
            );
          })}
        </ul>
      </Card>

      <Card>
        <SectionTitle sub="Code of conduct, safeguarding and payment terms.">Agreement</SectionTitle>
        {p?.agreement_signed_at ? (
          <p className="text-sm text-ok">Signed {p.agreement_signed_at.slice(0, 10)}</p>
        ) : (
          <Form action={signAgreement}>
            <p className="mb-3 text-sm text-ink-soft">
              By signing you accept the caregiver code of conduct, the zero-tolerance policy on abuse
              and harassment, and the shift and payment rules.
            </p>
            <button className="btn btn-primary w-full">Sign agreement</button>
          </Form>
        )}
      </Card>
    </div>
  );
}
