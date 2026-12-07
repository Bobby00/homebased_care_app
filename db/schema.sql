-- Zamu Care — pilot schema (SQLite / D1 compatible)
-- Every table is scoped to an organisation_id via users.org_id, so the app can
-- later be white-labelled for other agencies.

CREATE TABLE IF NOT EXISTS organizations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  fee_bps INTEGER NOT NULL DEFAULT 1500,
  max_hours_day REAL NOT NULL DEFAULT 10,
  max_hours_week REAL NOT NULL DEFAULT 48,
  min_rest_hours REAL NOT NULL DEFAULT 8,
  travel_buffer_min INTEGER NOT NULL DEFAULT 30,
  geofence_m INTEGER NOT NULL DEFAULT 150,
  offer_window_min INTEGER NOT NULL DEFAULT 120,
  auto_approve_hours INTEGER NOT NULL DEFAULT 24,
  instant_pay_fee_cents INTEGER NOT NULL DEFAULT 5000,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  email TEXT,
  name TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'en',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id TEXT NOT NULL,
  role TEXT NOT NULL,
  PRIMARY KEY (user_id, role)
);
CREATE INDEX IF NOT EXISTS idx_user_roles_role ON user_roles(role);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS otp_codes (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL,
  code TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  attempts INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_otp_phone ON otp_codes(phone, created_at);

CREATE TABLE IF NOT EXISTS caregiver_profiles (
  user_id TEXT PRIMARY KEY,
  gender TEXT,
  bio TEXT,
  skills TEXT NOT NULL DEFAULT '[]',
  languages TEXT NOT NULL DEFAULT '["English"]',
  county TEXT,
  area TEXT,
  lat REAL,
  lng REAL,
  hourly_rate_cents INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  rating_avg REAL NOT NULL DEFAULT 0,
  rating_count INTEGER NOT NULL DEFAULT 0,
  agreement_signed_at TEXT,
  training_badge INTEGER NOT NULL DEFAULT 0,
  available_days TEXT NOT NULL DEFAULT '[]',
  available_from TEXT,
  available_to TEXT,
  approved_by TEXT,
  approved_at TEXT,
  rejection_reason TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS client_profiles (
  user_id TEXT PRIMARY KEY,
  billing_method TEXT NOT NULL DEFAULT 'mpesa',
  agent_id TEXT,
  county TEXT,
  area TEXT,
  lat REAL,
  lng REAL
);

CREATE TABLE IF NOT EXISTS agent_profiles (
  user_id TEXT PRIMARY KEY,
  company TEXT NOT NULL,
  reg_no TEXT,
  kra_pin TEXT,
  agent_type TEXT,
  commission_bps INTEGER NOT NULL DEFAULT 0,
  wallet_cents INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  approved_by TEXT,
  approved_at TEXT,
  rejection_reason TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS care_recipients (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  agent_id TEXT,
  name TEXT NOT NULL,
  age INTEGER,
  gender TEXT,
  address TEXT NOT NULL,
  county TEXT,
  area TEXT,
  lat REAL,
  lng REAL,
  conditions TEXT,
  care_plan TEXT NOT NULL DEFAULT '{"tasks":[]}',
  emergency_name TEXT,
  emergency_phone TEXT,
  equipment TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_recipients_client ON care_recipients(client_id);

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  type TEXT NOT NULL,
  file_name TEXT,
  mime TEXT,
  size_bytes INTEGER,
  content TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  reviewer_id TEXT,
  reviewed_at TEXT,
  review_note TEXT,
  issued_at TEXT,
  expires_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_documents_owner ON documents(owner_id, type);

CREATE TABLE IF NOT EXISTS shifts (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  posted_by TEXT NOT NULL,
  agent_id TEXT,
  care_recipient_id TEXT NOT NULL,
  shift_type TEXT NOT NULL,
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  rate_cents INTEGER NOT NULL,
  pay_cents INTEGER NOT NULL,
  fee_cents INTEGER NOT NULL,
  total_cents INTEGER NOT NULL,
  gender_preference TEXT NOT NULL DEFAULT 'any',
  skills_required TEXT NOT NULL DEFAULT '[]',
  notes TEXT,
  address TEXT NOT NULL,
  county TEXT,
  area TEXT,
  lat REAL,
  lng REAL,
  meals_provided INTEGER NOT NULL DEFAULT 0,
  sleep_arrangement TEXT,
  sleep_break_min INTEGER,
  status TEXT NOT NULL DEFAULT 'open',
  assigned_caregiver_id TEXT,
  recurrence_id TEXT,
  accepted_at TEXT,
  confirmed_at TEXT,
  cancelled_at TEXT,
  cancellation_reason TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_shifts_status_start ON shifts(status, start_at);
CREATE INDEX IF NOT EXISTS idx_shifts_caregiver ON shifts(assigned_caregiver_id, start_at);
CREATE INDEX IF NOT EXISTS idx_shifts_client ON shifts(client_id, start_at);

CREATE TABLE IF NOT EXISTS applications (
  id TEXT PRIMARY KEY,
  shift_id TEXT NOT NULL,
  caregiver_id TEXT NOT NULL,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'applied',
  offer_expires_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (shift_id, caregiver_id)
);
CREATE INDEX IF NOT EXISTS idx_apps_caregiver ON applications(caregiver_id, status);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  shift_id TEXT,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  provider TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  phone TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  checkout_request_id TEXT UNIQUE,
  merchant_request_id TEXT,
  conversation_id TEXT,
  receipt TEXT,
  result_code TEXT,
  result_desc TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_payments_shift ON payments(shift_id, kind, status);

CREATE TABLE IF NOT EXISTS journal_entries (
  id TEXT PRIMARY KEY,
  ref_type TEXT NOT NULL,
  ref_id TEXT NOT NULL,
  memo TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_journal_ref ON journal_entries(ref_type, ref_id);

CREATE TABLE IF NOT EXISTS journal_lines (
  id TEXT PRIMARY KEY,
  entry_id TEXT NOT NULL,
  account TEXT NOT NULL,
  direction TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  shift_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_journal_lines_account ON journal_lines(account, created_at);
CREATE INDEX IF NOT EXISTS idx_journal_lines_shift ON journal_lines(shift_id);

CREATE TABLE IF NOT EXISTS visits (
  id TEXT PRIMARY KEY,
  shift_id TEXT NOT NULL UNIQUE,
  caregiver_id TEXT NOT NULL,
  clock_in_at TEXT NOT NULL,
  clock_in_lat REAL,
  clock_in_lng REAL,
  clock_in_distance_m INTEGER,
  clock_in_flag TEXT,
  clock_out_at TEXT,
  checklist TEXT NOT NULL DEFAULT '{}',
  vitals TEXT NOT NULL DEFAULT '{}',
  notes TEXT,
  approved_at TEXT,
  approved_by TEXT,
  auto_approved INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ratings (
  id TEXT PRIMARY KEY,
  shift_id TEXT NOT NULL,
  rater_id TEXT NOT NULL,
  ratee_id TEXT NOT NULL,
  stars INTEGER NOT NULL,
  comment TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (shift_id, rater_id)
);

CREATE TABLE IF NOT EXISTS incidents (
  id TEXT PRIMARY KEY,
  shift_id TEXT,
  reporter_id TEXT NOT NULL,
  type TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'normal',
  details TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  coordinator_note TEXT,
  created_at TEXT NOT NULL,
  resolved_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_incidents_status ON incidents(status, severity);

CREATE TABLE IF NOT EXISTS wellbeing_checkins (
  id TEXT PRIMARY KEY,
  caregiver_id TEXT NOT NULL,
  score INTEGER NOT NULL,
  comment TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_wellbeing_caregiver ON wellbeing_checkins(caregiver_id, created_at);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'in_app',
  title TEXT NOT NULL,
  body TEXT,
  link TEXT,
  read_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  actor_id TEXT,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT,
  detail TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
