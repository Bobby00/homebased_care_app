import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getDb } from "../../lib/db";
import { newId, nowIso } from "../../lib/utils";

/**
 * Imported first by every test file. Gives each test process its own SQLite
 * file so parallel test files never share state, and forces the M-Pesa
 * simulator (never the real Daraja endpoints).
 */
const file = path
  .basename(process.argv[1] ?? "zamu-test")
  .replace(/\W+/g, "-")
  .replace(/\.js$/, "");
const dbPath = path.join(os.tmpdir(), `zamu-test-${file}-${process.pid}.db`);
for (const suffix of ["", "-wal", "-shm"]) {
  try {
    fs.rmSync(dbPath + suffix);
  } catch {
    /* not there yet */
  }
}
process.env.ZAMU_DB = dbPath;
process.env.MPESA_PROVIDER = "simulator";

const TABLES = [
  "journal_lines",
  "journal_entries",
  "payments",
  "visits",
  "applications",
  "shifts",
  "care_recipients",
  "caregiver_profiles",
  "client_profiles",
  "agent_profiles",
  "documents",
  "incidents",
  "wellbeing_checkins",
  "ratings",
  "notifications",
  "audit_log",
  "sessions",
  "otp_codes",
  "user_roles",
  "users",
  "organizations",
];

export async function resetAll() {
  const db = getDb();
  for (const table of TABLES) await db.run(`DELETE FROM ${table}`);
}

export type Fixture = {
  orgId: string;
  clientId: string;
  caregiverId: string;
  recipientId: string;
  coordinatorId: string;
};

export async function addUser(input: {
  name?: string;
  phone: string;
  roles?: string[];
  orgId?: string;
}): Promise<string> {
  const db = getDb();
  const id = newId("usr");
  await db.run(
    "INSERT INTO users (id, org_id, phone, name, status, created_at) VALUES (?, ?, ?, ?, 'active', ?)",
    [id, input.orgId ?? "org_test", input.phone, input.name ?? "Test User", nowIso()],
  );
  for (const role of input.roles ?? []) {
    await db.run("INSERT INTO user_roles (user_id, role) VALUES (?, ?)", [id, role]);
  }
  return id;
}

/** Organisation with the brief's default rule numbers. */
export async function seedBase(): Promise<Fixture> {
  const db = getDb();
  await db.run(
    "INSERT INTO organizations (id, name, created_at) VALUES ('org_test', 'Test Agency', ?)",
    [nowIso()],
  );
  const clientId = await addUser({ name: "Mary Client", phone: "254722000001", roles: ["client"] });
  const caregiverId = await addUser({
    name: "Amina Caregiver",
    phone: "254711000001",
    roles: ["caregiver"],
  });
  const coordinatorId = await addUser({
    name: "Grace Coordinator",
    phone: "254700000001",
    roles: ["coordinator"],
  });

  await db.run(
    `INSERT INTO caregiver_profiles (user_id, skills, languages, status, hourly_rate_cents, available_days, created_at)
     VALUES (?, ?, ?, 'active', 30000, '[]', ?)`,
    [caregiverId, JSON.stringify(["elderly"]), JSON.stringify(["English"]), nowIso()],
  );
  await db.run("INSERT INTO client_profiles (user_id, billing_method) VALUES (?, 'mpesa')", [
    clientId,
  ]);

  const recipientId = newId("rec");
  await db.run(
    `INSERT INTO care_recipients (id, client_id, name, address, created_at)
     VALUES (?, ?, 'Mama Njeri', 'Kilimani, Nairobi', ?)`,
    [recipientId, clientId, nowIso()],
  );

  return { orgId: "org_test", clientId, caregiverId, recipientId, coordinatorId };
}

export async function addShift(input: {
  fixture: Fixture;
  startAt: string;
  endAt: string;
  status?: string;
  assignedCaregiverId?: string | null;
  payCents?: number;
  feeCents?: number;
  totalCents?: number;
  address?: string;
}) {
  const db = getDb();
  const id = newId("shf");
  const pay = input.payCents ?? 240000;
  const fee = input.feeCents ?? 36000;
  await db.run(
    `INSERT INTO shifts (id, org_id, client_id, posted_by, care_recipient_id, shift_type,
       start_at, end_at, rate_cents, pay_cents, fee_cents, total_cents, address, status,
       assigned_caregiver_id, created_at)
     VALUES (?, 'org_test', ?, ?, ?, 'day', ?, ?, 30000, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.fixture.clientId,
      input.fixture.clientId,
      input.fixture.recipientId,
      input.startAt,
      input.endAt,
      pay,
      fee,
      input.totalCents ?? pay + fee,
      input.address ?? "Kilimani, Nairobi",
      input.status ?? "open",
      input.assignedCaregiverId ?? null,
      nowIso(),
    ],
  );
  return id;
}

/** A shift in `awaiting_payment` plus its pending STK row. */
export async function addAwaitingPayment(input: {
  fixture: Fixture;
  checkoutRequestId: string;
  amountCents?: number;
  startAt?: string;
  endAt?: string;
}) {
  const amount = input.amountCents ?? 276000;
  const shiftId = await addShift({
    fixture: input.fixture,
    startAt: input.startAt ?? new Date(Date.now() + 86_400_000).toISOString(),
    endAt: input.endAt ?? new Date(Date.now() + 86_400_000 + 4 * 3_600_000).toISOString(),
    status: "awaiting_payment",
    assignedCaregiverId: input.fixture.caregiverId,
    payCents: 240000,
    feeCents: amount - 240000,
    totalCents: amount,
  });
  const paymentId = newId("pay");
  await getDb().run(
    `INSERT INTO payments (id, shift_id, user_id, kind, provider, amount_cents, phone, status,
       checkout_request_id, created_at, updated_at)
     VALUES (?, ?, ?, 'stk', 'simulator', ?, '254722000001', 'pending', ?, ?, ?)`,
    [paymentId, shiftId, input.fixture.clientId, amount, input.checkoutRequestId, nowIso(), nowIso()],
  );
  return { shiftId, paymentId, amountCents: amount };
}

export async function shiftStatus(shiftId: string) {
  const row = await getDb().first<{ status: string }>("SELECT status FROM shifts WHERE id = ?", [
    shiftId,
  ]);
  return row?.status ?? null;
}

export async function paymentRow(paymentId: string) {
  return getDb().first<{ status: string; receipt: string | null; result_code: string | null }>(
    "SELECT status, receipt, result_code FROM payments WHERE id = ?",
    [paymentId],
  );
}

export async function journalLineCount(shiftId: string) {
  const row = await getDb().first<{ n: number }>(
    "SELECT COUNT(*) AS n FROM journal_lines WHERE shift_id = ?",
    [shiftId],
  );
  return row?.n ?? 0;
}

export async function journalLineTotal(shiftId: string) {
  const row = await getDb().first<{ n: number }>(
    "SELECT COALESCE(SUM(amount_cents), 0) AS n FROM journal_lines WHERE shift_id = ?",
    [shiftId],
  );
  return row?.n ?? 0;
}
