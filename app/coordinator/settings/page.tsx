import { Form } from "@/lib/link";
import { saveSettingsAction } from "@/app/actions/staff";
import { Banner, Card, Field, SectionTitle } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getOrg } from "@/lib/rules";
import { fromCents } from "@/lib/utils";

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  await requireStaff();
  const org = await getOrg(getDb());

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted">{org.name} · organisation-wide rules</p>
      </div>

      {sp.saved ? <Banner tone="ok">Settings saved.</Banner> : null}

      <Form action={saveSettingsAction} className="space-y-4">
        <Card>
          <SectionTitle sub="Added on top of caregiver pay, collected from the client up front.">
            Pricing
          </SectionTitle>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Service fee (%)">
              <input
                name="fee_pct"
                type="number"
                step="0.5"
                min="0"
                max="50"
                className="field"
                defaultValue={(org.fee_bps / 100).toFixed(1)}
              />
            </Field>
            <Field label="Instant-pay fee (KSh)" hint="Charged to the caregiver for same-day payout">
              <input
                name="instant_pay_fee"
                type="number"
                min="0"
                step="10"
                className="field"
                defaultValue={fromCents(org.instant_pay_fee_cents)}
              />
            </Field>
          </div>
        </Card>

        <Card>
          <SectionTitle sub="Hard caps enforced by the rules engine.">Hours and rest</SectionTitle>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Max hours per day">
              <input name="max_hours_day" type="number" min="1" max="24" step="1" className="field" defaultValue={org.max_hours_day} />
            </Field>
            <Field label="Max hours per week">
              <input name="max_hours_week" type="number" min="1" max="80" step="1" className="field" defaultValue={org.max_hours_week} />
            </Field>
            <Field label="Minimum rest between shifts (hours)">
              <input name="min_rest_hours" type="number" min="0" max="24" step="0.5" className="field" defaultValue={org.min_rest_hours} />
            </Field>
            <Field label="Travel buffer (minutes)">
              <input name="travel_buffer_min" type="number" min="0" max="120" step="5" className="field" defaultValue={org.travel_buffer_min} />
            </Field>
          </div>
        </Card>

        <Card>
          <SectionTitle sub="Visit and booking timing.">Operations</SectionTitle>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Offer window (minutes)">
              <input name="offer_window_min" type="number" min="15" max="1440" step="15" className="field" defaultValue={org.offer_window_min} />
            </Field>
            <Field label="Auto-approve after (hours)">
              <input name="auto_approve_hours" type="number" min="1" max="168" step="1" className="field" defaultValue={org.auto_approve_hours} />
            </Field>
            <Field label="Geofence radius (metres)" hint="Clock-ins beyond this are flagged, not blocked">
              <input name="geofence_m" type="number" min="50" max="2000" step="10" className="field" defaultValue={org.geofence_m} />
            </Field>
          </div>
        </Card>

        <button className="btn btn-primary w-full">Save settings</button>
      </Form>

      <Card>
        <SectionTitle>Integrations</SectionTitle>
        <ul className="space-y-2 text-sm text-ink-soft">
          <li>
            M-Pesa: <span className="font-medium">simulated</span> — set MPESA_PROVIDER=daraja with
            DARAJA_CONSUMER_KEY, DARAJA_CONSUMER_SECRET, DARAJA_PASSKEY and DARAJA_SHORTCODE to use
            Safaricom.
          </li>
          <li>SMS / OTP: simulated (codes are shown on screen).</li>
          <li>File storage: documents are stored in the pilot database; R2 on cut-over.</li>
        </ul>
      </Card>
    </div>
  );
}
