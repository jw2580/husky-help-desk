import { useState } from "react";
import { ClockCounterClockwise, LockKey } from "@phosphor-icons/react";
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
    <div role="status" aria-label="Triage" className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12px]">
      <DecisionSealIcon decision={decision} className="h-5 w-5" />
      <span className="font-semibold text-[var(--ink-primary)]">{label}</span>
      {decision !== "refused" && (
        <span className="text-[var(--ink-secondary)]">· {offices.map((office) => OFFICE_LABELS[office]).join(" / ")}</span>
      )}
      {decision === "human" && record.escalation_brief.urgency === "high" && (
        <span className="text-[11px] font-medium text-[var(--human-ink)]">· High priority</span>
      )}
      {record.review_status !== "pending" && (
        <span className="text-[11px] capitalize text-[var(--ink-muted)]">· {record.review_status}</span>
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
