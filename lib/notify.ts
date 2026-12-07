import { getDb } from "./db";
import { newId, nowIso } from "./utils";

/**
 * Notifications are always persisted in-app. SMS delivery is simulated in the
 * pilot and swappable for Africa's Talking behind the same function.
 */
export async function notify(input: {
  userId: string;
  title: string;
  body?: string;
  link?: string;
  sms?: boolean;
  phone?: string;
}) {
  const db = getDb();
  await db.run(
    "INSERT INTO notifications (id, user_id, channel, title, body, link, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [newId("ntf"), input.userId, input.sms ? "sms" : "in_app", input.title, input.body ?? null, input.link ?? null, nowIso()],
  );
  if (input.sms) {
    // Simulated SMS gateway. Replace with Africa's Talking in production.
    console.log(`[SMS → ${input.phone ?? input.userId}] ${input.title}. ${input.body ?? ""}`);
  }
}

export async function notifyStaff(title: string, body: string, link?: string) {
  const db = getDb();
  const staff = await db.all<{ id: string }>(
    `SELECT u.id FROM users u JOIN user_roles r ON r.user_id = u.id
     WHERE r.role IN ('coordinator','admin')`,
  );
  for (const s of staff) {
    await notify({ userId: s.id, title, body, link, sms: true });
  }
}

export async function markAllRead(userId: string) {
  const db = getDb();
  await db.run("UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL", [
    nowIso(),
    userId,
  ]);
}

export async function listNotifications(userId: string, limit = 20) {
  const db = getDb();
  return db.all<{ id: string; title: string; body: string | null; link: string | null; read_at: string | null; created_at: string }>(
    "SELECT id, title, body, link, read_at, created_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT ?",
    [userId, limit],
  );
}

export async function unreadCount(userId: string): Promise<number> {
  const db = getDb();
  const row = await db.first<{ n: number }>(
    "SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL",
    [userId],
  );
  return row?.n ?? 0;
}

export async function audit(input: {
  actorId: string | null;
  action: string;
  entity: string;
  entityId?: string;
  detail?: string;
}) {
  const db = getDb();
  await db.run(
    "INSERT INTO audit_log (id, actor_id, action, entity, entity_id, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [
      newId("aud"),
      input.actorId,
      input.action,
      input.entity,
      input.entityId ?? null,
      input.detail ?? null,
      nowIso(),
    ],
  );
}
