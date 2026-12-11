import { useState } from "react";
import { ClockCounterClockwise, Flag, LockKey } from "@phosphor-icons/react";
import { EmailSummary, StudentRequests } from "./EmailIntake";
import {
  countPrivateDataItems,
  effectiveDecision,
  effectiveOffice,
  OFFICE_LABELS,
  type AnalyzeEmailResponse,
  type EmailRecord,
} from "../../types/domain";
import { DecisionSealIcon } from "./AssistantIcons";

export function TriageLine({ record }: { record: EmailRecord }) {
  const decision = effectiveDecision(record);
  const offices = [...new Set([effectiveOffice(record), ...record.escalation_brief.secondary_offices])];
  const label = {
    answered: "Auto-Draft",
    human: "Needs Staff",
    refused: record.decision === "refused" ? "Private-data request blocked" : "Refused",
  }[decision];

  return (
    <div
      role="status"
      aria-label="Triage"
      className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span
          className="inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-semibold leading-4"
          style={{
            background: `var(--${decision}-bg)`,
            borderColor: `var(--${decision}-border)`,
            color: `var(--${decision}-ink)`,
          }}
        >
          <DecisionSealIcon decision={decision} className="h-5 w-5 !bg-transparent !shadow-none [&>svg]:h-[18px] [&>svg]:w-[18px]" />
          <span>{label}</span>
        </span>
        {decision === "human" && record.escalation_brief.urgency === "high" && (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium leading-4 text-[var(--human-ink)]">
            <Flag weight="fill" className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            High priority
          </span>
        )}
        {record.review_status !== "pending" && (
          <span className="text-[11px] capitalize leading-4 text-[var(--ink-muted)]">{record.review_status}</span>
        )}
      </div>
      {decision !== "refused" && (
        <div role="group" aria-label="Offices" className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium leading-4 text-[var(--ink-secondary)]">Offices</span>
          <div className="flex flex-wrap gap-1">
            {offices.map((office) => (
              <span key={office} className="rounded-md border px-2 py-0.5 text-xs font-medium leading-4 text-[var(--ink-primary)]" style={{ borderColor: "var(--divider)", background: "var(--bg-subtle)" }}>
                {OFFICE_LABELS[office]}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function TriageHeader({ record }: { record: AnalyzeEmailResponse }) {
  const [showRedacted, setShowRedacted] = useState(false);
  const hiddenCount = countPrivateDataItems(record.private_data);

  return (
    <section
      aria-label="Triage summary"
      className="border-b px-3 py-2"
      style={{ borderColor: "var(--divider)", background: "var(--bg-subtle)" }}
    >
      <TriageLine record={record} />
      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]" style={{ color: "var(--ink-muted)" }}>
        <button
          type="button"
          onClick={() => setShowRedacted((v) => !v)}
          aria-pressed={showRedacted}
          className="inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 hover:bg-[var(--bg-hover)]"
          style={{
            background: showRedacted ? "var(--bg-selected)" : undefined,
            color: showRedacted ? "var(--ink-primary)" : "var(--ink-secondary)",
          }}
          title="Preview redacted text used for policy lookup"
        >
          <LockKey weight="duotone" className="h-3.5 w-3.5 shrink-0" />
          <span className="font-mono-meta">{hiddenCount} hidden</span>
        </button>
        {record.sender_history_count > 0 && (
          <span className="font-mono-meta inline-flex items-center gap-1">
            <ClockCounterClockwise weight="duotone" className="h-3.5 w-3.5 shrink-0" />
            {record.sender_history_count} prior
          </span>
        )}
      </div>

      <div className="hhd-scroll mt-2 max-h-[30vh] overflow-y-auto">
        <EmailSummary intake={record.intake} />
        {!showRedacted && <StudentRequests body={record.body} quotes={record.intake?.request_highlights} excerptsOnly />}
        {showRedacted && (
          <p
            aria-label="Redacted email view"
            className="apple-recessed-well font-mono-meta mt-2 mb-0 rounded-lg px-3 py-2 text-[11px] break-words whitespace-pre-wrap text-[var(--ink-secondary)]"
          >
            {record.redacted_text || "Redacted text is unavailable."}
          </p>
        )}
      </div>
    </section>
  );
}
