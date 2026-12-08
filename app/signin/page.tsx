import { Form } from "@/lib/link";
import Link from "@/lib/link";
import { redirect } from "@/lib/nav";
import { demoSignIn, registerUser, requestOtp, verifyOtp } from "@/app/actions/auth";
import { Banner } from "@/components/ui";
import { getDb } from "@/lib/db";
import { getSessionUser, homePath } from "@/lib/session";

const SIMULATED = process.env.ZAMU_SIMULATE_SMS !== "0";

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{
    phone?: string;
    sent?: string;
    code?: string;
    register?: string;
    error?: string;
  }>;
}) {
  const sp = await searchParams;
  const user = await getSessionUser();
  if (user) redirect(homePath(user));

  const db = getDb();
  const demos = await db.all<{ id: string; name: string; roles: string }>(
    `SELECT u.id, u.name, GROUP_CONCAT(r.role) AS roles
     FROM users u JOIN user_roles r ON r.user_id = u.id
     GROUP BY u.id ORDER BY u.name LIMIT 8`,
  );

  const phone = sp.phone ?? "";
  const step = sp.register ? "register" : sp.sent ? "otp" : "phone";

  // Determine if we're on a fresh load vs re-render after action
  const hasError = !!sp.error;
  const hasSent = !!sp.sent;
  const hasCode = !!sp.code;

  return (
    <div id="app-root" data-theme="light" className="min-h-dvh bg-canvas">
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
      <Link href="/" className="mb-6 flex items-center gap-2">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand text-base font-bold text-on-brand">
          Z
        </span>
        <span className="text-sm font-semibold">Zamu Care</span>
      </Link>

      <div className="card p-5">
        <h1 className="text-xl font-semibold tracking-tight">
          {step === "register"
            ? "Create your account"
            : step === "otp"
              ? "Enter your code"
              : "Sign in"}
        </h1>

        <p className="mt-1 text-sm text-muted">
          {step === "register"
            ? "We use your phone number as your account."
            : step === "otp"
              ? "We sent a 6-digit code by SMS."
              : "Use your phone number. One account, any role you hold."}
        </p>

        {hasError ? (
          <div className="mt-4">
            <Banner tone="danger">{sp.error}</Banner>
          </div>
        ) : null}

        {step === "phone" ? (
          <Form action={requestOtp} className="mt-5 space-y-3">
            <label className="block">
              <span className="label">Phone number</span>
              <input
                name="phone"
                inputMode="tel"
                required
                placeholder="0712 345 678"
                className={`field ${hasSent ? "border-brand" : ""}`}
                defaultValue={phone}
              />
              {hasSent && (
                <p className="mt-2 text-xs text-muted">
                  Code sent. Check your phone (or simulated SMS above).
                </p>
              )}
            </label>
            <button type="submit" className="btn btn-primary w-full">
              Send code
            </button>
          </Form>
        ) : null}

        {step === "otp" ? (
          <Form action={verifyOtp} className="mt-5 space-y-3">
            <input type="hidden" name="phone" value={phone} />
            {SIMULATED && hasCode ? (
              <Banner tone="warn">
                Simulated SMS — your code is <strong>{sp.code}</strong>
              </Banner>
            ) : null}
            <label className="block">
              <span className="label">6-digit code</span>
              <input
                name="code"
                inputMode="numeric"
                maxLength={6}
                required
                className={`field text-center text-lg tracking-[0.4em] ${hasSent ? "border-brand" : ""}`}
                placeholder="••••••"
                defaultValue={hasCode ? sp.code : ""}
              />
            </label>
            <button type="submit" className="btn btn-primary w-full">
              Verify and continue
            </button>
            {hasSent ? (
              <p className="mt-2 text-xs text-muted">
                Enter the 6-digit code you received. Demo code: 123456
              </p>
            ) : null}
            <Link href="/signin" className="block text-center text-xs text-muted underline">
              Use a different number
            </Link>
          </Form>
        ) : null}

        {step === "register" ? (
          <Form action={registerUser} className="mt-5 space-y-3">
            <input type="hidden" name="phone" value={phone} />
            <label className="block">
              <span className="label">Full name</span>
              <input
                name="name"
                required
                className={`field ${hasError ? "border-danger" : ""}`}
                placeholder="Amina Wanjiru"
              />
            </label>
            <label className="block">
              <span className="label">I am joining as</span>
              <select
                name="role"
                className={`field ${hasError ? "border-danger" : ""}`}
                defaultValue="client"
              >
                <option value="client">Client or family member — I need care</option>
                <option value="caregiver">Caregiver — I want shifts</option>
                <option value="agent">Agent — I book for clients</option>
              </select>
            </label>
            <label className="block">
              <span className="label">Language</span>
              <select name="language" className={`field ${hasError ? "border-danger" : ""}`} defaultValue="en">
                <option value="en">English</option>
                <option value="sw">Kiswahili</option>
              </select>
            </label>
            <button type="submit" className="btn btn-primary w-full">
              Create account
            </button>
            <p className="text-xs text-muted">
              Caregivers and agents are reviewed before they can take work.
            </p>
            {hasError ? (
              <p className="mt-2 text-xs text-danger">{sp.error}</p>
            ) : null}
          </Form>
        ) : null}
      </div>

      {demos.length > 0 ? (
        <div className="mt-6">
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted">
            Demo accounts
          </div>
          <div className="grid gap-2">
            {demos.map((demo) => (
              <Form action={demoSignIn} key={demo.id}>
                <input type="hidden" name="userId" value={demo.id} />
                <button
                  type="submit"
                  className="flex w-full items-center justify-between rounded-xl border border-line bg-surface px-3 py-2 text-left text-sm"
                >
                  <span className="font-medium">{demo.name}</span>
                  <span className="text-xs capitalize text-muted">
                    {demo.roles.replace(/,/g, " · ")}
                  </span>
                </button>
              </Form>
            ))}
          </div>
        </div>
      ) : null}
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
    </div>
  );
}
