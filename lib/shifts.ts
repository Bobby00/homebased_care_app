import { getDb, transaction, type Db } from "./db";
import { ACCOUNTS, postEntry } from "./ledger";
import { notify, notifyStaff, audit } from "./notify";
import {
  blocking,
  getOrg,
  paymentWindowEnd,
  scheduleConflicts,
  type Conflict,
  type Org,
} from "./rules";
import { addDays, addHours, addMinutes, hoursBetween, newId, nowIso } from "./utils";

export type ShiftStatus =
  | "open"
  | "offered"
  | "awaiting_payment"
  | "confirmed"
  | "in_progress"
  | "completed"
  | "approved"
  | "paid"
  | "cancelled";

export type Shift = {
  id: string;
  org_id: string;
  client_id: string;
  posted_by: string;
  agent_id: string | null;
  care_recipient_id: string;
  shift_type: string;
  start_at: string;
  end_at: string;
  rate_cents: number;
  pay_cents: number;
  fee_cents: number;
  total_cents: number;
  gender_preference: string;
  skills_required: string;
  notes: string | null;
  address: string;
  county: string | null;
  area: string | null;
  lat: number | null;
  lng: number | null;
  meals_provided: number;
  sleep_arrangement: string | null;
  sleep_break_min: number | null;
  status: ShiftStatus;
  assigned_caregiver_id: string | null;
  recurrence_id: string | null;
  accepted_at: string | null;
  confirmed_at: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  created_at: string;
};

export type Application = {
  id: string;
  shift_id: string;
  caregiver_id: string;
  note: string | null;
  status: "applied" | "offered" | "accepted" | "declined" | "expired" | "withdrawn";
  offer_expires_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ShiftView = {
  shift: Shift;
  recipient: {
    id: string;
    name: string;
    age: number | null;
    gender: string | null;
    conditions: string | null;
    care_plan: string;
    equipment: string;
    emergency_name: string | null;
    emergency_phone: string | null;
    address: string;
    county: string | null;
    area: string | null;
  } | null;
  client: { id: string; name: string; phone: string } | null;
  agent: { id: string; name: string; company: string } | null;
  caregiver:
    | {
        id: string;
        name: string;
        phone: string;
        rating_avg: number;
        rating_count: number;
        skills: string;
        status: string;
      }
    | null;
  visit: VisitRow | null;
  payment: PaymentRow | null;
  applications: Application[];
};

export type VisitRow = {
  id: string;
  shift_id: string;
  caregiver_id: string;
  clock_in_at: string;
  clock_in_lat: number | null;
  clock_in_lng: number | null;
  clock_in_distance_m: number | null;
  clock_in_flag: string | null;
  clock_out_at: string | null;
  checklist: string;
  vitals: string;
  notes: string | null;
  approved_at: string | null;
  approved_by: string | null;
  auto_approved: number;
};

export type PaymentRow = {
  id: string;
  shift_id: string | null;
  user_id: string;
  kind: "stk" | "b2c" | "refund";
  provider: string;
  amount_cents: number;
  phone: string | null;
  status: string;
  checkout_request_id: string | null;
  receipt: string | null;
  result_desc: string | null;
  created_at: string;
};

export function priceShift(org: Org, rateCents: number, startAt: string, endAt: string) {
  const span = hoursBetween(startAt, endAt);
  const payCents = Math.round(rateCents * span);
  const feeCents = Math.round((payCents * org.fee_bps) / 10_000);
  return { span, payCents, feeCents, totalCents: payCents + feeCents };
}

export type NewShiftInput = {
  clientId: string;
  postedBy: string;
  agentId?: string | null;
  careRecipientId: string;
  shiftType: string;
  startAt: string;
  endAt: string;
  rateCents: number;
  genderPreference?: string;
  skillsRequired?: string[];
  notes?: string;
  address: string;
  county?: string | null;
  area?: string | null;
  lat?: number | null;
  lng?: number | null;
  mealsProvided?: boolean;
  sleepArrangement?: string | null;
  sleepBreakMin?: number | null;
  repeat?: { weeks: number; weekdays: number[] } | null;
};

export async function postShift(input: NewShiftInput): Promise<string[]> {
  const db = getDb();
  const org = await getOrg(db);
  if (input.rateCents <= 0) throw new Error("Set a caregiver rate for this shift.");
  const duration = hoursBetween(input.startAt, input.endAt);
  if (duration <= 0) throw new Error("End time must be after start time.");
  if (duration > 24) throw new Error("A single shift cannot exceed 24 hours.");

  const occurrences: { start: string; end: string }[] = [];
  if (input.repeat && input.repeat.weeks > 0 && input.repeat.weekdays.length > 0) {
    const base = new Date(input.startAt);
    for (let w = 0; w < input.repeat.weeks; w += 1) {
      for (const weekday of input.repeat.weekdays) {
        const dayShift = (weekday - base.getUTCDay() + 7) % 7;
        const start = new Date(base.getTime() + (w * 7 + dayShift) * 86_400_000);
        const end = new Date(start.getTime() + duration * 3_600_000);
        if (start.getTime() < Date.now()) continue;
        occurrences.push({ start: start.toISOString(), end: end.toISOString() });
      }
    }
  }
  if (occurrences.length === 0) occurrences.push({ start: input.startAt, end: input.endAt });

  const recurrenceId = occurrences.length > 1 ? newId("rec") : null;
  const ids: string[] = [];

  for (const occ of occurrences) {
    const price = priceShift(org, input.rateCents, occ.start, occ.end);
    const id = newId("shf");
    await db.run(
      `INSERT INTO shifts (id, org_id, client_id, posted_by, agent_id, care_recipient_id, shift_type,
        start_at, end_at, rate_cents, pay_cents, fee_cents, total_cents, gender_preference,
        skills_required, notes, address, county, area, lat, lng, meals_provided, sleep_arrangement,
        sleep_break_min, status, recurrence_id, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        id,
        org.id,
        input.clientId,
        input.postedBy,
        input.agentId ?? null,
        input.careRecipientId,
        input.shiftType,
        occ.start,
        occ.end,
        input.rateCents,
        price.payCents,
        price.feeCents,
        price.totalCents,
        input.genderPreference ?? "any",
        JSON.stringify(input.skillsRequired ?? []),
        input.notes ?? null,
        input.address,
        input.county ?? null,
        input.area ?? null,
        input.lat ?? null,
        input.lng ?? null,
        input.mealsProvided ? 1 : 0,
        input.sleepArrangement ?? null,
        input.sleepBreakMin ?? null,
        "open",
        recurrenceId,
        nowIso(),
      ],
    );
    ids.push(id);
    await audit({
      actorId: input.postedBy,
      action: "shift.posted",
      entity: "shift",
      entityId: id,
      detail: `${input.shiftType} shift at ${input.address}`,
    });
  }

  if (occurrences.length > 1) {
    await notify({
      userId: input.postedBy,
      title: `${occurrences.length} shifts posted`,
      body: "Caregivers can now apply to each shift in the series.",
    });
  }
  return ids;
}

export async function getShift(db: Db, id: string): Promise<Shift | null> {
  return db.first<Shift>("SELECT * FROM shifts WHERE id = ?", [id]);
}

export async function getShiftView(id: string): Promise<ShiftView | null> {
  const db = getDb();
  const shift = await getShift(db, id);
  if (!shift) return null;

  const recipient = await db.first<ShiftView["recipient"]>(
    `SELECT id, name, age, gender, conditions, care_plan, equipment, emergency_name, emergency_phone,
            address, county, area
     FROM care_recipients WHERE id = ?`,
    [shift.care_recipient_id],
  );
  const client = await db.first<{ id: string; name: string; phone: string }>(
    "SELECT id, name, phone FROM users WHERE id = ?",
    [shift.client_id],
  );
  const agent = shift.agent_id
    ? await db.first<{ id: string; name: string; company: string }>(
        `SELECT u.id, u.name, a.company FROM users u JOIN agent_profiles a ON a.user_id = u.id WHERE u.id = ?`,
        [shift.agent_id],
      )
    : null;
  const caregiver = shift.assigned_caregiver_id
    ? await db.first<NonNullable<ShiftView["caregiver"]>>(
        `SELECT u.id, u.name, u.phone, p.rating_avg, p.rating_count, p.skills, p.status
         FROM users u JOIN caregiver_profiles p ON p.user_id = u.id WHERE u.id = ?`,
        [shift.assigned_caregiver_id],
      )
    : null;
  const visit = await db.first<VisitRow>("SELECT * FROM visits WHERE shift_id = ?", [shift.id]);
  const payment = await db.first<PaymentRow>(
    "SELECT * FROM payments WHERE shift_id = ? AND kind = 'stk' ORDER BY created_at DESC LIMIT 1",
    [shift.id],
  );
  const applications = await db.all<Application>(
    "SELECT * FROM applications WHERE shift_id = ? ORDER BY created_at",
    [shift.id],
  );

  return { shift, recipient, client, agent, caregiver, visit, payment, applications };
}

/* ------------------------------------------------------------------ *
 * Applications and offers
 * ------------------------------------------------------------------ */

export async function applyToShift(input: {
  shiftId: string;
  caregiverId: string;
  note?: string;
}): Promise<{ ok: true } | { ok: false; error: string; conflicts?: Conflict[] }> {
  const db = getDb();
  const shift = await getShift(db, input.shiftId);
  if (!shift) return { ok: false, error: "Shift not found." };
  if (shift.status !== "open") return { ok: false, error: "This shift is no longer open." };

  const existing = await db.first<{ id: string }>(
    "SELECT id FROM applications WHERE shift_id = ? AND caregiver_id = ?",
    [input.shiftId, input.caregiverId],
  );
  if (existing) return { ok: false, error: "You have already applied to this shift." };

  const conflicts = await scheduleConflicts(db, {
    caregiverId: input.caregiverId,
    startAt: shift.start_at,
    endAt: shift.end_at,
    excludeShiftId: shift.id,
  });
  const blocks = blocking(conflicts);
  if (blocks.length > 0) {
    return { ok: false, error: blocks[0].message, conflicts };
  }

  await transaction(async (tx) => {
    await tx.run(
      `INSERT INTO applications (id, shift_id, caregiver_id, note, status, created_at, updated_at)
       VALUES (?,?,?,?, 'applied', ?, ?)`,
      [newId("app"), input.shiftId, input.caregiverId, input.note ?? null, nowIso(), nowIso()],
    );
    await audit({
      actorId: input.caregiverId,
      action: "shift.applied",
      entity: "shift",
      entityId: input.shiftId,
    });
  });

  await notify({
    userId: shift.posted_by,
    title: "New caregiver applied",
    body: "Review applicants on the shift page.",
    link: `/client/shifts/${shift.id}`,
    sms: true,
  });
  return { ok: true };
}

export async function listApplicants(db: Db, shiftId: string, caregiverLat?: number | null, caregiverLng?: number | null) {
  const rows = await db.all<{
    id: string;
    caregiver_id: string;
    note: string | null;
    status: string;
    created_at: string;
    name: string;
    phone: string;
    rating_avg: number;
    rating_count: number;
    skills: string;
    county: string | null;
    area: string | null;
    lat: number | null;
    lng: number | null;
    hourly_rate_cents: number;
    status_profile: string;
  }>(
    `SELECT a.id, a.caregiver_id, a.note, a.status, a.created_at, u.name, u.phone,
            p.rating_avg, p.rating_count, p.skills, p.county, p.area, p.lat, p.lng,
            p.hourly_rate_cents, p.status AS status_profile
     FROM applications a
     JOIN users u ON u.id = a.caregiver_id
     JOIN caregiver_profiles p ON p.user_id = a.caregiver_id
     WHERE a.shift_id = ?
     ORDER BY p.rating_avg DESC, a.created_at`,
    [shiftId],
  );
  void caregiverLat;
  void caregiverLng;
  return rows;
}

export async function selectApplicant(input: {
  shiftId: string;
  applicationId: string;
  actorId: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const db = getDb();
  const org = await getOrg(db);
  const shift = await getShift(db, input.shiftId);
  if (!shift) return { ok: false, error: "Shift not found." };
  if (!["open", "offered"].includes(shift.status)) {
    return { ok: false, error: "This shift already has a caregiver or is closed." };
  }
  const app = await db.first<Application>("SELECT * FROM applications WHERE id = ?", [
    input.applicationId,
  ]);
  if (!app || app.shift_id !== shift.id) return { ok: false, error: "Application not found." };

  const conflicts = await scheduleConflicts(db, {
    caregiverId: app.caregiver_id,
    startAt: shift.start_at,
    endAt: shift.end_at,
    excludeShiftId: shift.id,
  });
  const blocks = blocking(conflicts);
  if (blocks.length > 0) return { ok: false, error: blocks[0].message };

  const expiresAt = addMinutes(nowIso(), org.offer_window_min);
  await transaction(async (tx) => {
    if (shift.status === "offered") {
      await tx.run(
        "UPDATE applications SET status = 'declined', updated_at = ? WHERE shift_id = ? AND status = 'offered'",
        [nowIso(), shift.id],
      );
    }
    await tx.run(
      "UPDATE applications SET status = 'offered', offer_expires_at = ?, updated_at = ? WHERE id = ?",
      [expiresAt, nowIso(), app.id],
    );
    await tx.run(
      "UPDATE shifts SET status = 'offered', assigned_caregiver_id = ? WHERE id = ?",
      [app.caregiver_id, shift.id],
    );
    await audit({
      actorId: input.actorId,
      action: "shift.offered",
      entity: "shift",
      entityId: shift.id,
      detail: `Offer to ${app.caregiver_id}`,
    });
  });

  await notify({
    userId: app.caregiver_id,
    title: "You have a shift offer",
    body: `Confirm within ${org.offer_window_min} minutes.`,
    link: "/caregiver/offers",
    sms: true,
  });
  return { ok: true };
}

export async function acceptOffer(input: {
  applicationId: string;
  caregiverId: string;
}): Promise<{ ok: true; paymentId: string; shiftId: string } | { ok: false; error: string }> {
  const db = getDb();
  const org = await getOrg(db);
  const app = await db.first<Application>("SELECT * FROM applications WHERE id = ?", [
    input.applicationId,
  ]);
  if (!app || app.caregiver_id !== input.caregiverId) return { ok: false, error: "Offer not found." };
  if (app.status !== "offered") return { ok: false, error: "This offer is no longer active." };
  if (app.offer_expires_at && new Date(app.offer_expires_at) < new Date()) {
    await expireLapsedOffers(db);
    return { ok: false, error: "This offer has expired." };
  }
  const shift = await getShift(db, app.shift_id);
  if (!shift || shift.status !== "offered") {
    return { ok: false, error: "This shift is no longer available." };
  }

  const conflicts = await scheduleConflicts(db, {
    caregiverId: input.caregiverId,
    startAt: shift.start_at,
    endAt: shift.end_at,
    excludeShiftId: shift.id,
  });
  const blocks = blocking(conflicts);
  if (blocks.length > 0) return { ok: false, error: blocks[0].message };

  await transaction(async (tx) => {
    await tx.run("UPDATE applications SET status = 'accepted', updated_at = ? WHERE id = ?", [
      nowIso(),
      app.id,
    ]);
    await tx.run(
      "UPDATE shifts SET status = 'awaiting_payment', assigned_caregiver_id = ?, accepted_at = ? WHERE id = ?",
      [input.caregiverId, nowIso(), shift.id],
    );
    await audit({
      actorId: input.caregiverId,
      action: "shift.accepted",
      entity: "shift",
      entityId: shift.id,
    });
  });

  const { createStkCollection } = await import("./payments");
  const payment = await createStkCollection({
    shiftId: shift.id,
    payerId: shift.posted_by,
    amountCents: shift.total_cents,
    phone: (await db.first<{ phone: string }>("SELECT phone FROM users WHERE id = ?", [shift.posted_by]))?.phone ?? "",
    holdHours: Math.max(1, org.offer_window_min / 60),
  });

  await notify({
    userId: shift.posted_by,
    title: "Caregiver confirmed — payment needed",
    body: `Pay ${payment.prompt} to lock the shift. Unpaid reservations reopen automatically.`,
    link: `/client/shifts/${shift.id}`,
    sms: true,
  });
  return { ok: true, paymentId: payment.paymentId, shiftId: shift.id };
}

export async function declineOffer(input: {
  applicationId: string;
  caregiverId: string;
}): Promise<{ ok: boolean; error?: string }> {
  const db = getDb();
  const app = await db.first<Application>("SELECT * FROM applications WHERE id = ?", [
    input.applicationId,
  ]);
  if (!app || app.caregiver_id !== input.caregiverId) return { ok: false, error: "Offer not found." };
  if (app.status !== "offered") return { ok: false, error: "This offer is no longer active." };
  const shift = await getShift(db, app.shift_id);
  await transaction(async (tx) => {
    await tx.run("UPDATE applications SET status = 'declined', updated_at = ? WHERE id = ?", [
      nowIso(),
      app.id,
    ]);
    if (shift) {
      await tx.run(
        "UPDATE shifts SET status = 'open', assigned_caregiver_id = NULL WHERE id = ? AND status = 'offered'",
        [shift.id],
      );
    }
  });
  if (shift) {
    await notify({
      userId: shift.posted_by,
      title: "Offer declined",
      body: "The shift is open to applicants again.",
      link: `/client/shifts/${shift.id}`,
    });
  }
  return { ok: true };
}

export async function withdrawApplication(input: { applicationId: string; caregiverId: string }) {
  const db = getDb();
  const app = await db.first<Application>("SELECT * FROM applications WHERE id = ?", [
    input.applicationId,
  ]);
  if (!app || app.caregiver_id !== input.caregiverId) return { ok: false, error: "Not found." };
  if (app.status !== "applied") return { ok: false, error: "You can only withdraw pending applications." };
  await db.run("UPDATE applications SET status = 'withdrawn', updated_at = ? WHERE id = ?", [
    nowIso(),
    app.id,
  ]);
  return { ok: true };
}

/* ------------------------------------------------------------------ *
 * Visit tracking
 * ------------------------------------------------------------------ */

export type Vitals = {
  bp_systolic?: number | null;
  bp_diastolic?: number | null;
  rbs?: number | null;
  spo2?: number | null;
  temp?: number | null;
  pulse?: number | null;
};

export function vitalsFlags(vitals: Vitals): string[] {
  const flags: string[] = [];
  if (vitals.bp_systolic && (vitals.bp_systolic >= 140 || vitals.bp_systolic <= 90))
    flags.push("blood pressure out of range");
  if (vitals.bp_diastolic && (vitals.bp_diastolic >= 90 || vitals.bp_diastolic <= 60))
    flags.push("blood pressure out of range");
  if (vitals.rbs && (vitals.rbs > 11 || vitals.rbs < 4)) flags.push("blood sugar out of range");
  if (vitals.spo2 && vitals.spo2 < 92) flags.push("oxygen saturation low");
  if (vitals.temp && (vitals.temp >= 38 || vitals.temp < 35)) flags.push("temperature out of range");
  if (vitals.pulse && (vitals.pulse > 110 || vitals.pulse < 50)) flags.push("pulse out of range");
  return flags;
}

export async function clockIn(input: {
  shiftId: string;
  caregiverId: string;
  lat?: number | null;
  lng?: number | null;
}): Promise<{ ok: true; visitId: string } | { ok: false; error: string }> {
  const db = getDb();
  const org = await getOrg(db);
  const shift = await getShift(db, input.shiftId);
  if (!shift) return { ok: false, error: "Shift not found." };
  if (shift.assigned_caregiver_id !== input.caregiverId) return { ok: false, error: "Not your shift." };
  if (shift.status !== "confirmed") {
    return { ok: false, error: "This shift is not confirmed yet." };
  }
  const startMs = new Date(shift.start_at).getTime();
  const endMs = new Date(shift.end_at).getTime();
  const now = Date.now();
  if (now < startMs - 30 * 60_000) {
    return { ok: false, error: "You can clock in up to 30 minutes before the shift starts." };
  }
  if (now > endMs) return { ok: false, error: "This shift has already ended." };

  const existing = await db.first("SELECT id FROM visits WHERE shift_id = ?", [shift.id]);
  if (existing) return { ok: false, error: "Already clocked in." };

  let distance: number | null = null;
  if (input.lat != null && input.lng != null && shift.lat != null && shift.lng != null) {
    const { haversineMeters } = await import("./utils");
    distance = haversineMeters(
      { lat: input.lat, lng: input.lng },
      { lat: shift.lat, lng: shift.lng },
    );
  }
  const flags: string[] = [];
  if (distance != null && distance > org.geofence_m) flags.push("outside_geofence");
  if (now > startMs + 15 * 60_000) flags.push("late_clock_in");
  const flag = flags.length ? flags.join(",") : null;

  const visitId = newId("vis");
  await transaction(async (tx) => {
    await tx.run(
      `INSERT INTO visits (id, shift_id, caregiver_id, clock_in_at, clock_in_lat, clock_in_lng,
        clock_in_distance_m, clock_in_flag, created_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [visitId, shift.id, input.caregiverId, nowIso(), input.lat ?? null, input.lng ?? null, distance, flag, nowIso()],
    );
    await tx.run("UPDATE shifts SET status = 'in_progress' WHERE id = ?", [shift.id]);
    await audit({
      actorId: input.caregiverId,
      action: "visit.clock_in",
      entity: "shift",
      entityId: shift.id,
      detail: flag ?? "on site",
    });
  });

  if (flag) {
    await notifyStaff(
      "Clock-in flagged",
      `${flags.includes("outside_geofence") ? "Caregiver clocked in outside the geofence" : "Late clock-in"} on shift at ${shift.address}.`,
      `/coordinator/shifts/${shift.id}`,
    );
  }
  return { ok: true, visitId };
}

export async function clockOut(input: {
  shiftId: string;
  caregiverId: string;
  checklist: Record<string, boolean>;
  vitals: Vitals;
  notes?: string;
}): Promise<{ ok: true; flags: string[] } | { ok: false; error: string }> {
  const db = getDb();
  const shift = await getShift(db, input.shiftId);
  if (!shift || shift.assigned_caregiver_id !== input.caregiverId) {
    return { ok: false, error: "Not your shift." };
  }
  const visit = await db.first<VisitRow>("SELECT * FROM visits WHERE shift_id = ?", [shift.id]);
  if (!visit) return { ok: false, error: "Clock in first." };
  if (visit.clock_out_at) return { ok: false, error: "Already clocked out." };

  const flags = vitalsFlags(input.vitals);
  await transaction(async (tx) => {
    await tx.run(
      "UPDATE visits SET clock_out_at = ?, checklist = ?, vitals = ?, notes = ? WHERE id = ?",
      [nowIso(), JSON.stringify(input.checklist), JSON.stringify(input.vitals), input.notes ?? null, visit.id],
    );
    await tx.run("UPDATE shifts SET status = 'completed' WHERE id = ?", [shift.id]);
    await audit({
      actorId: input.caregiverId,
      action: "visit.clock_out",
      entity: "shift",
      entityId: shift.id,
      detail: flags.join(",") || "visit complete",
    });
  });

  await notify({
    userId: shift.posted_by,
    title: "Visit complete — please approve",
    body: "Approve within 24 hours or the shift auto-approves.",
    link: `/client/shifts/${shift.id}`,
    sms: true,
  });
  if (flags.length) {
    await notifyStaff(
      "Vitals out of range",
      `${flags.join(", ")} recorded at a shift in ${shift.address}.`,
      `/coordinator/shifts/${shift.id}`,
    );
  }
  return { ok: true, flags };
}

export async function missingClockIns(db: Db) {
  return db.all<{ id: string; start_at: string; address: string; caregiver: string; phone: string }>(
    `SELECT s.id, s.start_at, s.address, u.name AS caregiver, u.phone
     FROM shifts s JOIN users u ON u.id = s.assigned_caregiver_id
     WHERE s.status = 'confirmed' AND s.end_at < ? AND s.start_at > ?
       AND NOT EXISTS (SELECT 1 FROM visits v WHERE v.shift_id = s.id)
     ORDER BY s.start_at DESC`,
    [nowIso(), addDays(nowIso(), -14)],
  );
}

/* ------------------------------------------------------------------ *
 * Approval and payout
 * ------------------------------------------------------------------ */

export async function approveShift(input: {
  shiftId: string;
  actorId: string | null;
  auto?: boolean;
}): Promise<{ ok: boolean; error?: string }> {
  const db = getDb();
  const shift = await getShift(db, input.shiftId);
  if (!shift) return { ok: false, error: "Shift not found." };
  if (shift.status !== "completed") {
    return { ok: false, error: "Only completed visits can be approved." };
  }
  const visit = await db.first<VisitRow>("SELECT * FROM visits WHERE shift_id = ?", [shift.id]);
  if (!visit) return { ok: false, error: "No visit record." };

  // Guarded inside the write unit: approving twice must not release funds twice.
  let alreadyApproved = false;
  await transaction(async (tx) => {
    const current = await tx.first<{ status: string }>("SELECT status FROM shifts WHERE id = ?", [
      shift.id,
    ]);
    if (!current || current.status !== "completed") {
      alreadyApproved = true;
      return;
    }
    await tx.run(
      "UPDATE shifts SET status = 'approved' WHERE id = ? AND status = 'completed'",
      [shift.id],
    );
    await tx.run(
      "UPDATE visits SET approved_at = ?, approved_by = ?, auto_approved = ? WHERE id = ?",
      [nowIso(), input.actorId, input.auto ? 1 : 0, visit.id],
    );
    // Release held funds: pay the caregiver, recognise the service fee.
    await postEntry(tx, {
      refType: "shift_release",
      refId: shift.id,
      memo: `Release held funds for shift ${shift.id.slice(0, 10)}`,
      shiftId: shift.id,
      lines: [
        { account: ACCOUNTS.heldForShift, direction: "debit", amountCents: shift.pay_cents + shift.fee_cents },
        { account: ACCOUNTS.caregiverPayable, direction: "credit", amountCents: shift.pay_cents },
        { account: ACCOUNTS.serviceFeeRevenue, direction: "credit", amountCents: shift.fee_cents },
      ],
    });
    await audit({
      actorId: input.actorId,
      action: input.auto ? "shift.auto_approved" : "shift.approved",
      entity: "shift",
      entityId: shift.id,
    });
  });
  if (alreadyApproved) return { ok: true };

  if (shift.assigned_caregiver_id) {
    await notify({
      userId: shift.assigned_caregiver_id,
      title: "Shift approved — earnings payable",
      body: "Your pay is queued for payout within 24 hours.",
      link: "/caregiver/earnings",
      sms: true,
    });
  }
  return { ok: true };
}

export async function autoApproveStale(db: Db): Promise<number> {
  const org = await getOrg(db);
  const cutoff = addHours(nowIso(), -org.auto_approve_hours);
  const stale = await db.all<{ shift_id: string }>(
    `SELECT v.shift_id FROM visits v JOIN shifts s ON s.id = v.shift_id
     WHERE s.status = 'completed' AND v.clock_out_at IS NOT NULL AND v.clock_out_at < ?
       AND v.approved_at IS NULL`,
    [cutoff],
  );
  let count = 0;
  for (const row of stale) {
    const res = await approveShift({ shiftId: row.shift_id, actorId: null, auto: true });
    if (res.ok) count += 1;
  }
  return count;
}

export async function cancelShift(input: {
  shiftId: string;
  actorId: string;
  reason: string;
}): Promise<{ ok: boolean; error?: string; refunded?: boolean }> {
  const db = getDb();
  const shift = await getShift(db, input.shiftId);
  if (!shift) return { ok: false, error: "Shift not found." };
  if (["in_progress", "completed", "approved", "paid", "cancelled"].includes(shift.status)) {
    return { ok: false, error: "This shift can no longer be cancelled here." };
  }

  const paid = shift.status === "confirmed";
  await transaction(async (tx) => {
    await tx.run(
      "UPDATE shifts SET status = 'cancelled', cancelled_at = ?, cancellation_reason = ? WHERE id = ?",
      [nowIso(), input.reason, shift.id],
    );
    await tx.run(
      "UPDATE applications SET status = 'declined', updated_at = ? WHERE shift_id = ? AND status IN ('applied','offered')",
      [nowIso(), shift.id],
    );
    if (paid) {
      await postEntry(tx, {
        refType: "shift_refund",
        refId: shift.id,
        memo: `Refund held funds for cancelled shift ${shift.id.slice(0, 10)}`,
        shiftId: shift.id,
        lines: [
          { account: ACCOUNTS.heldForShift, direction: "debit", amountCents: shift.total_cents },
          { account: ACCOUNTS.refundsOwed, direction: "credit", amountCents: shift.total_cents },
        ],
      });
      await tx.run(
        `INSERT INTO payments (id, shift_id, user_id, kind, provider, amount_cents, phone, status, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [
          newId("pay"),
          shift.id,
          shift.posted_by,
          "refund",
          "simulator",
          shift.total_cents,
          null,
          "owed",
          nowIso(),
          nowIso(),
        ],
      );
    }
    await audit({
      actorId: input.actorId,
      action: "shift.cancelled",
      entity: "shift",
      entityId: shift.id,
      detail: input.reason,
    });
  });

  if (shift.assigned_caregiver_id) {
    await notify({
      userId: shift.assigned_caregiver_id,
      title: "Shift cancelled",
      body: `Reason: ${input.reason}`,
      sms: true,
    });
  }
  return { ok: true, refunded: paid };
}

export async function expireLapsedOffers(db: Db): Promise<number> {
  const now = nowIso();
  const lapsed = await db.all<{ id: string; shift_id: string }>(
    "SELECT id, shift_id FROM applications WHERE status = 'offered' AND offer_expires_at IS NOT NULL AND offer_expires_at < ?",
    [now],
  );
  for (const app of lapsed) {
    await db.run("UPDATE applications SET status = 'expired', updated_at = ? WHERE id = ?", [now, app.id]);
    await db.run(
      "UPDATE shifts SET status = 'open', assigned_caregiver_id = NULL WHERE id = ? AND status = 'offered'",
      [app.shift_id],
    );
  }
  return lapsed.length;
}

/** Reservations that accepted but never paid reopen the shift. */
export async function expireUnpaidReservations(db: Db): Promise<number> {
  const org = await getOrg(db);
  const cutoff = addHours(nowIso(), -Math.max(1, org.offer_window_min / 60));
  const stale = await db.all<{ id: string }>(
    "SELECT id FROM shifts WHERE status = 'awaiting_payment' AND accepted_at < ?",
    [cutoff],
  );
  for (const s of stale) {
    await db.run(
      "UPDATE shifts SET status = 'open', assigned_caregiver_id = NULL, accepted_at = NULL WHERE id = ?",
      [s.id],
    );
    await db.run(
      "UPDATE applications SET status = 'expired', updated_at = ? WHERE shift_id = ? AND status = 'accepted'",
      [nowIso(), s.id],
    );
    await audit({
      actorId: null,
      action: "shift.payment_window_lapsed",
      entity: "shift",
      entityId: s.id,
    });
  }
  return stale.length;
}

let lastSweep = 0;
/** Lazy background maintenance — no cron needed for the pilot. */
export async function sweep(): Promise<void> {
  if (Date.now() - lastSweep < 30_000) return;
  lastSweep = Date.now();
  try {
    const db = getDb();
    await expireLapsedOffers(db);
    await expireUnpaidReservations(db);
    await autoApproveStale(db);
  } catch (error) {
    console.error("sweep failed", error);
  }
}

/* ------------------------------------------------------------------ *
 * Reads for dashboards
 * ------------------------------------------------------------------ */

export async function caregiverOpenShifts(caregiverId: string) {
  const db = getDb();
  const me = await db.first<{ lat: number | null; lng: number | null; skills: string }>(
    "SELECT lat, lng, skills FROM caregiver_profiles WHERE user_id = ?",
    [caregiverId],
  );
  const rows = await db.all<Shift & { recipient_name: string; client_name: string; applied: number }>(
    `SELECT s.*, cr.name AS recipient_name, u.name AS client_name,
       (SELECT COUNT(*) FROM applications a WHERE a.shift_id = s.id AND a.caregiver_id = ?) AS applied
     FROM shifts s
     JOIN care_recipients cr ON cr.id = s.care_recipient_id
     JOIN users u ON u.id = s.client_id
     WHERE s.status = 'open' AND s.start_at > ?
     ORDER BY s.start_at`,
    [caregiverId, nowIso()],
  );
  const { haversineMeters } = await import("./utils");
  return rows
    .map((s) => ({
      ...s,
      distance_m:
        me?.lat != null && me?.lng != null && s.lat != null && s.lng != null
          ? haversineMeters({ lat: me.lat, lng: me.lng }, { lat: s.lat, lng: s.lng })
          : null,
    }))
    .sort((a, b) => (a.distance_m ?? 1e9) - (b.distance_m ?? 1e9));
}

export async function caregiverUpcoming(caregiverId: string) {
  const db = getDb();
  return db.all<Shift & { recipient_name: string; area: string | null; payment_status: string | null }>(
    `SELECT s.*, cr.name AS recipient_name, s.area,
       (SELECT status FROM payments p WHERE p.shift_id = s.id AND p.kind='stk' ORDER BY p.created_at DESC LIMIT 1) AS payment_status
     FROM shifts s JOIN care_recipients cr ON cr.id = s.care_recipient_id
     WHERE s.assigned_caregiver_id = ? AND s.status IN ('offered','awaiting_payment','confirmed','in_progress','completed')
     ORDER BY s.start_at`,
    [caregiverId],
  );
}

export async function caregiverEarnings(caregiverId: string) {
  const db = getDb();
  const rows = await db.all<{
    shift_id: string;
    start_at: string;
    address: string;
    status: ShiftStatus;
    pay_cents: number;
    recipient_name: string;
    approved_at: string | null;
  }>(
    `SELECT s.id AS shift_id, s.start_at, s.address, s.status, s.pay_cents,
            cr.name AS recipient_name, v.approved_at
     FROM shifts s
     JOIN care_recipients cr ON cr.id = s.care_recipient_id
     LEFT JOIN visits v ON v.shift_id = s.id
     WHERE s.assigned_caregiver_id = ? AND s.status IN ('approved','paid')
     ORDER BY s.start_at DESC`,
    [caregiverId],
  );
  const payable = rows.filter((r) => r.status === "approved").reduce((s, r) => s + r.pay_cents, 0);
  const paid = rows.filter((r) => r.status === "paid").reduce((s, r) => s + r.pay_cents, 0);
  return { rows, payable, paid };
}

export async function clientShifts(clientId: string) {
  const db = getDb();
  return db.all<Shift & { recipient_name: string; applicant_count: number; caregiver_name: string | null }>(
    `SELECT s.*, cr.name AS recipient_name,
       (SELECT COUNT(*) FROM applications a WHERE a.shift_id = s.id AND a.status = 'applied') AS applicant_count,
       (SELECT u.name FROM users u WHERE u.id = s.assigned_caregiver_id) AS caregiver_name
     FROM shifts s JOIN care_recipients cr ON cr.id = s.care_recipient_id
     WHERE s.posted_by = ? OR s.client_id = ?
     ORDER BY s.start_at DESC`,
    [clientId, clientId],
  );
}

export async function openOffers(caregiverId: string) {
  const db = getDb();
  return db.all<
    Application & {
      start_at: string;
      end_at: string;
      address: string;
      pay_cents: number;
      recipient_name: string;
      client_name: string;
      peak_status: string;
    }
  >(
    `SELECT a.*, s.start_at, s.end_at, s.address, s.pay_cents, cr.name AS recipient_name,
            u.name AS client_name, s.status AS peak_status
     FROM applications a
     JOIN shifts s ON s.id = a.shift_id
     JOIN care_recipients cr ON cr.id = s.care_recipient_id
     JOIN users u ON u.id = s.client_id
     WHERE a.caregiver_id = ? AND a.status = 'offered' AND a.offer_expires_at > ?
     ORDER BY a.offer_expires_at`,
    [caregiverId, nowIso()],
  );
}
