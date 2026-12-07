# Zamu Care — caregiver shift pilot

A mobile-first web app for a Kenyan non-profit care agency. Clients post shifts,
vetted caregivers apply, a caregiver is chosen and confirms, the client pays
**before** the shift is confirmed, the visit is tracked with GPS clock-in, and the
caregiver is paid out through M-Pesa after approval.

This build implements the **spine** of the MVP brief end to end.

## Run it

```bash
npm install
npm run seed     # rebuilds db/zamu.db with demo data (destructive)
npm run dev      # http://127.0.0.1:3100
```

`npm run dev` compiles the Tailwind CSS, compiles the TypeScript server, and
starts it. After changing code run `npm run build:ssr` (or just restart
`npm run dev`).

Tests cover the money and scheduling rules — the ledger, duplicate/late M-Pesa
callbacks, wallet double-charges, approvals and the overlap/rest/hour caps. Each
test file runs against its own throwaway SQLite file, so `npm test` never touches
the demo database.

```bash
npm test
```

The port is 3100, deliberately: `PORT` is reserved by the host environment and
another app on this machine already owns 3000. Override with `ZAMU_PORT`.

## Demo accounts

Sign in with a phone number (the OTP is simulated and shown on screen), or tap a
demo account on the sign-in page.

| Role | Demo user | Phone |
| --- | --- | --- |
| Coordinator | Grace Otieno | 0700 000 001 |
| Admin / coordinator | Samuel Mwangi | 0700 000 002 |
| Client | Mary Wambui | 0722 000 001 |
| Caregiver | Amina Wanjiru | 0711 000 001 |
| Caregiver | Peter Kamau | 0711 000 002 |
| Caregiver | Joseph Mutua | 0711 000 003 |
| Caregiver (pending) | Faith Njoki | 0711 000 004 |
| Agent | Chris Odhiambo | 0733 000 001 |
| Agent (pending) | Halima Yusuf | 0733 000 002 |

## Walking a shift

1. **Client** (`Mary`) → *Post a shift* → pick a care recipient, date, rate.
2. **Caregiver** (`Amina`) → *Shifts* → open the shift → Apply.
3. **Client** → shift page → choose the caregiver → an offer goes out.
4. **Caregiver** → dashboard → Accept. The shift moves to *awaiting payment*.
5. **Client** → shift page → *Pay with M-Pesa*. This is simulated: settle the
   prompt with **Customer paid**. The shift is now *confirmed* and the money is
   held in the ledger.
6. **Caregiver** → dashboard → *Clock in* (device location is captured), tick the
   checklist, enter vitals, clock out.
7. **Client** → approve the visit (or wait 24 h for auto-approval). Earnings move
   to payable.
8. **Coordinator** → *Money* → *Run payout batch* → simulated B2C to the
   caregiver's number.

## Architecture

Deliberately small: **Node `http` + React server rendering**, no framework
runtime.

| Path | Purpose |
| --- | --- |
| `server.ts` | Routing, form-action dispatch, cookies, static CSS, document and M-Pesa endpoints |
| `lib/ctx.ts` | Request context (cookies/headers) via `AsyncLocalStorage` |
| `lib/link.tsx` | `Link` and `Form` — forms post back with a hidden action id |
| `lib/actions-registry.ts` | Maps action ids to the server functions |
| `lib/shifts.ts` | Shift state machine: post → apply → offer → accept → visit → approve |
| `lib/payments.ts` | STK collection, callback handling, payouts, refunds |
| `lib/ledger.ts` | Double-entry posting with balance validation |
| `lib/rules.ts` | Overlap, rest, daily/weekly caps, availability, pricing |
| `lib/mpesa.ts` | Simulator + Daraja adapter behind one interface |
| `lib/documents.ts` | Document types, review, expiry, compliance gate |
| `lib/safety.ts` | Incidents, SOS, wellbeing, ratings |
| `db/schema.sql` | Schema (SQLite / D1 compatible) |
| `db/zamu.db` | Local database (git-ignored) |

Shift states: `open → offered → awaiting_payment → confirmed → in_progress →
completed → approved → paid`, plus `cancelled`.

### Why not Next.js

The first implementation used Next.js. On this machine every Next server (15 and
16, Turbopack and webpack, and an unrelated Next project already running here)
accepts TCP connections but never answers a request, and Bun hangs even on
`bun -e`. Plain Node `http` works, so the app runs on compiled TypeScript and
`node:http` with the same page components and domain logic. Nothing in the domain
layer depends on the renderer.

## What is built

- **Accounts** — phone OTP sign-up, five roles on one account, English/Swahili
  toggle for navigation, statuses and the caregiver flow, session cookies,
  role-guarded areas.
- **Onboarding and compliance** — caregiver profile (skills, languages, area,
  coordinates, rate, availability, agreement), document upload with review
  status and expiry, automatic pausing when a required document expires. Agents
  stay pending until a coordinator approves them.
- **Shifts** — post for a care recipient (type, times, rate, skills, gender
  preference, meals, sleep arrangement), weekly recurrence expanded into
  individual shifts, coordinator assignment.
- **Applications** — matching open shifts with distance, apply with a note,
  applicants with ratings and distance, selection, two-hour offer window,
  accept/decline, automatic lapse back to open.
- **Prepay gate** — acceptance creates an STK collection; the shift only
  becomes `confirmed` when the callback succeeds. Unpaid reservations reopen and
  the held money is flagged for refund if a callback arrives late.
- **Ledger** — double-entry journal with balance validation for hold, release,
  payout and refund; per-agent wallet accounts; trial balance in the console.
- **Visit tracking** — geofenced clock-in with device coordinates, late and
  geofence flags, care-plan checklist, vitals with out-of-range detection, notes,
  client approval or 24-hour auto-approval.
- **Safety** — SOS with live location to coordinators, confidential incident
  reporting, weekly wellbeing check-in with burnout flags, hours/rest rules.
- **Coordinator console** — approval queues, live shift board, incidents,
  payout batch, refunds owed, ledger, audit log, fee and rule settings.

## Simulated integrations

- **M-Pesa** — `MPESA_PROVIDER=simulator` (default). Settlement goes through the
  same Daraja-shaped callback handler as production, including idempotency on
  `CheckoutRequestID`.
- **SMS / OTP** — codes are printed to the server log and shown in the UI. Set
  `ZAMU_SIMULATE_SMS=0` to hide the code on screen.
- **Payouts (B2C)** — recorded with a fake receipt and posted to the ledger.
- **File storage** — documents are data URLs in the database (700 KB cap).

## Going live

1. **M-Pesa.** Set `MPESA_PROVIDER=daraja`, `DARAJA_CONSUMER_KEY`,
   `DARAJA_CONSUMER_SECRET`, `DARAJA_PASSKEY`, `DARAJA_SHORTCODE`,
   `DARAJA_ENV=production` and `APP_ORIGIN` (public HTTPS origin). Register
   `/api/mpesa/callback/stk` with Safaricom. Paybill and B2C shortcode must be in
   the organisation's name; go-live needs Safaricom's signed approval and the B2C
   float must be funded.
2. **SMS.** Replace the `console.log` in `lib/notify.ts` and the OTP sender with
   Africa's Talking or similar.
3. **Database.** `lib/db/index.ts` is a D1-shaped interface: swap the driver for
   `env.DB` on Workers (or a Postgres driver). Apply `db/schema.sql` with a
   migration runner instead of reading the file at startup.
4. **Files.** Move documents to R2/S3 with signed URLs and a malware scan.
5. **Reconciliation.** Add the nightly ledger-vs-statement job.
6. **Legal.** Confirm with the accountant whether prepaid client money needs a
   separate client/trust account, complete ODPC registration, capture consent.

## Not built (deliberately deferred)

In-app chat, push notifications, native apps, offline sync, face match, diaspora
card payments, counselling partner booking, equipment leasing, agent credit
lines, SHA/insurer claims, multi-organisation white-labelling.

Swahili covers navigation, statuses, key actions and the caregiver flow; the
remaining copy is English and ready to move into `lib/i18n.ts`.
