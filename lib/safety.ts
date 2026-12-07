import { getDb } from "./db";
import { audit, notify, notifyStaff } from "./notify";
import { newId, nowIso, startOfWeekIso } from "./utils";

export const INCIDENT_TYPES = [
  "harassment",
  "abuse",
  "fall",
  "medication_error",
  "mistreatment",
  "sos",
  "other",
] as const;

export async function reportIncident(input: {
  reporterId: string;
  shiftId?: string | null;
  type: string;
  details: string;
  severity?: "normal" | "urgent";
  sos?: boolean;
}) {
  const db = getDb();
  const id = newId("inc");
  const severity = input.sos ? "urgent" : input.severity ?? (input.type === "sos" ? "urgent" : "normal");
  await db.run(
    `INSERT INTO incidents (id, shift_id, reporter_id, type, severity, details, status, created_at)
     VALUES (?,?,?,?,?,?, 'open', ?)`,
    [id, input.shiftId ?? null, input.reporterId, input.type, severity, input.details, nowIso()],
  );

  if (input.shiftId) {
    const loc = await db.first<{ lat: number | null; lng: number | null; address: string }>(
      "SELECT lat, lng, address FROM shifts WHERE id = ?",
      [input.shiftId],
    );
    if (input.sos && loc?.lat != null && loc?.lng != null) {
      await db.run("UPDATE incidents SET details = ? WHERE id = ?", [
        `${input.details}\nLive location: https://maps.google.com/?q=${loc.lat},${loc.lng} (${loc.address})`,
        id,
      ]);
    }
  }

  await notifyStaff(
    severity === "urgent" ? "URGENT incident reported" : "Incident reported",
    `${input.type.replace(/_/g, " ")} — escalate within 24 hours.`,
    "/coordinator/incidents",
  );
  await audit({
    actorId: input.reporterId,
    action: input.sos ? "incident.sos" : "incident.reported",
    entity: "incident",
    entityId: id,
    detail: input.type,
  });
  if (!input.sos) {
    await notify({
      userId: input.reporterId,
      title: "Report received",
      body: "A coordinator will follow up within 24 hours. Your report is confidential.",
    });
  }
  return id;
}

export async function listIncidents(status?: string) {
  const db = getDb();
  return db.all<{
    id: string;
    shift_id: string | null;
    type: string;
    severity: string;
    details: string;
    status: string;
    coordinator_note: string | null;
    created_at: string;
    reporter: string;
    address: string | null;
  }>(
    `SELECT i.*, u.name AS reporter, s.address
     FROM incidents i JOIN users u ON u.id = i.reporter_id
     LEFT JOIN shifts s ON s.id = i.shift_id
     ${status ? "WHERE i.status = ?" : ""}
     ORDER BY CASE i.severity WHEN 'urgent' THEN 0 ELSE 1 END, i.created_at DESC`,
    status ? [status] : [],
  );
}

export async function resolveIncident(input: { id: string; actorId: string; note: string }) {
  const db = getDb();
  await db.run(
    "UPDATE incidents SET status = 'resolved', coordinator_note = ?, resolved_at = ? WHERE id = ?",
    [input.note, nowIso(), input.id],
  );
  await audit({
    actorId: input.actorId,
    action: "incident.resolved",
    entity: "incident",
    entityId: input.id,
    detail: input.note,
  });
}

export async function blockClient(input: { caregiverId: string; clientId: string; reason: string }) {
  const db = getDb();
  await db.run(
    "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
    [`block:${input.caregiverId}:${input.clientId}`, input.reason],
  );
  await notifyStaff("Caregiver blocked a client", input.reason, "/coordinator/queue");
}

export async function isBlocked(caregiverId: string, clientId: string) {
  const db = getDb();
  const row = await db.first<{ key: string }>(
    "SELECT key FROM settings WHERE key = ?",
    [`block:${caregiverId}:${clientId}`],
  );
  return Boolean(row);
}

/* ---------------- Wellbeing ---------------- */

export async function submitWellbeing(input: {
  caregiverId: string;
  score: number;
  comment?: string;
}) {
  const db = getDb();
  const score = Math.max(1, Math.min(5, Math.round(input.score)));
  await db.run(
    "INSERT INTO wellbeing_checkins (id, caregiver_id, score, comment, created_at) VALUES (?,?,?,?,?)",
    [newId("wb"), input.caregiverId, score, input.comment ?? null, nowIso()],
  );

  const recent = await db.all<{ score: number }>(
    "SELECT score FROM wellbeing_checkins WHERE caregiver_id = ? ORDER BY created_at DESC LIMIT 3",
    [input.caregiverId],
  );
  const lowStreak = recent.length >= 2 && recent.slice(0, 2).every((r) => r.score <= 2);
  const cutoff = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const hours = await db.first<{ h: number | null }>(
    `SELECT SUM((julianday(end_at) - julianday(start_at)) * 24) AS h
     FROM shifts WHERE assigned_caregiver_id = ? AND start_at >= ?
       AND status IN ('confirmed','in_progress','completed','approved','paid')`,
    [input.caregiverId, cutoff],
  );
  const overloaded = (hours?.h ?? 0) > 50;

  if (lowStreak || overloaded || score <= 2) {
    await notifyStaff(
      "Burnout risk flagged",
      `${lowStreak ? "Two low check-ins in a row. " : ""}${overloaded ? "Over 50 hours this week. " : ""}Reach out and offer a counselling session.`,
      "/coordinator/queue",
    );
  }
  return { flagged: lowStreak || overloaded || score <= 2 };
}

export async function latestWellbeing(caregiverId: string) {
  const db = getDb();
  return db.first<{ score: number; comment: string | null; created_at: string }>(
    "SELECT score, comment, created_at FROM wellbeing_checkins WHERE caregiver_id = ? ORDER BY created_at DESC LIMIT 1",
    [caregiverId],
  );
}

export async function wellbeingThisWeek(caregiverId: string) {
  const db = getDb();
  const row = await db.first<{ n: number }>(
    "SELECT COUNT(*) AS n FROM wellbeing_checkins WHERE caregiver_id = ? AND created_at >= ?",
    [caregiverId, startOfWeekIso(nowIso())],
  );
  return (row?.n ?? 0) > 0;
}

/* ---------------- Ratings ---------------- */

export async function rateShift(input: {
  shiftId: string;
  raterId: string;
  rateeId: string;
  stars: number;
  comment?: string;
}) {
  const db = getDb();
  const stars = Math.max(1, Math.min(5, Math.round(input.stars)));
  await db.run(
    `INSERT INTO ratings (id, shift_id, rater_id, ratee_id, stars, comment, created_at)
     VALUES (?,?,?,?,?,?,?) ON CONFLICT(shift_id, rater_id) DO UPDATE SET stars = excluded.stars, comment = excluded.comment`,
    [newId("rat"), input.shiftId, input.raterId, input.rateeId, stars, input.comment ?? null, nowIso()],
  );

  const agg = await db.first<{ avg: number; n: number }>(
    "SELECT AVG(stars) AS avg, COUNT(*) AS n FROM ratings WHERE ratee_id = ?",
    [input.rateeId],
  );
  await db.run("UPDATE caregiver_profiles SET rating_avg = ?, rating_count = ? WHERE user_id = ?", [
    agg?.avg ?? 0,
    agg?.n ?? 0,
    input.rateeId,
  ]);
}

export async function shiftRatings(shiftId: string) {
  const db = getDb();
  return db.all<{ rater_id: string; ratee_id: string; stars: number; comment: string | null }>(
    "SELECT rater_id, ratee_id, stars, comment FROM ratings WHERE shift_id = ?",
    [shiftId],
  );
}
