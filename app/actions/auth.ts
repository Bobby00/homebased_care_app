"use server";

import { cookies, headers } from "@/lib/ctx";
import { redirect } from "@/lib/nav";
import { getDb } from "@/lib/db";
import { audit, notifyStaff } from "@/lib/notify";
import { getOrg } from "@/lib/rules";
import {
  createSession,
  destroySession,
  getSessionUser,
  homePath,
  LANG_COOKIE,
  type Role,
} from "@/lib/session";
import { addMinutes, newId, normalizePhone, nowIso } from "@/lib/utils";

const simulatedSms = process.env.ZAMU_SIMULATE_SMS !== "0";

export async function requestOtp(formData: FormData) {
  const raw = String(formData.get("phone") ?? "");
  const phone = normalizePhone(raw);
  if (!phone) redirect("/signin?error=Enter%20a%20valid%20Kenyan%20phone%20number");

  const db = getDb();
  const code = String(Math.floor(100000 + Math.random() * 900000));
  await db.run(
    "INSERT INTO otp_codes (id, phone, code, created_at, expires_at) VALUES (?,?,?,?,?)",
    [newId("otp"), phone, code, nowIso(), addMinutes(nowIso(), 10)],
  );
  // Simulated SMS gateway: the code is surfaced in the UI for the pilot.
  console.log(`[SMS → ${phone}] Your Zamu code is ${code}`);

  const params = new URLSearchParams({ phone, sent: "1" });
  if (simulatedSms) params.set("code", code);
  redirect(`/signin?${params.toString()}`);
}

export async function verifyOtp(formData: FormData) {
  const phone = normalizePhone(String(formData.get("phone") ?? ""));
  const code = String(formData.get("code") ?? "").trim();
  if (!phone) redirect("/signin?error=Invalid phone number");

  const db = getDb();
  const otp = await db.first<{ id: string; code: string; expires_at: string; attempts: number }>(
    "SELECT id, code, expires_at, attempts FROM otp_codes WHERE phone = ? AND consumed_at IS NULL ORDER BY created_at DESC LIMIT 1",
    [phone],
  );

  if (!otp) {
    redirect(`/signin?error=${encodeURIComponent("Request a new code")}&phone=${phone}`);
  }
  if (new Date(otp.expires_at) < new Date()) {
    redirect(`/signin?error=${encodeURIComponent("That code expired. Send a new one.")}&phone=${phone}`);
  }
  if (otp.code !== code) {
    await db.run("UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?", [otp.id]);
    redirect(`/signin?error=${encodeURIComponent("Wrong code. Try again.")}&phone=${phone}&sent=1`);
  }
  await db.run("UPDATE otp_codes SET consumed_at = ? WHERE id = ?", [nowIso(), otp.id]);

  const user = await db.first<{ id: string }>("SELECT id FROM users WHERE phone = ?", [phone]);
  if (!user) {
    redirect(`/signin?register=1&phone=${phone}`);
  }

  await createSession(user.id);
  const full = await db.first<{ id: string; language: string }>(
    "SELECT id, language FROM users WHERE id = ?",
    [user.id],
  );
  const roles = await db.all<{ role: Role }>("SELECT role FROM user_roles WHERE user_id = ?", [
    user.id,
  ]);
  void full;
  redirect(
    homePath({
      id: user.id,
      orgId: "",
      name: "",
      phone,
      email: null,
      language: "en",
      status: "active",
      roles: roles.map((r) => r.role),
    }),
  );
}

export async function registerUser(formData: FormData) {
  const phone = normalizePhone(String(formData.get("phone") ?? ""));
  const name = String(formData.get("name") ?? "").trim();
  const role = String(formData.get("role") ?? "client") as Role;
  const language = String(formData.get("language") ?? "en") === "sw" ? "sw" : "en";

  if (!phone) redirect("/signin?error=Invalid%20phone%20number");
  if (name.length < 2) {
    redirect(`/signin?register=1&phone=${phone}&error=${encodeURIComponent("Enter your full name")}`);
  }
  if (!["caregiver", "client", "agent"].includes(role)) {
    redirect(`/signin?register=1&phone=${phone}&error=${encodeURIComponent("Choose an account type")}`);
  }

  const db = getDb();
  const org = await getOrg(db);
  const existing = await db.first<{ id: string }>("SELECT id FROM users WHERE phone = ?", [phone]);
  if (existing) redirect("/signin?error=Account%20already%20exists%20-%20sign%20in");

  const userId = newId("usr");
  await db.run(
    "INSERT INTO users (id, org_id, phone, name, language, status, created_at) VALUES (?,?,?,?,?, 'active', ?)",
    [userId, org.id, phone, name, language, nowIso()],
  );
  await db.run("INSERT INTO user_roles (user_id, role) VALUES (?, ?)", [userId, role]);

  if (role === "caregiver") {
    await db.run(
      "INSERT INTO caregiver_profiles (user_id, status, created_at) VALUES (?, 'pending', ?)",
      [userId, nowIso()],
    );
    await notifyStaff("New caregiver application", `${name} (${phone}) is awaiting document review.`, "/coordinator/queue");
  } else if (role === "agent") {
    await db.run(
      "INSERT INTO agent_profiles (user_id, company, status, created_at) VALUES (?, ?, 'pending', ?)",
      [userId, name, nowIso()],
    );
    await notifyStaff("New agent application", `${name} needs registration documents checked.`, "/coordinator/queue");
  } else {
    await db.run("INSERT INTO client_profiles (user_id) VALUES (?)", [userId]);
  }

  await audit({ actorId: userId, action: "user.registered", entity: "user", entityId: userId, detail: role });
  await createSession(userId);

  if (role === "caregiver") redirect("/caregiver/profile?welcome=1");
  if (role === "agent") redirect("/client?welcome=1");
  redirect("/client");
}

export async function demoSignIn(formData: FormData) {
  const userId = String(formData.get("userId") ?? "");
  const db = getDb();
  const user = await db.first<{ id: string }>("SELECT id FROM users WHERE id = ?", [userId]);
  if (!user) redirect("/signin?error=Demo%20account%20not%20found");
  await createSession(user.id);
  const roles = await db.all<{ role: Role }>("SELECT role FROM user_roles WHERE user_id = ?", [user.id]);
  redirect(
    homePath({
      id: user.id,
      orgId: "",
      name: "",
      phone: "",
      email: null,
      language: "en",
      status: "active",
      roles: roles.map((r) => r.role),
    }),
  );
}

export async function signOut() {
  await destroySession();
  redirect("/signin");
}

export async function setLang(formData: FormData) {
  const lang = String(formData.get("lang") ?? "en") === "sw" ? "sw" : "en";
  const jar = await cookies();
  jar.set(LANG_COOKIE, lang, { path: "/", maxAge: 31_536_000, sameSite: "lax" });
  const h = await headers();
  const referer = h.get("referer");
  if (referer) {
    try {
      const url = new URL(referer);
      redirect(`${url.pathname}${url.search}`);
    } catch {
      /* fall through */
    }
  }
  redirect("/");
}

export async function switchLanguage(lang: "en" | "sw") {
  const user = await getSessionUser();
  if (user) {
    const db = getDb();
    await db.run("UPDATE users SET language = ? WHERE id = ?", [lang, user.id]);
  }
}
