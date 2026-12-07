import { Form, Link } from "@/lib/link";
import { Avatar } from "./ui";
import { setLang, signOut } from "@/app/actions/auth";
import { getPathname } from "@/lib/ctx";
import { getT, type TKey } from "@/lib/i18n";
import { hasRole, primaryRole, type SessionUser } from "@/lib/session";

type NavItem = { href: string; label: string; icon: string };

function navFor(user: SessionUser, t: (k: TKey) => string): NavItem[] {
  if (hasRole(user, "coordinator", "admin")) {
    return [
      { href: "/coordinator", label: t("nav.home"), icon: "▦" },
      { href: "/coordinator/queue", label: t("nav.queue"), icon: "◷" },
      { href: "/coordinator/incidents", label: t("nav.incidents"), icon: "⚑" },
      { href: "/coordinator/money", label: t("nav.money"), icon: "₪" },
      { href: "/coordinator/settings", label: t("nav.settings"), icon: "⚙" },
    ];
  }
  if (hasRole(user, "caregiver")) {
    return [
      { href: "/caregiver", label: t("nav.home"), icon: "◉" },
      { href: "/caregiver/shifts", label: t("nav.shifts"), icon: "▤" },
      { href: "/caregiver/earnings", label: t("nav.earnings"), icon: "₪" },
      { href: "/caregiver/profile", label: t("nav.profile"), icon: "☺" },
    ];
  }
  return [
    { href: "/client", label: t("nav.home"), icon: "◉" },
    { href: "/client/new-shift", label: t("nav.post"), icon: "＋" },
    { href: "/client/recipients", label: t("nav.people"), icon: "♥" },
  ];
}

function SideNav({ items, current }: { items: NavItem[]; current: string }) {
  return (
    <nav className="flex flex-col gap-1">
      {items.map((item) => {
        const active = current === item.href || (item.href !== "/" && current.startsWith(`${item.href}/`));
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
              active ? "bg-brand-wash text-brand-deep" : "text-ink-soft hover:bg-[#eef2f0]"
            }`}
          >
            <span aria-hidden className="text-base">
              {item.icon}
            </span>
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

function BottomNav({ items, current }: { items: NavItem[]; current: string }) {
  return (
    <nav className="flex items-stretch justify-around border-t border-line bg-surface safe-bottom">
      {items.map((item) => {
        const active = current === item.href || (item.href !== "/" && current.startsWith(`${item.href}/`));
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${
              active ? "text-brand-deep" : "text-muted"
            }`}
          >
            <span aria-hidden className="text-lg leading-none">
              {item.icon}
            </span>
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

export async function AppShell({
  user,
  children,
}: {
  user: SessionUser;
  children: React.ReactNode;
}) {
  const { lang, t } = await getT();
  const nav = navFor(user, t);
  const roleLabel = t(`role.${primaryRole(user)}` as TKey);
  const current = getPathname();

  // Determine initial theme: default to light, script will override from localStorage
  const initialTheme = "light";

  return (
    <div
      className="min-h-dvh bg-canvas"
      data-theme={initialTheme}
      id="app-root"
    >
      <header className="sticky top-0 z-20 border-b border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-2.5">
          <Link href="/" className="flex items-center gap-2">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand text-sm font-bold text-white">
              Z
            </span>
            <span className="hidden text-sm font-semibold tracking-tight sm:block">Zamu Care</span>
          </Link>
          <div className="ml-auto flex items-center gap-2">
            <Form action={setLang}>
              <input type="hidden" name="lang" value={lang === "en" ? "sw" : "en"} />
              <button
                type="submit"
                className="rounded-lg border border-line px-2 py-1 text-xs font-semibold text-ink-soft"
              >
                {lang === "en" ? "SW" : "EN"}
              </button>
            </Form>
            <button
              id="theme-toggle"
              type="button"
              aria-label="Toggle dark mode"
              className="rounded-lg border border-line px-2 py-1 text-xs font-semibold text-ink-soft"
              onClick={() => {
                const root = document.getElementById("app-root");
                if (!root) return;
                const isDark = root.getAttribute("data-theme") === "dark";
                root.setAttribute("data-theme", isDark ? "light" : "dark");
                localStorage.setItem("theme", isDark ? "light" : "dark");
                const toggle = document.getElementById("theme-toggle");
                if (toggle) {
                  toggle.setAttribute(
                    "aria-label",
                    isDark ? "Switch to light mode" : "Switch to dark mode"
                  );
                }
              }}
            >
              🌙
            </button>
            <div className="flex items-center gap-2">
              <Avatar name={user.name} size={30} />
              <div className="hidden leading-tight sm:block">
                <div className="text-xs font-semibold">{user.name}</div>
                <div className="text-[11px] capitalize text-muted">{roleLabel}</div>
              </div>
            </div>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-5xl gap-6 px-4 pb-24 pt-4 md:pb-8">
        <aside className="hidden w-52 shrink-0 md:block">
          <SideNav items={nav} current={current} />
          <Form action={setLang} className="mt-4 px-1">
            <input type="hidden" name="lang" value={lang === "en" ? "sw" : "en"} />
            <button type="submit" className="text-xs font-medium text-muted underline">
              {lang === "en" ? "Badilisha Kiswahili" : "Switch to English"}
            </button>
          </Form>
          <Form action={signOut} className="mt-2 px-1">
            <button type="submit" className="text-xs font-medium text-muted underline">
              {t("nav.signOut")}
            </button>
          </Form>
        </aside>
        <main className="min-w-0 flex-1">{children}</main>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-20 md:hidden">
        <BottomNav items={nav} current={current} />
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
              } catch (e) {}
            })();
          `,
        }}
      />
    </div>
  );
}