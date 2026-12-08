import Link from "@/lib/link";
import { type ReactNode } from "react";
import { StatusBadge } from "./ui";
import { fmtDateTime, hoursBetween, json, ksh, km } from "@/lib/utils";

export type ShiftCardData = {
  id: string;
  start_at: string;
  end_at: string;
  address: string;
  area?: string | null;
  shift_type: string;
  pay_cents: number;
  status: string;
  skills_required: string;
  recipient_name?: string;
  distance_m?: number | null;
};

export function ShiftCard({
  shift,
  href,
  footer,
  showStatus = true,
}: {
  shift: ShiftCardData;
  href?: string;
  footer?: ReactNode;
  showStatus?: boolean;
}) {
  const skills = json<string[]>(shift.skills_required, []);
  const span = hoursBetween(shift.start_at, shift.end_at);

  const body = (
    <div className="card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-semibold">
            {fmtDateTime(shift.start_at).replace(",", " ·")}
          </div>
          <div className="mt-0.5 text-xs text-muted">
            {span % 1 === 0 ? span : span.toFixed(1)}h · {shift.shift_type.replace(/_/g, " ")}
            {shift.recipient_name ? ` · ${shift.recipient_name}` : ""}
          </div>
        </div>
        {showStatus ? <StatusBadge status={shift.status} /> : null}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-soft">
        <span className="truncate">📍 {shift.address}</span>
        {shift.distance_m != null ? <span className="text-muted">{km(shift.distance_m)} away</span> : null}
      </div>

      {skills.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-1">
          {skills.map((skill) => (
            <span key={skill} className="rounded-full border border-line bg-chip px-2 py-0.5 text-[11px] text-ink-soft">
              {skill}
            </span>
          ))}
        </div>
      ) : null}

      <div className="mt-3 flex items-end justify-between border-t border-line pt-2.5">
        <div>
          <div className="text-[11px] uppercase tracking-wide text-muted">Caregiver pay</div>
          <div className="text-sm font-semibold">{ksh(shift.pay_cents)}</div>
        </div>
        {footer}
      </div>
    </div>
  );

  if (!href) return body;
  return (
    <Link href={href} className="block transition hover:opacity-95">
      {body}
    </Link>
  );
}
