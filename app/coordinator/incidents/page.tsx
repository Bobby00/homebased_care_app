import { Form } from "@/lib/link";
import { resolveIncidentAction } from "@/app/actions/staff";
import { Banner, Card, Empty, SectionTitle, StatusBadge } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { listIncidents } from "@/lib/safety";
import { timeAgo } from "@/lib/utils";

export default async function IncidentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  await requireStaff();
  const incidents = await listIncidents();
  const open = incidents.filter((i) => i.status === "open");
  const resolved = incidents.filter((i) => i.status !== "open");

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Incidents</h1>
        <p className="text-sm text-muted">
          Confidential reports and SOS alerts. Urgent items first; follow up within 24 hours.
        </p>
      </div>

      {sp.resolved ? <Banner tone="ok">Incident resolved.</Banner> : null}

      <section>
        <SectionTitle sub={`${open.length} open`}>Open</SectionTitle>
        {open.length === 0 ? (
          <Empty>No open incidents.</Empty>
        ) : (
          <div className="space-y-3">
            {open.map((incident) => (
              <Card
                key={incident.id}
                className={incident.severity === "urgent" ? "border-danger/40" : undefined}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold capitalize">
                      {incident.type.replace(/_/g, " ")}
                    </div>
                    <div className="text-xs text-muted">
                      {incident.reporter} · {timeAgo(incident.created_at)}
                      {incident.address ? ` · ${incident.address}` : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={incident.severity} />
                    <StatusBadge status={incident.status} />
                  </div>
                </div>
                <p className="mt-2 whitespace-pre-line rounded-xl bg-canvas px-3 py-2 text-sm text-ink-soft">
                  {incident.details}
                </p>
                <Form action={resolveIncidentAction} className="mt-3 flex gap-2">
                  <input type="hidden" name="incidentId" value={incident.id} />
                  <input
                    name="note"
                    className="field"
                    placeholder="Action taken (called caregiver, counselling referral…)"
                    required
                  />
                  <button className="btn btn-primary shrink-0">Resolve</button>
                </Form>
              </Card>
            ))}
          </div>
        )}
      </section>

      {resolved.length > 0 ? (
        <section>
          <SectionTitle>Resolved</SectionTitle>
          <Card className="p-0">
            <ul className="divide-y divide-line">
              {resolved.map((incident) => (
                <li key={incident.id} className="px-4 py-2.5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="capitalize">{incident.type.replace(/_/g, " ")}</span>
                    <span className="text-xs text-muted">{timeAgo(incident.created_at)}</span>
                  </div>
                  {incident.coordinator_note ? (
                    <p className="text-xs text-muted">{incident.coordinator_note}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          </Card>
        </section>
      ) : null}
    </div>
  );
}
