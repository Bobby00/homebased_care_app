/**
 * Seeds a fresh pilot database. Destroys and rebuilds db/zamu.db.
 * Run: npm run seed
 */
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

const DB_PATH = process.env.ZAMU_DB ?? path.join(process.cwd(), "db", "zamu.db");
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
for (const suffix of ["", "-wal", "-shm"]) {
  if (fs.existsSync(DB_PATH + suffix)) fs.rmSync(DB_PATH + suffix);
}

const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");
db.exec(fs.readFileSync(path.join(process.cwd(), "db", "schema.sql"), "utf8"));

let counter = 0;
const id = (prefix) => `${prefix}_${Date.now().toString(36)}${(counter++).toString(36)}${Math.floor(Math.random() * 1000)}`;
const iso = (msFromNow = 0) => new Date(Date.now() + msFromNow).toISOString();
const hours = (h) => h * 3_600_000;
const days = (d) => d * 86_400_000;

const ORG = "org_mlezi";
const FEE_BPS = 1500;

const insert = (table, row) => {
  const cols = Object.keys(row);
  db.prepare(
    `INSERT INTO ${table} (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`,
  ).run(...cols.map((c) => row[c]));
};

function post(refType, refId, memo, shiftId, lines) {
  const debits = lines.filter((l) => l.direction === "debit").reduce((s, l) => s + l.amount, 0);
  const credits = lines.filter((l) => l.direction === "credit").reduce((s, l) => s + l.amount, 0);
  if (debits !== credits) throw new Error(`unbalanced seed entry ${memo}: ${debits} vs ${credits}`);
  const entryId = id("je");
  insert("journal_entries", { id: entryId, ref_type: refType, ref_id: refId, memo, created_at: iso() });
  for (const line of lines) {
    insert("journal_lines", {
      id: id("jl"),
      entry_id: entryId,
      account: line.account,
      direction: line.direction,
      amount_cents: line.amount,
      shift_id: shiftId ?? null,
      created_at: iso(),
    });
  }
}

function price(rate, startAt, endAt) {
  const span = (new Date(endAt) - new Date(startAt)) / 3_600_000;
  const pay = Math.round(rate * span);
  const fee = Math.round((pay * FEE_BPS) / 10_000);
  return { span, pay, fee, total: pay + fee };
}

/* ------------------------------- org ------------------------------- */
insert("organizations", {
  id: ORG,
  name: "Mlezi Care Foundation",
  fee_bps: FEE_BPS,
  max_hours_day: 10,
  max_hours_week: 48,
  min_rest_hours: 8,
  travel_buffer_min: 30,
  geofence_m: 150,
  offer_window_min: 120,
  auto_approve_hours: 24,
  instant_pay_fee_cents: 5000,
  created_at: iso(-days(120)),
});

/* ------------------------------ users ------------------------------ */
function user(idBase, name, phone, roles, extra = {}) {
  insert("users", {
    id: idBase,
    org_id: ORG,
    phone,
    email: extra.email ?? null,
    name,
    language: extra.language ?? "en",
    status: "active",
    created_at: extra.createdAt ?? iso(-days(40)),
  });
  for (const role of roles) insert("user_roles", { user_id: idBase, role });
}

user("usr_coord", "Grace Otieno", "254700000001", ["coordinator"], { email: "grace@mlezicare.org" });
user("usr_admin", "Samuel Mwangi", "254700000002", ["admin", "coordinator"], {
  email: "samuel@mlezicare.org",
});

const caregivers = [
  {
    id: "usr_amina",
    name: "Amina Wanjiru",
    phone: "254711000001",
    county: "Nairobi",
    area: "Kileleshwa",
    lat: -1.286,
    lng: 36.784,
    rate: 30000,
    skills: ["Elderly care", "Dementia", "Palliative"],
    languages: ["English", "Kiswahili"],
    status: "active",
    rating: 4.8,
    ratingCount: 4,
    bio: "Seven years caring for older adults with dementia. Calm with transfers and medication routines.",
    days: [1, 2, 3, 4, 5],
  },
  {
    id: "usr_peter",
    name: "Peter Kamau",
    phone: "254711000002",
    county: "Nairobi",
    area: "Kibera",
    lat: -1.3133,
    lng: 36.789,
    rate: 25000,
    skills: ["Post-surgery", "Elderly care"],
    languages: ["English", "Kiswahili"],
    status: "active",
    rating: 4.5,
    ratingCount: 2,
    bio: "Former theatre assistant. Comfortable with wound care, mobility and vitals.",
    days: [0, 1, 2, 3, 4, 5, 6],
  },
  {
    id: "usr_joseph",
    name: "Joseph Mutua",
    phone: "254711000003",
    county: "Nairobi",
    area: "Embakasi",
    lat: -1.3236,
    lng: 36.8956,
    rate: 26000,
    skills: ["Night care", "Elderly care", "Child / special needs"],
    languages: ["Kiswahili"],
    status: "active",
    rating: 4.2,
    ratingCount: 3,
    bio: "Night shifts and live-in cover. Speaks Kiswahili at home.",
    days: [1, 2, 3, 4, 5, 6],
  },
  {
    id: "usr_faith",
    name: "Faith Njoki",
    phone: "254711000004",
    county: "Nairobi",
    area: "Kayole",
    lat: -1.2726,
    lng: 36.9073,
    rate: 22000,
    skills: ["Child / special needs", "Elderly care"],
    languages: ["English", "Kiswahili"],
    status: "pending",
    rating: 0,
    ratingCount: 0,
    bio: "New to the roster — waiting for document review.",
    days: [1, 2, 3, 4, 5],
  },
];

for (const c of caregivers) {
  user(c.id, c.name, c.phone, ["caregiver"], { createdAt: iso(-days(30)) });
  insert("caregiver_profiles", {
    user_id: c.id,
    gender: c.name === "Amina Wanjiru" || c.name === "Faith Njoki" ? "female" : "male",
    bio: c.bio,
    skills: JSON.stringify(c.skills),
    languages: JSON.stringify(c.languages),
    county: c.county,
    area: c.area,
    lat: c.lat,
    lng: c.lng,
    hourly_rate_cents: c.rate,
    status: c.status,
    rating_avg: c.rating,
    rating_count: c.ratingCount,
    agreement_signed_at: c.status === "active" ? iso(-days(28)) : null,
    training_badge: c.status === "active" ? 1 : 0,
    available_days: JSON.stringify(c.days),
    available_from: "07:00",
    available_to: "19:00",
    approved_by: c.status === "active" ? "usr_coord" : null,
    approved_at: c.status === "active" ? iso(-days(25)) : null,
    created_at: iso(-days(30)),
  });
}

user("usr_client", "Mary Wambui", "254722000001", ["client"], { createdAt: iso(-days(20)) });
insert("client_profiles", { user_id: "usr_client", billing_method: "mpesa" });

user("usr_agent", "Chris Odhiambo", "254733000001", ["agent"], { createdAt: iso(-days(60)) });
insert("agent_profiles", {
  user_id: "usr_agent",
  company: "CareBridge Referrals Ltd",
  reg_no: "PVT-2021-88921",
  kra_pin: "P051234567X",
  agent_type: "referral",
  commission_bps: 300,
  status: "active",
  approved_by: "usr_admin",
  approved_at: iso(-days(55)),
  wallet_cents: 5000000,
  created_at: iso(-days(60)),
});

user("usr_agent2", "Halima Yusuf", "254733000002", ["agent"], { createdAt: iso(-days(2)) });
insert("agent_profiles", {
  user_id: "usr_agent2",
  company: "Nyalife Home Nursing",
  reg_no: "PVT-2024-11220",
  kra_pin: "P059876543Y",
  agent_type: "facility",
  status: "pending",
  wallet_cents: 0,
  created_at: iso(-days(2)),
});

/* --------------------------- documents ----------------------------- */
const CAREGIVER_DOCS = [
  "national_id",
  "good_conduct",
  "training",
  "cv",
  "reference",
  "agreement",
];

for (const c of caregivers) {
  for (const type of CAREGIVER_DOCS) {
    const pending = c.status === "pending" && (type === "training" || type === "reference");
    const expiringSoon = c.id === "usr_joseph" && type === "good_conduct";
    insert("documents", {
      id: id("doc"),
      owner_id: c.id,
      type,
      file_name: `${type}-${c.name.split(" ")[0].toLowerCase()}.pdf`,
      mime: "application/pdf",
      size_bytes: 182_000,
      content: null,
      status: pending ? "pending" : "approved",
      reviewer_id: pending ? null : "usr_coord",
      reviewed_at: pending ? null : iso(-days(24)),
      review_note: pending ? null : "Checked against original.",
      issued_at: iso(-days(400)),
      expires_at: expiringSoon ? iso(days(20)) : type === "good_conduct" ? iso(days(240)) : null,
      created_at: iso(-days(29)),
    });
  }
}

insert("documents", {
  id: id("doc"),
  owner_id: "usr_agent2",
  type: "registration",
  file_name: "nyalife-registration.pdf",
  mime: "application/pdf",
  size_bytes: 210_400,
  content: null,
  status: "pending",
  created_at: iso(-days(2)),
});

/* ------------------------ care recipients -------------------------- */
const recipients = [
  {
    id: "rcp_grace",
    client: "usr_client",
    agent: null,
    name: "Grace Wambui",
    age: 78,
    gender: "female",
    address: "Rhapta Road, Kilimani, Nairobi",
    county: "Nairobi",
    area: "Kilimani",
    lat: -1.2906,
    lng: 36.7817,
    conditions: "Dementia (moderate), hypertension, reduced mobility",
    tasks: [
      "Meals and hydration",
      "Medication reminder",
      "Bathing and dressing",
      "Mobility support",
      "Blood pressure check",
      "Company and conversation",
    ],
    emergency: ["Mary Wambui (daughter)", "254722000001"],
    equipment: ["BP machine", "Walking frame"],
  },
  {
    id: "rcp_samuel",
    client: "usr_client",
    agent: null,
    name: "Samuel Kariuki",
    age: 72,
    gender: "male",
    address: "Elimu Road, Lavington, Nairobi",
    county: "Nairobi",
    area: "Lavington",
    lat: -1.2765,
    lng: 36.769,
    conditions: "Post hip-replacement, diabetes",
    tasks: ["Meals", "Wound observation", "Mobility exercises", "Blood sugar check", "Medication"],
    emergency: ["Mary Wambui (sister)", "254722000001"],
    equipment: ["Glucometer", "BP machine"],
  },
  {
    id: "rcp_esther",
    client: "usr_client",
    agent: "usr_agent",
    name: "Esther Nyambura",
    age: 84,
    gender: "female",
    address: "Mbaazi Avenue, Kilimani, Nairobi",
    county: "Nairobi",
    area: "Kilimani",
    lat: -1.2931,
    lng: 36.7869,
    conditions: "Palliative care, needs night cover",
    tasks: ["Night observation", "Pain relief reminder", "Repositioning", "Hydration"],
    emergency: ["CareBridge desk", "254733000001"],
    equipment: [],
  },
];

for (const r of recipients) {
  insert("care_recipients", {
    id: r.id,
    client_id: r.client,
    agent_id: r.agent,
    name: r.name,
    age: r.age,
    gender: r.gender,
    address: r.address,
    county: r.county,
    area: r.area,
    lat: r.lat,
    lng: r.lng,
    conditions: r.conditions,
    care_plan: JSON.stringify({ tasks: r.tasks }),
    emergency_name: r.emergency[0],
    emergency_phone: r.emergency[1],
    equipment: JSON.stringify(r.equipment),
    created_at: iso(-days(18)),
  });
}

/* ------------------------------ shifts ----------------------------- */
function createShift(opts) {
  const p = price(opts.rate, opts.start, opts.end);
  const shiftId = id("shf");
  insert("shifts", {
    id: shiftId,
    org_id: ORG,
    client_id: opts.client ?? "usr_client",
    posted_by: opts.postedBy ?? "usr_client",
    agent_id: opts.agent ?? null,
    care_recipient_id: opts.recipient,
    shift_type: opts.type ?? "day",
    start_at: opts.start,
    end_at: opts.end,
    rate_cents: opts.rate,
    pay_cents: p.pay,
    fee_cents: p.fee,
    total_cents: p.total,
    gender_preference: opts.genderPreference ?? "any",
    skills_required: JSON.stringify(opts.skills ?? []),
    notes: opts.notes ?? null,
    address: opts.address,
    county: "Nairobi",
    area: opts.area ?? null,
    lat: opts.lat ?? null,
    lng: opts.lng ?? null,
    meals_provided: opts.meals ? 1 : 0,
    sleep_arrangement: opts.sleep ?? null,
    sleep_break_min: opts.sleepBreak ?? null,
    status: opts.status,
    assigned_caregiver_id: opts.caregiver ?? null,
    recurrence_id: null,
    accepted_at: opts.acceptedAt ?? null,
    confirmed_at: opts.confirmedAt ?? null,
    cancelled_at: null,
    cancellation_reason: null,
    created_at: opts.createdAt ?? iso(-days(2)),
  });
  return { id: shiftId, ...p };
}

function addApplication(shiftId, caregiverId, status, note, offerExpiresAt = null) {
  insert("applications", {
    id: id("app"),
    shift_id: shiftId,
    caregiver_id: caregiverId,
    note,
    status,
    offer_expires_at: offerExpiresAt,
    created_at: iso(-hours(6)),
    updated_at: iso(-hours(2)),
  });
}

function holdEntry(shiftId, amount, receipt) {
  const paymentId = id("pay");
  insert("payments", {
    id: paymentId,
    shift_id: shiftId,
    user_id: "usr_client",
    kind: "stk",
    provider: "simulator",
    amount_cents: amount,
    phone: "254722000001",
    status: "success",
    checkout_request_id: `ws_CO_${paymentId}`,
    receipt,
    result_code: "0",
    result_desc: "The service request is processed successfully.",
    created_at: iso(-days(1)),
    updated_at: iso(-days(1)),
  });
  post("payment", paymentId, "Prepaid shift", shiftId, [
    { account: "mpesa_cash", direction: "debit", amount },
    { account: "held_for_shift", direction: "credit", amount },
  ]);
  return paymentId;
}

function releaseEntry(shiftId, pay, fee) {
  post("shift_release", shiftId, "Release held funds", shiftId, [
    { account: "held_for_shift", direction: "debit", amount: pay + fee },
    { account: "caregiver_payable", direction: "credit", amount: pay },
    { account: "service_fee_revenue", direction: "credit", amount: fee },
  ]);
}

function payoutEntry(shiftId, caregiverId, pay, receipt) {
  const paymentId = id("pay");
  insert("payments", {
    id: paymentId,
    shift_id: shiftId,
    user_id: caregiverId,
    kind: "b2c",
    provider: "simulator",
    amount_cents: pay,
    status: "success",
    receipt,
    result_desc: "Simulated B2C payout",
    created_at: iso(-days(3)),
    updated_at: iso(-days(3)),
  });
  post("payout", paymentId, "B2C payout", shiftId, [
    { account: "caregiver_payable", direction: "debit", amount: pay },
    { account: "mpesa_cash", direction: "credit", amount: pay },
  ]);
}

// 1) Confirmed shift happening now — caregiver can clock in.
const nowShift = createShift({
  recipient: "rcp_grace",
  start: iso(-hours(1)),
  end: iso(hours(7)),
  rate: 30000,
  status: "confirmed",
  caregiver: "usr_amina",
  skills: ["Dementia", "Elderly care"],
  address: "Rhapta Road, Kilimani, Nairobi",
  area: "Kilimani",
  lat: -1.2906,
  lng: 36.7817,
  meals: true,
  notes: "Daughter works from home. Please keep the gate locked.",
  confirmedAt: iso(-hours(20)),
  acceptedAt: iso(-hours(21)),
  createdAt: iso(-days(1)),
});
holdEntry(nowShift.id, nowShift.total, "SJ41KD9QX2");
addApplication(nowShift.id, "usr_amina", "accepted", "Available and nearby.", iso(-hours(20)));

// 2) Open shift tomorrow with two applicants.
const openShift = createShift({
  recipient: "rcp_grace",
  start: iso(days(1)),
  end: iso(days(1) + hours(8)),
  rate: 30000,
  status: "open",
  skills: ["Dementia", "Elderly care"],
  address: "Rhapta Road, Kilimani, Nairobi",
  area: "Kilimani",
  lat: -1.2906,
  lng: 36.7817,
  meals: true,
  notes: "Needs help with transfers. Speaks Kiswahili at home.",
});
addApplication(openShift.id, "usr_peter", "applied", "I live 3 km away and can start early.");
addApplication(openShift.id, "usr_joseph", "applied", "Free all day tomorrow.");

// 3) Offered shift — waiting on the caregiver.
const offeredShift = createShift({
  recipient: "rcp_samuel",
  start: iso(days(2)),
  end: iso(days(2) + hours(6)),
  rate: 26000,
  status: "offered",
  caregiver: "usr_peter",
  skills: ["Post-surgery"],
  address: "Elimu Road, Lavington, Nairobi",
  area: "Lavington",
  lat: -1.2765,
  lng: 36.769,
  notes: "Blood sugar check before lunch.",
  createdAt: iso(-hours(5)),
});
addApplication(offeredShift.id, "usr_peter", "offered", "Happy to cover.", iso(hours(1.5)));

// 4) Accepted, client has not paid yet.
const awaitingShift = createShift({
  recipient: "rcp_esther",
  start: iso(days(3)),
  end: iso(days(3) + hours(12)),
  rate: 26000,
  type: "night",
  status: "awaiting_payment",
  caregiver: "usr_joseph",
  agent: "usr_agent",
  postedBy: "usr_agent",
  skills: ["Night care"],
  address: "Mbaazi Avenue, Kilimani, Nairobi",
  area: "Kilimani",
  lat: -1.2931,
  lng: 36.7869,
  meals: true,
  sleep: "Guest room with mattress and bedding",
  sleepBreak: 480,
  acceptedAt: iso(-hours(1)),
  createdAt: iso(-hours(9)),
});
addApplication(awaitingShift.id, "usr_joseph", "accepted", "Night cover is fine.", iso(-hours(1)));
insert("payments", {
  id: id("pay"),
  shift_id: awaitingShift.id,
  user_id: "usr_agent",
  kind: "stk",
  provider: "simulator",
  amount_cents: awaitingShift.total,
  phone: "254733000001",
  status: "pending",
  checkout_request_id: `ws_CO_${awaitingShift.id}`,
  merchant_request_id: `MR_${awaitingShift.id}`,
  created_at: iso(-hours(1)),
  updated_at: iso(-hours(1)),
});

// 5) Completed yesterday, waiting for client approval.
const completedShift = createShift({
  recipient: "rcp_samuel",
  start: iso(-days(1) - hours(8)),
  end: iso(-days(1)),
  rate: 26000,
  status: "completed",
  caregiver: "usr_peter",
  skills: ["Post-surgery"],
  address: "Elimu Road, Lavington, Nairobi",
  area: "Lavington",
  lat: -1.2765,
  lng: 36.769,
  confirmedAt: iso(-days(2)),
  acceptedAt: iso(-days(2)),
  createdAt: iso(-days(3)),
});
holdEntry(completedShift.id, completedShift.total, "SJ38LM2PP1");
addApplication(completedShift.id, "usr_peter", "accepted", null);
insert("visits", {
  id: id("vis"),
  shift_id: completedShift.id,
  caregiver_id: "usr_peter",
  clock_in_at: iso(-days(1) - hours(8)),
  clock_in_lat: -1.2766,
  clock_in_lng: 36.7692,
  clock_in_distance_m: 32,
  clock_in_flag: null,
  clock_out_at: iso(-days(1)),
  checklist: JSON.stringify({
    Meals: true,
    "Wound observation": true,
    "Mobility exercises": true,
    "Blood sugar check": true,
    Medication: true,
  }),
  vitals: JSON.stringify({ bp_systolic: 148, bp_diastolic: 92, rbs: 9.4, spo2: 96, temp: 36.7, pulse: 82 }),
  notes: "Blood pressure slightly high, reported to the daughter. Walked to the veranda twice.",
  approved_at: null,
  approved_by: null,
  auto_approved: 0,
  created_at: iso(-days(1) - hours(8)),
});

// 6) Approved this morning — payable.
const approvedShift = createShift({
  recipient: "rcp_grace",
  start: iso(-days(2) - hours(8)),
  end: iso(-days(2)),
  rate: 30000,
  status: "approved",
  caregiver: "usr_amina",
  skills: ["Dementia"],
  address: "Rhapta Road, Kilimani, Nairobi",
  area: "Kilimani",
  lat: -1.2906,
  lng: 36.7817,
  confirmedAt: iso(-days(3)),
  acceptedAt: iso(-days(3)),
  createdAt: iso(-days(4)),
});
holdEntry(approvedShift.id, approvedShift.total, "SJ35QP7RR4");
releaseEntry(approvedShift.id, approvedShift.pay, approvedShift.fee);
addApplication(approvedShift.id, "usr_amina", "accepted", null);
insert("visits", {
  id: id("vis"),
  shift_id: approvedShift.id,
  caregiver_id: "usr_amina",
  clock_in_at: iso(-days(2) - hours(8)),
  clock_in_lat: -1.2905,
  clock_in_lng: 36.7816,
  clock_in_distance_m: 18,
  clock_in_flag: null,
  clock_out_at: iso(-days(2)),
  checklist: JSON.stringify({
    "Meals and hydration": true,
    "Medication reminder": true,
    "Bathing and dressing": true,
    "Mobility support": true,
    "Blood pressure check": true,
    "Company and conversation": true,
  }),
  vitals: JSON.stringify({ bp_systolic: 128, bp_diastolic: 78, spo2: 97, temp: 36.6, pulse: 74 }),
  notes: "Good day. Ate all meals and walked in the garden.",
  approved_at: iso(-hours(6)),
  approved_by: "usr_client",
  auto_approved: 0,
  created_at: iso(-days(2) - hours(8)),
});

// 7) Paid history + ratings.
const history = [
  { start: iso(-days(6) - hours(8)), end: iso(-days(6)), stars: 5, comment: "Very patient and punctual." },
  { start: iso(-days(9) - hours(8)), end: iso(-days(9)), stars: 4, comment: "Good with mum, arrived a little late." },
  { start: iso(-days(13) - hours(8)), end: iso(-days(13)), stars: 5, comment: "Excellent, thank you." },
];

history.forEach((entry, index) => {
  const shift = createShift({
    recipient: "rcp_grace",
    start: entry.start,
    end: entry.end,
    rate: 30000,
    status: "paid",
    caregiver: "usr_amina",
    skills: ["Elderly care"],
    address: "Rhapta Road, Kilimani, Nairobi",
    area: "Kilimani",
    lat: -1.2906,
    lng: 36.7817,
    confirmedAt: entry.start,
    acceptedAt: entry.start,
    createdAt: iso(-days(15)),
  });
  holdEntry(shift.id, shift.total, `SJ3${index}HIST${index}`);
  releaseEntry(shift.id, shift.pay, shift.fee);
  payoutEntry(shift.id, "usr_amina", shift.pay, `SJ4${index}PAY${index}`);
  addApplication(shift.id, "usr_amina", "accepted", null);
  insert("visits", {
    id: id("vis"),
    shift_id: shift.id,
    caregiver_id: "usr_amina",
    clock_in_at: entry.start,
    clock_in_lat: -1.2906,
    clock_in_lng: 36.7817,
    clock_in_distance_m: 12,
    clock_in_flag: null,
    clock_out_at: entry.end,
    checklist: JSON.stringify({ "Meals and hydration": true, "Medication reminder": true }),
    vitals: JSON.stringify({ bp_systolic: 126, bp_diastolic: 80 }),
    notes: "Routine visit, nothing to report.",
    approved_at: entry.end,
    approved_by: "usr_client",
    auto_approved: 1,
    created_at: entry.start,
  });
  insert("ratings", {
    id: id("rat"),
    shift_id: shift.id,
    rater_id: "usr_client",
    ratee_id: "usr_amina",
    stars: entry.stars,
    comment: entry.comment,
    created_at: entry.end,
  });
});

// 8) Urgent open night shift nobody has taken yet.
createShift({
  recipient: "rcp_esther",
  start: iso(days(4)),
  end: iso(days(4) + hours(12)),
  rate: 28000,
  type: "night",
  status: "open",
  agent: "usr_agent",
  postedBy: "usr_agent",
  skills: ["Night care", "Palliative"],
  address: "Mbaazi Avenue, Kilimani, Nairobi",
  area: "Kilimani",
  lat: -1.2931,
  lng: 36.7869,
  meals: true,
  sleep: "Guest room with bedding",
  sleepBreak: 480,
  notes: "Palliative night cover. Family is present.",
  createdAt: iso(-hours(10)),
});

/* ------------------------ agent wallet ----------------------------- */
post("wallet_topup", "seed_topup", "Agent wallet top-up (seed)", null, [
  { account: "mpesa_cash", direction: "debit", amount: 5000000 },
  { account: "agent_wallet:usr_agent", direction: "credit", amount: 5000000 },
]);

/* ------------------------- wellbeing ------------------------------- */
insert("wellbeing_checkins", {
  id: id("wb"),
  caregiver_id: "usr_joseph",
  score: 2,
  comment: "Two night shifts in a row this week and the family is difficult.",
  created_at: iso(-days(2)),
});
insert("wellbeing_checkins", {
  id: id("wb"),
  caregiver_id: "usr_amina",
  score: 4,
  comment: "Good week.",
  created_at: iso(-days(3)),
});

/* -------------------------- incidents ------------------------------ */
insert("incidents", {
  id: id("inc"),
  shift_id: null,
  reporter_id: "usr_joseph",
  type: "mistreatment",
  severity: "urgent",
  details:
    "A family member spoke to me harshly and refused to let me take my break. I do not want to return to that household.\nLive location: https://maps.google.com/?q=-1.2931,36.7869",
  status: "open",
  coordinator_note: null,
  created_at: iso(-hours(20)),
  resolved_at: null,
});
insert("incidents", {
  id: id("inc"),
  shift_id: null,
  reporter_id: "usr_peter",
  type: "medication_error",
  severity: "normal",
  details: "Client had already taken her morning dose before I arrived; skipped the second reminder.",
  status: "resolved",
  coordinator_note: "Called daughter, medication chart updated and reprinted.",
  created_at: iso(-days(8)),
  resolved_at: iso(-days(7)),
});

/* ------------------------ notifications ---------------------------- */
const notices = [
  ["usr_amina", "Shift offer", "You have a shift offer for tomorrow.", "/caregiver/offers"],
  ["usr_client", "Visit complete — please approve", "Peter finished yesterday's visit.", "/client"],
  ["usr_coord", "Burnout risk flagged", "Joseph reported a low mood score.", "/coordinator/queue"],
  ["usr_amina", "Paid KSh 2,400", "M-Pesa receipt SJ40PAY0.", "/caregiver/earnings"],
];
for (const [userId, title, body, link] of notices) {
  insert("notifications", {
    id: id("ntf"),
    user_id: userId,
    channel: "in_app",
    title,
    body,
    link,
    read_at: null,
    created_at: iso(-hours(4)),
  });
}

/* --------------------------- audit -------------------------------- */
const audits = [
  ["usr_coord", "caregiver.approve", "user", "usr_amina", "Documents verified"],
  ["usr_client", "shift.posted", "shift", nowShift.id, "Routine day shift"],
  ["usr_coord", "document.approved", "document", null, "good_conduct"],
  ["system", "payment.confirmed", "shift", completedShift.id, "KSh 2,392 receipt SJ38LM2PP1"],
];
for (const [actor, action, entity, entityId, detail] of audits) {
  insert("audit_log", {
    id: id("aud"),
    actor_id: actor === "system" ? null : actor,
    action,
    entity,
    entity_id: entityId,
    detail,
    created_at: iso(-hours(7)),
  });
}

const summary = db
  .prepare("SELECT (SELECT COUNT(*) FROM shifts) AS shifts, (SELECT COUNT(*) FROM users) AS users")
  .get();

console.log(`Seeded ${summary.shifts} shifts for ${summary.users} users.`);
console.log("Demo accounts (sign-in page has one-tap access):");
console.log("  Coordinator  Grace Otieno   0700 000 001");
console.log("  Client       Mary Wambui    0722 000 001");
console.log("  Caregiver    Amina Wanjiru  0711 000 001");
console.log("  Caregiver    Joseph Mutua   0711 000 003");
console.log("  Agent        Chris Odhiambo 0733 000 001");
db.close();
