import { Form } from "@/lib/link";
import Link from "@/lib/link";
import { postShiftAction } from "@/app/actions/client";
import { Banner, Card, Empty, Field, SectionTitle } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getOrg } from "@/lib/rules";
import { pct } from "@/lib/utils";

const SKILLS = [
  "Elderly care",
  "Dementia",
  "Post-surgery",
  "Palliative",
  "Child / special needs",
  "Night care",
];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default async function NewShiftPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const user = await requireRole("client", "agent");
  const db = getDb();
  const org = await getOrg(db);
  const recipients = await db.all<{ id: string; name: string; address: string }>(
    "SELECT id, name, address FROM care_recipients WHERE client_id = ? OR agent_id = ? ORDER BY created_at DESC",
    [user.id, user.id],
  );

  const today = new Date().toISOString().slice(0, 10);

  if (recipients.length === 0) {
    return (
      <div className="space-y-4">
        <SectionTitle>Post a shift</SectionTitle>
        <Empty>
          Add a care recipient first — the shift is posted against their address and care plan.{" "}
          <Link href="/client/recipients" className="underline">
            Add a care recipient
          </Link>
        </Empty>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <SectionTitle sub={`Caregiver pay plus a ${pct(org.fee_bps)} service fee, collected before the shift is confirmed.`}>
        Post a shift
      </SectionTitle>
      {sp.error ? <Banner tone="danger">{sp.error}</Banner> : null}

      <Form action={postShiftAction} className="space-y-4">
        <Card>
          <SectionTitle>What and when</SectionTitle>
          <div className="space-y-3">
            <Field label="Care recipient">
              <select name="recipientId" className="field" required>
                {recipients.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} — {r.address}
                  </option>
                ))}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Shift type">
                <select name="shift_type" className="field" defaultValue="day">
                  <option value="hourly">Hourly</option>
                  <option value="day">Day shift</option>
                  <option value="night">Night shift</option>
                  <option value="live_in">Live-in</option>
                </select>
              </Field>
              <Field label="Date">
                <input name="date" type="date" required defaultValue={today} className="field" />
              </Field>
              <Field label="Starts">
                <input name="start_time" type="time" required defaultValue="08:00" className="field" />
              </Field>
              <Field label="Ends">
                <input name="end_time" type="time" required defaultValue="16:00" className="field" />
              </Field>
            </div>
            <Field label="Caregiver rate per hour (KSh)" hint="The caregiver receives this in full; the service fee is added on top.">
              <input name="rate" type="number" min="50" step="10" required defaultValue="250" className="field" />
            </Field>
          </div>
        </Card>

        <Card>
          <SectionTitle>Who you need</SectionTitle>
          <div className="space-y-3">
            <div>
              <span className="label">Skills needed</span>
              <div className="grid grid-cols-2 gap-1.5">
                {SKILLS.map((skill) => (
                  <label key={skill} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="skills" value={skill} className="h-4 w-4 accent-[#0f766e]" />
                    {skill}
                  </label>
                ))}
              </div>
            </div>
            <Field label="Caregiver gender preference">
              <select name="gender_preference" className="field" defaultValue="any">
                <option value="any">No preference</option>
                <option value="female">Female caregiver</option>
                <option value="male">Male caregiver</option>
              </select>
            </Field>
            <Field label="Notes for the caregiver">
              <textarea
                name="notes"
                rows={3}
                className="field"
                placeholder="Needs help with transfers. Speaks Kiswahili at home. Two small dogs."
              />
            </Field>
          </div>
        </Card>

        <Card>
          <SectionTitle sub="Required for night and live-in shifts.">Comfort and meals</SectionTitle>
          <div className="space-y-3">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="meals" className="h-4 w-4 accent-[#0f766e]" defaultChecked />
              Meals provided during the shift
            </label>
            <Field label="Sleep arrangement" hint="Where the caregiver sleeps on night or live-in shifts">
              <input name="sleep_arrangement" className="field" placeholder="Guest room, mattress and bedding provided" />
            </Field>
            <Field label="Sleep break (minutes)">
              <input name="sleep_break" type="number" min="0" step="30" className="field" placeholder="480" />
            </Field>
          </div>
        </Card>

        <Card>
          <SectionTitle sub="Generate the same shift on several days.">Repeat weekly</SectionTitle>
          <div className="space-y-3">
            <Field label="Number of weeks" hint="Leave at 0 for a one-off shift">
              <input name="repeat_weeks" type="number" min="0" max="26" defaultValue={0} className="field" />
            </Field>
            <div>
              <span className="label">On these days</span>
              <div className="flex flex-wrap gap-2">
                {DAYS.map((day, index) => (
                  <label key={day} className="flex items-center gap-1.5 rounded-lg border border-line px-2 py-1 text-xs">
                    <input type="checkbox" name="weekdays" value={index} className="h-3.5 w-3.5 accent-[#0f766e]" />
                    {day}
                  </label>
                ))}
              </div>
            </div>
          </div>
        </Card>

        <button className="btn btn-primary w-full">Post shift</button>
        <p className="pb-2 text-center text-xs text-muted">
          You only pay once you choose a caregiver and they accept.
        </p>
      </Form>
    </div>
  );
}
