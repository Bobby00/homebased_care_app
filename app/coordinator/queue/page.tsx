import { Form } from "@/lib/link";
import Link from "@/lib/link";
import {
  reviewAgentAction,
  reviewCaregiverAction,
  reviewDocumentAction,
} from "@/app/actions/staff";
import { Banner, Card, Empty, SectionTitle, StatusBadge } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { docLabel, expiringDocuments } from "@/lib/documents";
import { timeAgo } from "@/lib/utils";

export default async function QueuePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  await requireStaff();
  const db = getDb();

  const caregivers = await db.all<{
    id: string;
    name: string;
    phone: string;
    status: string;
    created_at: string;
    county: string | null;
    area: string | null;
    docs: number;
    approved_docs: number;
    agreement_signed_at: string | null;
  }>(
    `SELECT u.id, u.name, u.phone, p.status, p.created_at, p.county, p.area, p.agreement_signed_at,
       (SELECT COUNT(*) FROM documents d WHERE d.owner_id = u.id) AS docs,
       (SELECT COUNT(*) FROM documents d WHERE d.owner_id = u.id AND d.status = 'approved') AS approved_docs
     FROM users u JOIN caregiver_profiles p ON p.user_id = u.id
     WHERE p.status IN ('pending','rejected')
     ORDER BY p.created_at`,
  );

  const agents = await db.all<{
    id: string;
    name: string;
    company: string;
    reg_no: string | null;
    kra_pin: string | null;
    status: string;
    docs: number;
  }>(
    `SELECT u.id, u.name, a.company, a.reg_no, a.kra_pin, a.status,
       (SELECT COUNT(*) FROM documents d WHERE d.owner_id = u.id) AS docs
     FROM users u JOIN agent_profiles a ON a.user_id = u.id
     WHERE a.status = 'pending' ORDER BY a.created_at`,
  );

  const docs = await db.all<{
    id: string;
    type: string;
    file_name: string | null;
    mime: string | null;
    created_at: string;
    owner_id: string;
    owner_name: string;
    owner_phone: string;
  }>(
    `SELECT d.id, d.type, d.file_name, d.mime, d.created_at, d.owner_id, u.name AS owner_name, u.phone AS owner_phone
     FROM documents d JOIN users u ON u.id = d.owner_id
     WHERE d.status = 'pending' ORDER BY d.created_at`,
  );

  const wellbeing = await db.all<{
    id: string;
    score: number;
    comment: string | null;
    created_at: string;
    name: string;
    caregiver_id: string;
  }>(
    `SELECT w.id, w.score, w.comment, w.created_at, u.name, w.caregiver_id
     FROM wellbeing_checkins w JOIN users u ON u.id = w.caregiver_id
     WHERE w.score <= 3 AND w.created_at > datetime('now','-14 days')
     ORDER BY w.score, w.created_at DESC LIMIT 10`,
  );

  const expiring = await expiringDocuments(30);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Approval queue</h1>
        <p className="text-sm text-muted">
          Caregivers and agents cannot take work until they are approved here.
        </p>
      </div>

      {sp.reviewed ? <Banner tone="ok">Review recorded.</Banner> : null}
      {sp.error ? <Banner tone="danger">{sp.error}</Banner> : null}

      <section>
        <SectionTitle sub={`${caregivers.length} waiting`}>Caregiver applications</SectionTitle>
        {caregivers.length === 0 ? (
          <Empty>No caregiver applications waiting.</Empty>
        ) : (
          <div className="space-y-3">
            {caregivers.map((c) => (
              <Card key={c.id}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold">{c.name}</div>
                    <div className="text-xs text-muted">
                      {c.phone} · {c.area ?? c.county ?? "—"} · applied {timeAgo(c.created_at)}
                    </div>
                  </div>
                  <StatusBadge status={c.status} />
                </div>
                <div className="mt-2 flex flex-wrap gap-3 text-xs text-ink-soft">
                  <span>
                    Documents: {c.approved_docs}/{c.docs} approved
                  </span>
                  <span>Agreement: {c.agreement_signed_at ? "signed" : "not signed"}</span>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Form action={reviewCaregiverAction} className="flex-1">
                    <input type="hidden" name="caregiverId" value={c.id} />
                    <input type="hidden" name="decision" value="approve" />
                    <button className="btn btn-primary w-full">Approve caregiver</button>
                  </Form>
                  <Form action={reviewCaregiverAction} className="flex-1">
                    <input type="hidden" name="caregiverId" value={c.id} />
                    <input type="hidden" name="decision" value="reject" />
                    <input type="hidden" name="note" value="Documents incomplete or not verifiable." />
                    <button className="btn btn-danger w-full">Reject</button>
                  </Form>
                  <Link href={`/coordinator/shifts?caregiver=${c.id}`} className="btn btn-ghost">
                    Roster view
                  </Link>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section>
        <SectionTitle sub="Agents cannot post shifts until approved.">Agent applications</SectionTitle>
        {agents.length === 0 ? (
          <Empty>No agent applications waiting.</Empty>
        ) : (
          <div className="space-y-3">
            {agents.map((a) => (
              <Card key={a.id}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold">{a.company}</div>
                    <div className="text-xs text-muted">
                      {a.name} · reg {a.reg_no ?? "—"} · KRA {a.kra_pin ?? "—"} · {a.docs} documents
                    </div>
                  </div>
                  <StatusBadge status={a.status} />
                </div>
                <div className="mt-3 flex gap-2">
                  <Form action={reviewAgentAction} className="flex-1">
                    <input type="hidden" name="agentId" value={a.id} />
                    <input type="hidden" name="decision" value="approve" />
                    <button className="btn btn-primary w-full">Approve agent</button>
                  </Form>
                  <Form action={reviewAgentAction} className="flex-1">
                    <input type="hidden" name="agentId" value={a.id} />
                    <input type="hidden" name="decision" value="reject" />
                    <input type="hidden" name="note" value="Registration documents not verifiable." />
                    <button className="btn btn-danger w-full">Reject</button>
                  </Form>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section>
        <SectionTitle sub={`${docs.length} pending`}>Documents</SectionTitle>
        {docs.length === 0 ? (
          <Empty>No documents waiting for review.</Empty>
        ) : (
          <div className="space-y-3">
            {docs.map((doc) => (
              <Card key={doc.id}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold">{docLabel(doc.type)}</div>
                    <div className="text-xs text-muted">
                      {doc.owner_name} · {doc.owner_phone} · {timeAgo(doc.created_at)}
                    </div>
                  </div>
                  {doc.mime ? (
                    <a
                      href={`/api/documents/${doc.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-ghost text-xs"
                    >
                      Open file
                    </a>
                  ) : null}
                </div>
                <Form action={reviewDocumentAction} className="mt-3 flex flex-wrap items-end gap-2">
                  <input type="hidden" name="documentId" value={doc.id} />
                  <label className="block">
                    <span className="label">Expiry (optional)</span>
                    <input type="date" name="expires_at" className="field w-36" />
                  </label>
                  <label className="block flex-1">
                    <span className="label">Note</span>
                    <input name="note" className="field" placeholder="Checked against original ID" />
                  </label>
                  <button name="decision" value="approved" className="btn btn-primary">
                    Approve
                  </button>
                  <button name="decision" value="rejected" className="btn btn-danger">
                    Reject
                  </button>
                </Form>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section>
        <SectionTitle sub="Low mood scores and hours spikes.">Wellbeing flags</SectionTitle>
        {wellbeing.length === 0 ? (
          <Empty>No wellbeing flags this fortnight.</Empty>
        ) : (
          <Card className="p-0">
            <ul className="divide-y divide-line">
              {wellbeing.map((w) => (
                <li key={w.id} className="px-4 py-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium">{w.name}</span>
                    <span className="text-xs text-warn">{w.score}/5 · {timeAgo(w.created_at)}</span>
                  </div>
                  {w.comment ? <p className="mt-1 text-xs text-muted">“{w.comment}”</p> : null}
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>

      <section>
        <SectionTitle>Documents expiring within 30 days</SectionTitle>
        {expiring.length === 0 ? (
          <Empty>Nothing expiring.</Empty>
        ) : (
          <Card className="p-0">
            <ul className="divide-y divide-line">
              {expiring.map((doc) => (
                <li key={doc.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
                  <span>
                    {doc.owner_name} · {docLabel(doc.type)}
                  </span>
                  <span className="text-xs text-warn">{doc.expires_at.slice(0, 10)}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>
    </div>
  );
}
