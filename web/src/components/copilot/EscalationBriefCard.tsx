import { useState } from "react";
import { ArrowRight, CaretDown, Check, Plus } from "@phosphor-icons/react";
import { OFFICE_LABELS, type EscalationBrief } from "../../types/domain";
import {
  CrossOfficeHandoffGlyph,
  EscalationBeaconGlyph,
  OfficeGlyph,
} from "./AssistantIcons";

interface EscalationBriefCardProps {
  brief: EscalationBrief;
  onAppendMissingQuestions: (items: string[]) => void;
}

/**
 * Compact 3-tier Escalation Brief engineered so Reply Draft remains generously visible
 * above the fold without vertical crowding.
 */
export function EscalationBriefCard({
  brief,
  onAppendMissingQuestions,
}: EscalationBriefCardProps) {
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [collapsed, setCollapsed] = useState(false);
  const uncheckedItems = brief.missing_info.filter((item) => !checked[item]);

  const detailItems = [
    ...brief.details.deadlines,
    ...brief.details.fees,
    ...brief.details.required_documents,
  ];

  const toggle = (item: string) => {
    setChecked((prev) => ({ ...prev, [item]: !prev[item] }));
  };

  const handleAppendAll = () => {
    if (uncheckedItems.length === 0) return;
    onAppendMissingQuestions(uncheckedItems);
    setChecked((prev) => {
      const next = { ...prev };
      for (const item of uncheckedItems) next[item] = true;
      return next;
    });
  };

  const hasSecondary = brief.secondary_offices.length > 0;
  const handoffSummary = [
    `Primary: ${OFFICE_LABELS[brief.primary_office] ?? brief.primary_office}`,
    hasSecondary
      ? `Handoff: ${brief.secondary_offices.map((o) => OFFICE_LABELS[o] ?? o).join(", ")}`
      : null,
  ]
    .filter(Boolean)
    .join(" → ");

  return (
    <section
      aria-label="Escalation Brief"
      className="apple-card shrink-0 border-l-[3px] px-3 py-2"
      style={{
        borderLeftColor: "var(--human-ink)",
      }}
    >
      {/* Compact Header */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          aria-expanded={!collapsed}
          className="inline-flex min-w-0 cursor-pointer items-center gap-1.5 text-left"
        >
          <EscalationBeaconGlyph className="h-4 w-4 text-[var(--human-ink)]" />
          <span
            className="text-[11px] font-semibold tracking-[0.03em] uppercase"
            style={{ color: "var(--human-ink)" }}
          >
            Escalation Brief
          </span>
          {brief.missing_info.length > 0 && (
            <span
              className="font-mono-meta text-[10.5px]"
              style={{ color: "var(--ink-muted)" }}
            >
              · {uncheckedItems.length} missing
            </span>
          )}
          <CaretDown
            weight="bold"
            className="h-3 w-3 transition-transform"
            style={{
              color: "var(--ink-muted)",
              transform: collapsed ? "rotate(-90deg)" : "none",
            }}
          />
        </button>

        {brief.urgency === "high" && (
          <span
            className="inline-flex shrink-0 items-center rounded-full px-2 py-[1px] text-[10px] font-semibold"
            style={{
              background: "var(--human-bg)",
              color: "var(--human-ink)",
              boxShadow: "inset 0 0 0 1px var(--human-border)",
            }}
          >
            High priority
          </span>
        )}
      </div>

      {!collapsed && (
        <>
          {/* Tier 1: Who handles it */}
          <div
            className="mt-1.5 flex items-center gap-1.5 rounded-[7px] px-2 py-1 text-[11px]"
            style={{ background: "var(--bg-subtle-solid)", color: "var(--ink-secondary)" }}
          >
            {hasSecondary ? (
              <CrossOfficeHandoffGlyph className="h-3.5 w-3.5 shrink-0 text-[var(--uw-purple)]" />
            ) : (
              <OfficeGlyph office={brief.primary_office} className="h-3.5 w-3.5 shrink-0 text-[var(--uw-purple)]" />
            )}
            <span className="min-w-0 flex-1 truncate font-medium" style={{ color: "var(--ink-primary)" }}>
              {handoffSummary}
            </span>
          </div>

          {/* Tier 2: Missing info */}
          {brief.missing_info.length > 0 && (
            <div
              className="mt-2 border-t pt-1.5"
              style={{ borderColor: "var(--border-hairline)" }}
            >
              <div className="mb-0.5 flex items-center justify-between gap-2">
                <span
                  className="text-[10px] font-semibold tracking-[0.03em] uppercase"
                  style={{ color: "var(--ink-muted)" }}
                >
                  Missing info
                </span>
                {uncheckedItems.length > 0 && (
                  <button
                    type="button"
                    onClick={handleAppendAll}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-[1.5px] text-[11px] font-semibold transition-colors hover:bg-[var(--bg-hover)]"
                    style={{ color: "var(--uw-purple)" }}
                  >
                    <Plus weight="bold" className="h-3 w-3" />
                    Add to draft
                  </button>
                )}
              </div>
              <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                {brief.missing_info.map((item) => {
                  const isDone = Boolean(checked[item]);
                  return (
                    <li key={item}>
                      <button
                        type="button"
                        onClick={() => toggle(item)}
                        className="flex w-full cursor-pointer items-start gap-1.5 rounded-[5px] px-1 py-0.5 text-left text-[11.5px] transition-colors hover:bg-[var(--bg-hover)]"
                        style={{
                          color: isDone ? "var(--ink-muted)" : "var(--ink-primary)",
                          textDecoration: isDone ? "line-through" : "none",
                        }}
                      >
                        <span
                          className="mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[4px] border transition-colors"
                          style={{
                            background: isDone ? "var(--uw-purple)" : "var(--bg-control)",
                            borderColor: isDone ? "var(--uw-purple)" : "var(--border-strong)",
                            color: "#ffffff",
                          }}
                        >
                          {isDone && <Check weight="bold" className="h-2.5 w-2.5" />}
                        </span>
                        <span className="leading-snug">{item}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* Tier 3: Next step & key dates/fees */}
          {(brief.reason || detailItems.length > 0) && (
            <div
              className="mt-1.5 border-t pt-1.5"
              style={{ borderColor: "var(--border-hairline)" }}
            >
              {brief.reason && (
                <p
                  className="m-0 flex items-start gap-1.5 text-[11.5px] leading-snug"
                  style={{ color: "var(--ink-secondary)" }}
                >
                  <ArrowRight weight="duotone" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--human-ink)]" />
                  <span>{brief.reason}</span>
                </p>
              )}
              {detailItems.length > 0 && (
                <div
                  aria-label="Escalation policy details"
                  className="mt-1.5 flex flex-wrap items-center gap-1"
                >
                  {detailItems.map((item, idx) => (
                    <span
                      key={`${idx}-${item}`}
                      className="font-mono-meta inline-flex items-center rounded-[5px] px-1.5 py-[1px] text-[10.5px] font-medium"
                      style={{
                        background: "var(--bg-subtle-solid)",
                        color: "var(--ink-secondary)",
                        boxShadow: "inset 0 0 0 1px var(--border-hairline)",
                      }}
                    >
                      {item}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
