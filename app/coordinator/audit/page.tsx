import { Card, Empty, SectionTitle } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { fmtDateTime } from "@/lib/utils";

export default async function AuditPage() {
  await requireStaff();
  const db = getDb();
  const rows = await db.all<{
    id: string;
    action: string;
    entity: string;
    entity_id: string | null;
    detail: string | null;
    created_at: string;
    actor: string | null;
  }>(
    `SELECT a.id, a.action, a.entity, a.entity_id, a.detail, a.created_at, u.name AS actor
     FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id
     ORDER BY a.created_at DESC LIMIT 200`,
  );

  return (
    <div className="space-y-4">
      <SectionTitle sub="Every booking, payment, document and access change is recorded.">
        Audit log
      </SectionTitle>
      {rows.length === 0 ? (
        <Empty>No activity yet.</Empty>
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-line">
            {rows.map((row) => (
              <li key={row.id} className="px-4 py-2.5">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="font-medium">{row.action}</span>
                  <span className="text-xs text-muted">{fmtDateTime(row.created_at)}</span>
                </div>
                <div className="text-xs text-muted">
                  {row.actor ?? "system"} · {row.entity}
                  {row.detail ? ` · ${row.detail}` : ""}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
