import { getDb } from "./db";
import { newId, nowIso } from "./utils";
import type { SessionUser } from "./session";

export const CAREGIVER_DOCS = [
  { type: "national_id", label: "National ID", required: true },
  { type: "good_conduct", label: "Certificate of Good Conduct", required: true },
  { type: "training", label: "Training / nursing certificate", required: true },
  { type: "licence", label: "Professional licence (NCK / KMPDC)", required: false },
  { type: "cv", label: "CV", required: true },
  { type: "reference", label: "Reference letter", required: true },
  { type: "agreement", label: "Signed agreement", required: true },
] as const;

export const AGENT_DOCS = [
  { type: "registration", label: "Registration certificate", required: true },
  { type: "kra", label: "KRA PIN certificate", required: true },
  { type: "company", label: "Company documents", required: true },
  { type: "agreement", label: "Signed agent agreement", required: true },
] as const;

export function docsForRole(role: "caregiver" | "agent") {
  return role === "caregiver" ? CAREGIVER_DOCS : AGENT_DOCS;
}

export type DocStatus = "pending" | "approved" | "rejected" | "expired";

export async function addDocument(input: {
  ownerId: string;
  type: string;
  fileName?: string;
  mime?: string;
  sizeBytes?: number;
  content?: string;
  expiresAt?: string | null;
}) {
  const db = getDb();
  await db.run(
    `INSERT INTO documents (id, owner_id, type, file_name, mime, size_bytes, content, status, expires_at, created_at)
     VALUES (?,?,?,?,?,?,?, 'pending', ?, ?)`,
    [
      newId("doc"),
      input.ownerId,
      input.type,
      input.fileName ?? null,
      input.mime ?? null,
      input.sizeBytes ?? null,
      input.content ?? null,
      input.expiresAt ?? null,
      nowIso(),
    ],
  );
}

export async function reviewDocument(input: {
  documentId: string;
  reviewerId: string;
  decision: "approved" | "rejected";
  note?: string;
  expiresAt?: string | null;
}) {
  const db = getDb();
  const doc = await db.first<{ id: string; owner_id: string; type: string }>(
    "SELECT id, owner_id, type FROM documents WHERE id = ?",
    [input.documentId],
  );
  if (!doc) throw new Error("Document not found");
  await db.run(
    "UPDATE documents SET status = ?, reviewer_id = ?, reviewed_at = ?, review_note = ?, expires_at = COALESCE(?, expires_at) WHERE id = ?",
    [input.decision, input.reviewerId, nowIso(), input.note ?? null, input.expiresAt ?? null, input.documentId],
  );
  const { audit, notify } = await import("./notify");
  await audit({
    actorId: input.reviewerId,
    action: `document.${input.decision}`,
    entity: "document",
    entityId: doc.id,
    detail: doc.type,
  });
  await notify({
    userId: doc.owner_id,
    title: input.decision === "approved" ? "Document approved" : "Document rejected",
    body: input.note ?? undefined,
    link: "/caregiver/profile",
    sms: true,
  });
}

export async function documentsFor(ownerId: string) {
  const db = getDb();
  return db.all<{
    id: string;
    type: string;
    file_name: string | null;
    mime: string | null;
    status: DocStatus;
    review_note: string | null;
    expires_at: string | null;
    created_at: string;
  }>(
    "SELECT id, type, file_name, mime, status, review_note, expires_at, created_at FROM documents WHERE owner_id = ? ORDER BY type, created_at DESC",
    [ownerId],
  );
}

export async function expiringDocuments(days = 30) {
  const db = getDb();
  const cutoff = new Date(Date.now() + days * 86_400_000).toISOString();
  return db.all<{
    id: string;
    type: string;
    expires_at: string;
    status: string;
    owner_id: string;
    owner_name: string;
    phone: string;
  }>(
    `SELECT d.id, d.type, d.expires_at, d.status, d.owner_id, u.name AS owner_name, u.phone
     FROM documents d JOIN users u ON u.id = d.owner_id
     WHERE d.expires_at IS NOT NULL AND d.expires_at < ? AND d.status = 'approved'
     ORDER BY d.expires_at`,
    [cutoff],
  );
}

/**
 * The compliance gate: a caregiver can only take new shifts when every required
 * document is approved and unexpired.
 */
export async function complianceStatus(user: SessionUser): Promise<{
  complete: boolean;
  missing: string[];
  expiring: string[];
  expired: string[];
}> {
  const db = getDb();
  const docs = await documentsFor(user.id);
  const missing: string[] = [];
  const expiring: string[] = [];
  const expired: string[] = [];
  const horizon = Date.now() + 30 * 86_400_000;

  for (const req of CAREGIVER_DOCS) {
    if (!req.required) continue;
    const approved = docs.filter((d) => d.type === req.type && d.status === "approved");
    if (approved.length === 0) {
      missing.push(req.label);
      continue;
    }
    const latest = approved[0];
    if (latest.expires_at) {
      const exp = new Date(latest.expires_at).getTime();
      if (exp < Date.now()) expired.push(req.label);
      else if (exp < horizon) expiring.push(req.label);
    }
  }

  if (expired.length > 0) {
    await db.run("UPDATE caregiver_profiles SET status = 'paused' WHERE user_id = ? AND status = 'active'", [
      user.id,
    ]);
  }
  return { complete: missing.length === 0 && expired.length === 0, missing, expiring, expired };
}

export function docLabel(type: string): string {
  const all = [...CAREGIVER_DOCS, ...AGENT_DOCS];
  return all.find((d) => d.type === type)?.label ?? type.replace(/_/g, " ");
}
