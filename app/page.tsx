import Link from "@/lib/link";
import { redirect } from "@/lib/nav";
import { getDb } from "@/lib/db";
import { getSessionUser, homePath } from "@/lib/session";

const STEPS = [
  { n: "1", title: "Post a shift", body: "Pick a care recipient, date, skills and rate. Takes a minute." },
  { n: "2", title: "Choose a caregiver", body: "See verified applicants with ratings and distance." },
  { n: "3", title: "Pay to confirm", body: "M-Pesa holds the money. The shift is only confirmed when it lands." },
  { n: "4", title: "Care happens", body: "GPS clock-in, visit checklist, vitals and notes." },
  { n: "5", title: "Approve and pay out", body: "Approve the visit; we pay the caregiver within 24 hours." },
];

const SAFEGUARDS = [
  { icon: "🛡", title: "Verified roster", body: "ID, good conduct, training and licences checked, with expiry tracking." },
  { icon: "⚑", title: "Prepaid, always", body: "No caregiver works an unpaid shift. Money is held before care starts." },
  { icon: "◉", title: "GPS clock-in", body: "Visits are timestamped and geofenced, with late alerts to coordinators." },
  { icon: "🆘", title: "SOS and reporting", body: "One tap shares live location. Confidential reports go straight to staff." },
];

export default async function HomePage() {
  const user = await getSessionUser();
  if (user) redirect(homePath(user));

  const db = getDb();
  const counts = await db.first<{ caregivers: number; open: number }>(
    `SELECT
      (SELECT COUNT(*) FROM caregiver_profiles WHERE status = 'active') AS caregivers,
      (SELECT COUNT(*) FROM shifts WHERE status = 'open') AS open`
  );

  return (
    <>
      <div className="min-h-dvh bg-canvas" data-theme="light" id="app-root">
        <header className="border-b border-line bg-surface">
          <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-3">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand text-base font-bold text-on-brand">
              Z
            </span>
            <div>
              <div className="text-sm font-semibold leading-none">Zamu Care</div>
              <div className="text-xs text-muted">Mlezi Care Foundation</div>
            </div>
            <Link href="/signin" className="btn btn-primary ml-auto">
              Sign in
            </Link>
          </div>
        </header>

        <main className="mx-auto max-w-5xl px-4">
          <section className="py-10 sm:py-16">
            <p className="mb-3 inline-flex items-center gap-2 rounded-full bg-brand-wash px-3 py-1 text-xs font-semibold text-brand-deep">
              Kenya · English / Kiswahili
            </p>
            <h1 className="max-w-2xl text-3xl font-semibold leading-tight tracking-tight sm:text-5xl">
              Care you can book. Shifts caregivers can count on.
            </h1>
            <p className="mt-4 max-w-xl text-base text-ink-soft">
              Zamu connects families, agents and vetted caregivers. Every shift is prepaid before it
              is confirmed, every visit is tracked, and every caregiver is paid automatically after
              approval.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link href="/signin" className="btn btn-primary">
                Book care
              </Link>
              <Link href="/signin" className="btn btn-ghost">
                Apply as a caregiver
              </Link>
            </div>
            {counts ? (
              <div className="mt-8 flex flex-wrap gap-6 text-sm text-ink-soft">
                <div>
                  <span className="text-xl font-semibold text-ink">{counts.caregivers}</span> active caregivers
                </div>
                <div>
                  <span className="text-xl font-semibold text-ink">{counts.open}</span> shifts open now
                </div>
              </div>
            ) : null}
          </section>

          <section className="pb-10">
            <h2 className="mb-4 text-lg font-semibold">How a shift works</h2>
            <ol className="grid gap-3 sm:grid-cols-5">
              {STEPS.map((step) => (
                <li key={step.n} className="card p-4">
                  <div className="mb-2 grid h-7 w-7 place-items-center rounded-full bg-brand-wash text-xs font-bold text-brand-deep">
                    {step.n}
                  </div>
                  <div className="text-sm font-semibold">{step.title}</div>
                  <p className="mt-1 text-xs leading-relaxed text-muted">{step.body}</p>
                </li>
              ))}
            </ol>
          </section>

          <section className="pb-14">
            <h2 className="mb-4 text-lg font-semibold">Built around caregiver safety</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {SAFEGUARDS.map((item) => (
                <div key={item.title} className="card flex gap-3 p-4">
                  <span aria-hidden className="text-xl">
                    {item.icon}
                  </span>
                  <div>
                    <div className="text-sm font-semibold">{item.title}</div>
                    <p className="mt-1 text-sm text-muted">{item.body}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </main>

        <footer className="border-t border-line bg-surface py-6">
          <div className="mx-auto max-w-5xl px-4 text-xs text-muted">
            Zamu Care · pilot build · demo data. M-Pesa integration is simulated in this environment.
          </div>
        </footer>
      </div>

      <script
        dangerouslySetInnerHTML={{
          __html: `
            (function() {
              try {
                var saved = localStorage.getItem('theme');
                var prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
                var theme = saved || (prefersDark ? 'dark' : 'light');
                var root = document.getElementById('app-root');
                if (root) root.setAttribute('data-theme', theme);
                document.documentElement.setAttribute('data-theme', theme);
              } catch (e) {}
            })();
          `,
        }}
      />
    </>
  );
}