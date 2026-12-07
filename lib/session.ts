import { cookies } from "./ctx";
import { getDb } from "./db";
import { addDays, newId, nowIso } from "./utils";

export const SESSION_COOKIE = "zamu_session";
export const LANG_COOKIE = "zamu_lang";
const SESSION_DAYS = 30;

export type Role = "caregiver" | "client" | "agent" | "coordinator" | "admin";

export type SessionUser = {
  id: string;
  orgId: string;
  name: string;
  phone: string;
  email: string | null;
  language: "en" | "sw";
  status: string;
  roles: Role[];
};

type UserRow = {
  id: string;
  org_id: string;
  name: string;
  phone: string;
  email: string | null;
  language: string;
  status: string;
};

export async function createSession(userId: string): Promise<string> {
  const db = getDb();
  const id = newId("ses");
  await db.run(
    "INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
    [id, userId, nowIso(), addDays(nowIso(), SESSION_DAYS)],
  );
  const jar = await cookies();
  jar.set(SESSION_COOKIE, id, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 86_400,
  });
  return id;
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const id = jar.get(SESSION_COOKIE)?.value;
  if (id) {
    await getDb().run("DELETE FROM sessions WHERE id = ?", [id]);
  }
  jar.delete(SESSION_COOKIE);
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const jar = await cookies();
  const id = jar.get(SESSION_COOKIE)?.value;
  if (!id) return null;
  const db = getDb();
  const row = await db.first<UserRow & { expires_at: string }>(
    `SELECT u.*, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?`,
    [id],
  );
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await db.run("DELETE FROM sessions WHERE id = ?", [id]);
    return null;
  }
  const roles = await db.all<{ role: Role }>("SELECT role FROM user_roles WHERE user_id = ?", [
    row.id,
  ]);
  return {
    id: row.id,
    orgId: row.org_id,
    name: row.name,
    phone: row.phone,
    email: row.email,
    language: row.language === "sw" ? "sw" : "en",
    status: row.status,
    roles: roles.map((r) => r.role),
  };
}

export function hasRole(user: SessionUser | null, ...roles: Role[]): boolean {
  if (!user) return false;
  return roles.some((r) => user.roles.includes(r));
}

export function isStaff(user: SessionUser | null): boolean {
  return hasRole(user, "coordinator", "admin");
}

export function primaryRole(user: SessionUser): Role {
  for (const role of ["admin", "coordinator", "caregiver", "agent", "client"] as Role[]) {
    if (user.roles.includes(role)) return role;
  }
  return "client";
}

export function homePath(user: SessionUser): string {
  const role = primaryRole(user);
  if (role === "admin" || role === "coordinator") return "/coordinator";
  if (role === "caregiver") return "/caregiver";
  if (role === "agent") return "/client";
  return "/client";
}
