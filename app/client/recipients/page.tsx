import { Form } from "@/lib/link";
import { saveRecipient } from "@/app/actions/client";
import { Banner, Card, Empty, Field, SectionTitle } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { json } from "@/lib/utils";

export default async function RecipientsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const user = await requireRole("client", "agent");
  const db = getDb();
  const rows = await db.all<{
    id: string;
    name: string;
    age: number | null;
    address: string;
    area: string | null;
    conditions: string | null;
    care_plan: string;
    emergency_name: string | null;
    emergency_phone: string | null;
    equipment: string;
  }>(
    "SELECT * FROM care_recipients WHERE client_id = ? OR agent_id = ? ORDER BY created_at DESC",
    [user.id, user.id],
  );

  return (
    <div className="space-y-4">
      <SectionTitle sub="Each shift is posted for one care recipient.">Care recipients</SectionTitle>
      {sp.saved ? <Banner tone="ok">Care recipient saved.</Banner> : null}
      {sp.error ? <Banner tone="danger">{sp.error}</Banner> : null}

      {rows.length === 0 ? (
        <Empty>Add the person you are arranging care for.</Empty>
      ) : (
        <div className="space-y-2">
          {rows.map((row) => {
            const tasks = json<{ tasks: string[] }>(row.care_plan, { tasks: [] }).tasks;
            const equipment = json<string[]>(row.equipment, []);
            return (
              <Card key={row.id}>
                <div className="flex items-start justify-between">
                  <div>
                    <div className="text-sm font-semibold">
                      {row.name}
                      {row.age ? <span className="text-muted">, {row.age}</span> : null}
                    </div>
                    <div className="text-xs text-muted">{row.address}</div>
                  </div>
                </div>
                {row.conditions ? <p className="mt-2 text-xs text-ink-soft">{row.conditions}</p> : null}
                {tasks.length ? (
                  <p className="mt-2 text-xs text-muted">Care plan: {tasks.join(" · ")}</p>
                ) : null}
                {equipment.length ? (
                  <p className="mt-1 text-xs text-muted">Equipment: {equipment.join(", ")}</p>
                ) : null}
                {row.emergency_name ? (
                  <p className="mt-1 text-xs text-muted">
                    Emergency: {row.emergency_name} · {row.emergency_phone}
                  </p>
                ) : null}
              </Card>
            );
          })}
        </div>
      )}

      <Card>
        <SectionTitle sub="The care plan becomes the caregiver's visit checklist.">
          Add a care recipient
        </SectionTitle>
        <Form action={saveRecipient} className="space-y-3">
          {user.roles.includes("agent") ? <input type="hidden" name="for_agent" value="1" /> : null}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Full name">
              <input name="name" required className="field" placeholder="Grace Wambui" />
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Age">
                <input name="age" type="number" min="0" max="120" className="field" />
              </Field>
              <Field label="Gender">
                <select name="gender" className="field" defaultValue="">
                  <option value="">—</option>
                  <option value="female">Female</option>
                  <option value="male">Male</option>
                </select>
              </Field>
            </div>
          </div>
          <Field label="Address / landmark">
            <input name="address" required className="field" placeholder="Off Ngong Road, near Prestige Plaza" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="County">
              <input name="county" className="field" placeholder="Nairobi" />
            </Field>
            <Field label="Area">
              <input name="area" className="field" placeholder="Kilimani" />
            </Field>
            <Field label="Latitude" hint="Optional — used for distance and geofence">
              <input name="lat" type="number" step="any" className="field" />
            </Field>
            <Field label="Longitude">
              <input name="lng" type="number" step="any" className="field" />
            </Field>
          </div>
          <Field label="Conditions">
            <textarea name="conditions" rows={2} className="field" placeholder="Dementia, hypertension, reduced mobility" />
          </Field>
          <Field label="Care plan tasks" hint="One per line — shown as the visit checklist">
            <textarea
              name="tasks"
              rows={4}
              className="field"
              defaultValue={"Meals and hydration\nMedication reminder\nBathing and dressing\nMobility support\nVitals check"}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Emergency contact">
              <input name="emergency_name" className="field" placeholder="Daughter, Mary" />
            </Field>
            <Field label="Emergency phone">
              <input name="emergency_phone" className="field" placeholder="0722 000 000" />
            </Field>
          </div>
          <Field label="Equipment at home" hint="Comma separated">
            <input name="equipment" className="field" placeholder="BP machine, wheelchair" />
          </Field>
          <button className="btn btn-primary w-full">Save care recipient</button>
        </Form>
      </Card>
    </div>
  );
}
