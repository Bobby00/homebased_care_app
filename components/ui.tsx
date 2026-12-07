import Link from "@/lib/link";
import { type ReactNode } from "react";
import { ksh } from "@/lib/utils";

export function Card({
  children,
  className = "",
  as: Tag = "div",
}: {
  children: ReactNode;
  className?: string;
  as?: "div" | "section" | "article" | "li";
}) {
  return <Tag className={`card p-4 ${className}`}>{children}</Tag>;
}

export function SectionTitle({
  children,
  action,
  sub,
}: {
  children: ReactNode;
  action?: ReactNode;
  sub?: string;
}) {
  return (
    <div className="mb-3 flex items-end justify-between gap-3">
      <div>
        <h2 className="text-base font-semibold tracking-tight text-ink">{children}</h2>
        {sub ? <p className="mt-0.5 text-sm text-muted">{sub}</p> : null}
      </div>
      {action}
    </div>
  );
}

const STATUS_STYLES: Record<string, string> = {
  open: "bg-brand-wash text-brand-deep",
  offered: "bg-warn-wash text-warn",
  awaiting_payment: "bg-warn-wash text-warn",
  confirmed: "bg-ok-wash text-ok",
  in_progress: "bg-[#e0f2fe] text-[#075985]",
  completed: "bg-[#eef2f0] text-ink-soft",
  approved: "bg-ok-wash text-ok",
  paid: "bg-ok text-white",
  cancelled: "bg-[#eef2f0] text-muted",
  pending: "bg-warn-wash text-warn",
  active: "bg-ok-wash text-ok",
  paused: "bg-warn-wash text-warn",
  rejected: "bg-danger-wash text-danger",
  expired: "bg-danger-wash text-danger",
  urgent: "bg-danger-wash text-danger",
  applied: "bg-brand-wash text-brand-deep",
  accepted: "bg-ok-wash text-ok",
  declined: "bg-[#eef2f0] text-muted",
  approved_doc: "bg-ok-wash text-ok",
};

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const style = STATUS_STYLES[status] ?? "bg-[#eef2f0] text-ink-soft";
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ${style}`}
    >
      {label ?? status.replace(/_/g, " ")}
    </span>
  );
}

export function Stat({
  label,
  value,
  note,
  tone = "default",
}: {
  label: string;
  value: ReactNode;
  note?: string;
  tone?: "default" | "brand" | "warn";
}) {
  const color = tone === "brand" ? "text-brand-deep" : tone === "warn" ? "text-warn" : "text-ink";
  return (
    <div className="rounded-xl border border-line bg-surface px-3 py-2.5">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">{label}</div>
      <div className={`mt-0.5 text-lg font-semibold ${color}`}>{value}</div>
      {note ? <div className="text-xs text-muted">{note}</div> : null}
    </div>
  );
}

export function Money({ cents, bold = false }: { cents: number; bold?: boolean }) {
  return <span className={bold ? "font-semibold" : undefined}>{ksh(cents)}</span>;
}

export function Field({
  label,
  children,
  hint,
  className = "",
}: {
  label: string;
  children: ReactNode;
  hint?: string;
  className?: string;
}) {
  return (
    <label className={`block ${className}`}>
      <span className="label">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-xs text-muted">{hint}</span> : null}
    </label>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line bg-surface/60 px-4 py-8 text-center text-sm text-muted">
      {children}
    </div>
  );
}

export function Banner({
  tone = "info",
  children,
}: {
  tone?: "info" | "warn" | "danger" | "ok";
  children: ReactNode;
}) {
  const styles = {
    info: "border-brand/20 bg-brand-wash text-brand-deep",
    warn: "border-warn/30 bg-warn-wash text-warn",
    danger: "border-danger/30 bg-danger-wash text-danger",
    ok: "border-ok/20 bg-ok-wash text-ok",
  }[tone];
  return <div className={`rounded-xl border px-3 py-2.5 text-sm ${styles}`}>{children}</div>;
}

export function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  const initials = name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-brand-wash font-semibold text-brand-deep"
      style={{ width: size, height: size, fontSize: size * 0.36 }}
    >
      {initials || "?"}
    </span>
  );
}

export function LinkButton({
  href,
  children,
  variant = "primary",
}: {
  href: string;
  children: ReactNode;
  variant?: "primary" | "ghost";
}) {
  return (
    <Link href={href} className={`btn ${variant === "primary" ? "btn-primary" : "btn-ghost"}`}>
      {children}
    </Link>
  );
}

export function Stars({ value, count }: { value: number; count?: number }) {
  if (!count) return <span className="text-xs text-muted">No ratings yet</span>;
  return (
    <span className="text-xs text-ink-soft">
      <span className="text-warn">{"★".repeat(Math.round(value))}</span>
      <span className="text-line">{"★".repeat(5 - Math.round(value))}</span>{" "}
      {value.toFixed(1)} ({count})
    </span>
  );
}
