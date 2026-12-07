import type { Db } from "./db";
import { addDays, addHours, hoursBetween, nairobiParts } from "./utils";

export type Org = {
  id: string;
  name: string;
  fee_bps: number;
  max_hours_day: number;
  max_hours_week: number;
  min_rest_hours: number;
  travel_buffer_min: number;
  geofence_m: number;
  offer_window_min: number;
  auto_approve_hours: number;
  instant_pay_fee_cents: number;
};

export async function getOrg(db: Db): Promise<Org> {
  const org = await db.first<Org>("SELECT * FROM organizations ORDER BY created_at LIMIT 1");
  if (!org) throw new Error("organisation not configured — run the seed script");
  return org;
}

export type Conflict = { code: string; severity: "block" | "warn"; message: string };

const COMMITTED = ["awaiting_payment", "confirmed", "in_progress", "completed", "approved", "paid"];

function dayKey(iso: string) {
  const p = nairobiParts(iso);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/**
 * Hard rules from the brief: no overlapping bookings, minimum rest between
 * shifts, hard caps on hours per day and week, travel buffer between distant
 * shifts. Returns blocking violations plus softer warnings.
 */
export async function scheduleConflicts(
  db: Db,
  input: {
    caregiverId: string;
    startAt: string;
    endAt: string;
    excludeShiftId?: string;
  },
): Promise<Conflict[]> {
  const org = await getOrg(db);
  const conflicts: Conflict[] = [];
  if (new Date(input.endAt) <= new Date(input.startAt)) {
    conflicts.push({ code: "duration", severity: "block", message: "End time must be after start time." });
    return conflicts;
  }

  const bufferMs = org.travel_buffer_min * 60_000;
  const restMs = org.min_rest_hours * 3_600_000;
  const startMs = new Date(input.startAt).getTime();
  const endMs = new Date(input.endAt).getTime();

  const nearby = await db.all<{
    id: string;
    start_at: string;
    end_at: string;
    address: string;
    status: string;
  }>(
    `SELECT id, start_at, end_at, address, status FROM shifts
     WHERE assigned_caregiver_id = ? AND status IN (${COMMITTED.map(() => "?").join(",")})
       AND id != ? AND end_at > ? AND start_at < ?
     ORDER BY start_at`,
    [
      input.caregiverId,
      ...COMMITTED,
      input.excludeShiftId ?? "",
      addDays(input.startAt, -8),
      addDays(input.endAt, 8),
    ],
  );

  for (const s of nearby) {
    const sStart = new Date(s.start_at).getTime();
    const sEnd = new Date(s.end_at).getTime();
    const overlap = startMs < sEnd && endMs > sStart;
    if (overlap) {
      conflicts.push({
        code: "overlap",
        severity: "block",
        message: `Overlaps a committed shift at ${s.address}.`,
      });
      continue;
    }
    const gap = sStart > endMs ? sStart - endMs : startMs - sEnd;
    if (gap < restMs) {
      conflicts.push({
        code: "rest",
        severity: "block",
        message: `Leaves only ${(gap / 3_600_000).toFixed(1)}h before/after another shift (minimum ${org.min_rest_hours}h rest).`,
      });
    } else if (gap < restMs + bufferMs && s.address.split(",")[0] !== input.startAt) {
      // Travel buffer is advisory when the two locations differ.
      if (s.address !== "") {
        conflicts.push({
          code: "travel",
          severity: "warn",
          message: `Tight turnaround with a shift at ${s.address}. Allow travel time.`,
        });
      }
    }
  }

  // Daily cap (Nairobi calendar day)
  const targetDay = dayKey(input.startAt);
  const dayShifts = await db.all<{ start_at: string; end_at: string }>(
    `SELECT start_at, end_at FROM shifts
     WHERE assigned_caregiver_id = ? AND status IN (${COMMITTED.map(() => "?").join(",")})
       AND id != ? AND start_at >= ? AND start_at < ?`,
    [
      input.caregiverId,
      ...COMMITTED,
      input.excludeShiftId ?? "",
      addDays(input.startAt, -1),
      addDays(input.startAt, 1),
    ],
  );
  const dayHours =
    dayShifts
      .filter((s) => dayKey(s.start_at) === targetDay)
      .reduce((sum, s) => sum + hoursBetween(s.start_at, s.end_at), 0) +
    hoursBetween(input.startAt, input.endAt);
  if (dayHours > org.max_hours_day) {
    conflicts.push({
      code: "daily_cap",
      severity: "block",
      message: `Would total ${dayHours.toFixed(1)}h that day (limit ${org.max_hours_day}h).`,
    });
  }

  const weekShifts = await db.all<{ start_at: string; end_at: string }>(
    `SELECT start_at, end_at FROM shifts
     WHERE assigned_caregiver_id = ? AND status IN (${COMMITTED.map(() => "?").join(",")})
       AND id != ? AND start_at >= ? AND start_at < ?`,
    [
      input.caregiverId,
      ...COMMITTED,
      input.excludeShiftId ?? "",
      addDays(input.startAt, -7),
      addDays(input.startAt, 7),
    ],
  );
  const weekHours =
    weekShifts
      .filter(
        (s) =>
          Math.abs(new Date(s.start_at).getTime() - startMs) <= 7 * 86_400_000,
      )
      .reduce((sum, s) => sum + hoursBetween(s.start_at, s.end_at), 0) +
    hoursBetween(input.startAt, input.endAt);
  if (weekHours > org.max_hours_week) {
    conflicts.push({
      code: "weekly_cap",
      severity: "block",
      message: `Would total ${weekHours.toFixed(0)}h this week (limit ${org.max_hours_week}h).`,
    });
  }

  const profile = await db.first<{ available_days: string; status: string }>(
    "SELECT available_days, status FROM caregiver_profiles WHERE user_id = ?",
    [input.caregiverId],
  );
  if (profile) {
    if (profile.status !== "active") {
      conflicts.push({
        code: "inactive",
        severity: "block",
        message: "Caregiver profile is not active.",
      });
    }
    const days: number[] = JSON.parse(profile.available_days || "[]");
    const p = nairobiParts(input.startAt);
    const map: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    if (days.length > 0 && !days.includes(map[p.weekday])) {
      conflicts.push({
        code: "availability",
        severity: "warn",
        message: "Outside the caregiver's stated availability.",
      });
    }
  }

  if (startMs < Date.now() - 60_000) {
    conflicts.push({ code: "past", severity: "block", message: "This shift starts in the past." });
  }

  return conflicts;
}

export function blocking(conflicts: Conflict[]): Conflict[] {
  return conflicts.filter((c) => c.severity === "block");
}

/** Fatigue warning surfaced before accepting a long or back-to-back shift. */
export function fatigueWarning(conflicts: Conflict[]): string | null {
  const warn = conflicts.find((c) => c.severity === "warn" && (c.code === "travel" || c.code === "availability"));
  return warn ? warn.message : null;
}

export function paymentWindowEnd(org: Org, acceptedAt: string): string {
  return addHours(acceptedAt, Math.max(1, org.offer_window_min / 60));
}
