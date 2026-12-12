import type { ReactNode } from "react";
import type { EmailIntake } from "../../types/domain";

export function EmailSummary({ intake }: { intake?: EmailIntake | null }) {
  return (
    <section
      aria-label="Email summary"
      className="rounded-lg border px-3 py-2 shadow-[0_1px_2px_rgba(20,31,47,0.04)]"
      style={{ borderColor: "var(--divider)", background: "var(--bg-surface)" }}
    >
      <h3 className="m-0 text-[12px] font-semibold text-[var(--ink-primary)]">Email summary</h3>
      <p className="m-0 mt-1 text-[12.5px] leading-relaxed text-[var(--ink-secondary)]">
        {intake?.summary?.trim() || "Summary unavailable for this message."}
      </p>
    </section>
  );
}

export function StudentRequests({
  body, quotes = [], excerptsOnly = false,
}: { body: string; quotes?: string[]; excerptsOnly?: boolean }) {
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const quote of new Set(quotes)) {
    if (!quote.trim()) continue;
    const start = body.indexOf(quote, cursor);
    if (start < 0) continue;
    const end = start + quote.length;
    const mark = (
      <mark key={start} className="hhd-student-request" title="Student request">{body.slice(start, end)}</mark>
    );
    if (excerptsOnly) parts.push(<li key={start}>{mark}</li>);
    else parts.push(body.slice(cursor, start), mark);
    cursor = end;
  }
  if (excerptsOnly) {
    return parts.length > 0 ? (
      <div className="mt-2">
        <h3 className="m-0 text-[12px] font-semibold text-[var(--ink-secondary)]">Student requests</h3>
        <ul className="m-0 mt-1 list-none space-y-1 p-0 text-[13px] leading-relaxed whitespace-pre-wrap">{parts}</ul>
      </div>
    ) : null;
  }
  return <>{parts}{body.slice(cursor)}</>;
}
