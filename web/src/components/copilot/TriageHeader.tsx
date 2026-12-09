import { useState } from "react";
import { ClockCounterClockwise, GlobeHemisphereWest, LockKey } from "@phosphor-icons/react";
import { isNonEnglish } from "../../lib/utils";
import { EmailSummary, StudentRequests } from "./EmailIntake";
import {
  countPrivateDataItems,
  OFFICE_LABELS,
  type AnalyzeEmailResponse,
  type Decision,
  type Office,
} from "../../types/domain";
import {
  CrossOfficeHandoffGlyph,
  DecisionSealIcon,
  OfficeGlyph,
} from "./AssistantIcons";

interface TriageHeaderProps {
  record: AnalyzeEmailResponse;
  hasReadingPane?: boolean;
  hidePriorCount?: boolean;
  onClickPrior?: () => void;
}

const DECISION_META: Record<
  Decision,
  { label: string; dot: string; ink: string; bg: string; rim: string }
> = {
  answered: {
    label: "Auto-Draft",
    dot: "var(--answered-ink)",
    ink: "var(--answered-ink)",
    bg: "var(--answered-bg)",
    rim: "var(--answered-border)",
  },
  human: {
    label: "Needs Staff",
    dot: "var(--human-ink)",
    ink: "var(--human-ink)",
    bg: "var(--human-bg)",
    rim: "var(--human-border)",
  },
  refused: {
    label: "Refused",
    dot: "var(--refused-ink)",
    ink: "var(--refused-ink)",
    bg: "var(--refused-bg)",
    rim: "var(--refused-border)",
  },
};

function officeLabel(office: Office): string {
  return OFFICE_LABELS[office] ?? office;
}

export function TriageHeader({
  record,
  hasReadingPane = false,
  hidePriorCount = false,
  onClickPrior,
}: TriageHeaderProps) {
  const [showRedacted, setShowRedacted] = useState(false);
  const effectiveDecision = record.override_decision ?? record.decision;
  const effectiveOffice = record.override_office ?? record.office;
  const meta = DECISION_META[effectiveDecision];
  const hiddenCount = countPrivateDataItems(record.private_data);
  const secondaryOffices = record.escalation_brief?.secondary_offices ?? [];
  const nonEnglish = isNonEnglish(record.language);

  const showPrior = !hidePriorCount && record.sender_history_count > 0;
  const showRow2 = !hasReadingPane || showPrior || nonEnglish;

  return (
    <section
      aria-label="Triage summary"
      aria-live="polite"
      className="border-b px-3 py-2"
      style={{
        borderColor: "var(--divider)",
        background: "var(--bg-subtle)",
      }}
    >
      <div className="flex items-start gap-2.5">
        <DecisionSealIcon decision={effectiveDecision} className="mt-0.5 h-7 w-7" />

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span
              className="inline-flex items-center gap-1.5 rounded-full px-2 py-[1.5px] text-[11px] font-semibold"
              style={{
                background: meta.bg,
                color: meta.ink,
                boxShadow: `inset 0 0 0 1px ${meta.rim}`,
              }}
            >
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ background: meta.dot }}
                aria-hidden="true"
              />
              {meta.label}
            </span>

            {record.review_status !== "pending" && (
              <span
                className="rounded-full px-2 py-[1.5px] text-[10.5px] font-semibold capitalize"
                style={{
                  background:
                    record.review_status === "flagged" ? "var(--human-bg)" : "var(--answered-bg)",
                  color:
                    record.review_status === "flagged" ? "var(--human-ink)" : "var(--answered-ink)",
                }}
              >
                {record.review_status}
              </span>
            )}
          </div>

          {effectiveDecision !== "refused" ? (
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <span
                className="inline-flex items-center gap-1 text-[12px] font-semibold"
                style={{ color: "var(--ink-primary)" }}
              >
                <OfficeGlyph office={effectiveOffice} className="h-4 w-4 text-[var(--uw-purple)]" />
                <span>{officeLabel(effectiveOffice)}</span>
              </span>
              {secondaryOffices.length > 0 && (
                <CrossOfficeHandoffGlyph className="h-3.5 w-3.5 opacity-75" />
              )}
              {secondaryOffices.map((office) => (
                <span
                  key={office}
                  className="inline-flex items-center gap-1 rounded-full px-2 py-[1px] text-[10.5px] font-medium"
                  style={{
                    background: "var(--bg-control)",
                    color: "var(--ink-secondary)",
                    boxShadow: "var(--shadow-control)",
                  }}
                >
                  <OfficeGlyph office={office} className="h-3.5 w-3.5 opacity-80" />
                  <span>+ {officeLabel(office)}</span>
                </span>
              ))}
            </div>
          ) : (
            <p
              className="mt-1 mb-0 text-[11.5px] font-medium"
              style={{ color: "var(--ink-secondary)" }}
            >
              Blocked · private record request
            </p>
          )}
        </div>
      </div>

      {showRow2 && (
        <div
          className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]"
          style={{ color: "var(--ink-muted)" }}
        >
          {!hasReadingPane && (
            <button
              type="button"
              onClick={() => setShowRedacted((v) => !v)}
              aria-pressed={showRedacted}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                background: showRedacted ? "var(--bg-selected)" : undefined,
                color: showRedacted ? "var(--ink-primary)" : "var(--ink-secondary)",
                boxShadow: showRedacted ? "var(--shadow-control)" : "none",
              }}
              title="Preview redacted text used for policy lookup"
            >
              <LockKey weight="duotone" className="h-3.5 w-3.5 shrink-0" />
              <span className="font-mono-meta text-[11px]">{hiddenCount} hidden</span>
            </button>
          )}

          {showPrior &&
            (onClickPrior ? (
              <button
                type="button"
                onClick={onClickPrior}
                className="font-mono-meta inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-[11px] transition-colors hover:bg-[var(--bg-hover)]"
                style={{ color: "var(--ink-secondary)" }}
              >
                <ClockCounterClockwise weight="duotone" className="h-3.5 w-3.5 shrink-0" />
                {record.sender_history_count} prior
              </button>
            ) : (
              <span
                className="font-mono-meta inline-flex items-center gap-1 text-[11px]"
                style={{ color: "var(--ink-secondary)" }}
              >
                <ClockCounterClockwise weight="duotone" className="h-3.5 w-3.5 shrink-0" />
                {record.sender_history_count} prior
              </span>
            ))}

          {nonEnglish && (
            <span
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium"
              style={{
                background: "var(--bg-control)",
                color: "var(--ink-secondary)",
                boxShadow: "var(--shadow-control)",
              }}
            >
              <GlobeHemisphereWest weight="duotone" className="h-3.5 w-3.5 shrink-0" />
              {record.language}
            </span>
          )}
        </div>
      )}

      {!hasReadingPane && (
        <div className="hhd-scroll mt-2 max-h-[30vh] overflow-y-auto">
          <EmailSummary intake={record.intake} />
          {!showRedacted && <StudentRequests body={record.body} quotes={record.intake?.request_highlights} excerptsOnly />}
        </div>
      )}

      {showRedacted && !hasReadingPane && (
        <div
          className="apple-recessed-well mt-2 rounded-[8px] px-3 py-2 text-[12px] leading-relaxed"
          style={{ color: "var(--ink-secondary)" }}
        >
          <div className="mb-1 text-[11px] font-medium" style={{ color: "var(--ink-muted)" }}>
            Redacted view · {hiddenCount} hidden
          </div>
          <p className="font-mono-meta m-0 text-[11px] break-words whitespace-pre-wrap">
            {record.redacted_text || "(Redaction unavailable)"}
          </p>
        </div>
      )}
    </section>
  );
}
