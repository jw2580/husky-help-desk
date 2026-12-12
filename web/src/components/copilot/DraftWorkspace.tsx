import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowCounterClockwise,
  ArrowUUpLeft,
  ArrowUpRight,
  CaretDown,
  CircleNotch,
  Trash,
} from "@phosphor-icons/react";
import { alignDraftClaims, removeSpanFromDraft } from "../../lib/privacyXray";
import { isNonEnglish, safeExternalUrl } from "../../lib/utils";
import {
  OFFICE_LABELS,
  type Decision,
  type DraftVerifyResponse,
  type EmailRecord,
  type Office,
} from "../../types/domain";
import {
  OfficeGlyph,
  PolicyIndexGlyph,
  ProofShieldGlyph,
  QuillGlyph,
} from "./AssistantIcons";

interface DraftWorkspaceProps {
  record: EmailRecord;
  effectiveDecision?: Decision;
  draftText: string;
  draftDirty: boolean;
  onChangeDraft: (text: string) => void;
  onResetDraft: () => void;
  dualLanguage: boolean;
  nativeSummaryStale: boolean;
  loadingNative: boolean;
  onToggleDualLanguage: (enabled: boolean) => void;
  verifying?: boolean;
  preSendResult?: DraftVerifyResponse | null;
  preSendStale?: boolean;
  onReverify?: () => void;
  headerAction?: ReactNode;
}

type FooterDrawer = null | "sources" | "removed" | "details";

function isKnownOffice(val: string | undefined): val is Office {
  return Boolean(val && val in OFFICE_LABELS);
}

/**
 * Calm archival-paper Reply Draft workspace.
 * Remains completely still while reading and editing; shows active border cue
 * only during verification or translation.
 */
export function DraftWorkspace({
  record,
  effectiveDecision,
  draftText,
  draftDirty,
  onChangeDraft,
  onResetDraft,
  dualLanguage,
  nativeSummaryStale,
  loadingNative,
  onToggleDualLanguage,
  verifying = false,
  preSendResult = null,
  preSendStale = false,
  onReverify,
  headerAction,
}: DraftWorkspaceProps) {
  const [canvasMode, setCanvasMode] = useState<"edit" | "proof">("edit");
  const [openDrawer, setOpenDrawer] = useState<FooterDrawer>(null);
  const [activeClaimIdx, setActiveClaimIdx] = useState<number | null>(null);
  const [keptClaims, setKeptClaims] = useState<Record<number, boolean>>({});
  const [undoSnapshot, setUndoSnapshot] = useState<string | null>(null);

  const decision = effectiveDecision ?? record.override_decision ?? record.decision;
  const isRefused = decision === "refused";
  const isAnswered = decision === "answered";
  const nonEnglish = isNonEnglish(record.language);
  const isIntelligenceActive = verifying || loadingNative;

  useEffect(() => {
    if (preSendResult && !isRefused && !preSendStale) {
      setCanvasMode("proof");
      setActiveClaimIdx(null);
      setKeptClaims({});
    } else {
      setCanvasMode("edit");
    }
  }, [preSendResult, isRefused, preSendStale]);

  useEffect(() => {
    if (preSendStale) {
      setCanvasMode("edit");
      setActiveClaimIdx(null);
    }
  }, [draftText, preSendStale]);

  useEffect(() => {
    setOpenDrawer(null);
    setUndoSnapshot(null);
    setCanvasMode("edit");
  }, [record.email_key]);

  const details = record.details ?? record.escalation_brief?.details;
  const detailItems = useMemo(() => {
    if (!details || isRefused) return [];
    return [...details.deadlines, ...details.fees, ...details.required_documents];
  }, [details, isRefused]);

  const policyLinks =
    record.escalation_brief?.policy_links?.length > 0
      ? record.escalation_brief.policy_links
      : record.policies.map((p) => ({ id: p.title, title: p.title, url: p.url, office: "" }));

  const aligned = useMemo(
    () => (preSendResult ? alignDraftClaims(draftText, preSendResult.checks) : null),
    [draftText, preSendResult],
  );

  const unsupportedCount = preSendResult
    ? preSendResult.checks.filter((c) => c.status === "unsupported").length
    : 0;

  const uniqueMatchedPolicies = useMemo(() => {
    if (!preSendResult) return [];
    const seen = new Map<string, { id: string; title: string; url: string }>();
    for (const check of preSendResult.checks) {
      for (const pol of check.matched_policies) {
        const key = pol.id || pol.title;
        if (!seen.has(key)) seen.set(key, pol);
      }
    }
    return Array.from(seen.values());
  }, [preSendResult]);

  const rows = isRefused ? 4 : isAnswered ? 8 : 7;
  const showProof = canvasMode === "proof" && preSendResult && aligned && !isRefused;

  const handleRemoveClaim = (start: number, end: number) => {
    setUndoSnapshot(draftText);
    onChangeDraft(removeSpanFromDraft(draftText, start, end));
    setActiveClaimIdx(null);
  };

  const handleUndo = () => {
    if (undoSnapshot === null) return;
    onChangeDraft(undoSnapshot);
    setUndoSnapshot(null);
  };

  const activeClaimSeg =
    aligned && activeClaimIdx !== null
      ? aligned.segments.find(
          (seg) => seg.kind === "claim" && seg.checkIndex === activeClaimIdx,
        )
      : null;

  const toggleDrawer = (target: FooterDrawer) => {
    setOpenDrawer((prev) => (prev === target ? null : target));
  };

  const hasFooterItems =
    !isRefused &&
    (policyLinks.length > 0 || record.left_out.length > 0 || detailItems.length > 0);

  return (
    <div className="margin-draft flex grow shrink-0 flex-col">
      {/* Single Editorial Paper Card (no nested perimeter rings) */}
      <div
        className="margin-draft-sheet apple-card relative flex grow shrink-0 flex-col overflow-hidden transition-shadow duration-150"
        data-checking={isIntelligenceActive || undefined}
        style={{
          boxShadow: isIntelligenceActive
            ? "0 0 0 1.5px var(--uw-purple), var(--shadow-card)"
            : "var(--shadow-card)",
        }}
      >
        {/* Card Header Bar */}
        <div
          className="margin-draft-heading flex items-center justify-between gap-2 border-b px-3.5 py-2"
          style={{ borderColor: "var(--border-hairline)" }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <span
              className="apple-icon-tile h-5.5 w-5.5 shrink-0"
              style={{
                background: showProof && !preSendStale && preSendResult.status === "supported" ? "var(--answered-bg)" : "var(--accent-soft)",
                color: showProof && !preSendStale && preSendResult.status === "supported" ? "var(--answered-ink)" : "var(--uw-purple)",
              }}
            >
              {showProof ? (
                <ProofShieldGlyph className="h-4 w-4" />
              ) : (
                <QuillGlyph className="h-4 w-4" />
              )}
            </span>
            <label
              htmlFor="hhd-reply-draft"
              className="truncate text-[12px] font-semibold tracking-tight"
              style={{ color: "var(--ink-primary)" }}
            >
              {isRefused ? "Standard refusal" : "Reply draft"}
            </label>
            {draftDirty && !isRefused && (
              <span className="shrink-0 text-[11px]" style={{ color: "var(--ink-muted)" }}>
                · edited
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {headerAction}
            {preSendResult && !isRefused && (
              <div
                role="group"
                aria-label="Draft view mode"
                className="apple-recessed-well inline-flex rounded-[8px] p-[2px] text-[11px] font-medium"
              >
                <button
                  type="button"
                  onClick={() => setCanvasMode("edit")}
                  className="cursor-pointer rounded-[6px] px-2 py-0.5 transition-colors"
                  style={{
                    background: canvasMode === "edit" ? "var(--bg-selected)" : undefined,
                    color: canvasMode === "edit" ? "var(--uw-purple)" : "var(--ink-muted)",
                    fontWeight: canvasMode === "edit" ? 600 : 500,
                    boxShadow: canvasMode === "edit" ? "var(--shadow-segmented-pill)" : "none",
                  }}
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => setCanvasMode("proof")}
                  className="cursor-pointer rounded-[6px] px-2 py-0.5 transition-colors"
                  style={{
                    background: canvasMode === "proof" ? "var(--bg-selected)" : undefined,
                    color: canvasMode === "proof" ? "var(--uw-purple)" : "var(--ink-muted)",
                    fontWeight: canvasMode === "proof" ? 600 : 500,
                    boxShadow: canvasMode === "proof" ? "var(--shadow-segmented-pill)" : "none",
                  }}
                >
                  Review results
                </button>
              </div>
            )}

            {nonEnglish && !isRefused && (
              <div
                role="group"
                aria-label="Reply language"
                className="apple-recessed-well inline-flex rounded-[8px] p-[2px] text-[11px] font-medium"
              >
                <button
                  type="button"
                  onClick={() => onToggleDualLanguage(false)}
                  className="cursor-pointer rounded-[6px] px-1.5 py-0.5 transition-colors"
                  style={{
                    background: !dualLanguage ? "var(--bg-selected)" : undefined,
                    color: !dualLanguage ? "var(--ink-primary)" : "var(--ink-muted)",
                    boxShadow: !dualLanguage ? "var(--shadow-segmented-pill)" : "none",
                  }}
                >
                  EN
                </button>
                <button
                  type="button"
                  onClick={() => onToggleDualLanguage(true)}
                  className="cursor-pointer rounded-[6px] px-1.5 py-0.5 transition-colors"
                  style={{
                    background: dualLanguage ? "var(--bg-selected)" : undefined,
                    color: dualLanguage ? "var(--ink-primary)" : "var(--ink-muted)",
                    boxShadow: dualLanguage ? "var(--shadow-segmented-pill)" : "none",
                  }}
                >
                  EN + {record.language}
                </button>
              </div>
            )}

            {undoSnapshot !== null && (
              <button
                type="button"
                onClick={handleUndo}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium transition-opacity hover:opacity-80"
                style={{ background: "var(--accent-soft)", color: "var(--uw-purple)" }}
              >
                <ArrowUUpLeft weight="duotone" className="h-3 w-3" />
                Undo
              </button>
            )}


            {draftDirty && !isRefused && (
              <button
                type="button"
                onClick={onResetDraft}
                aria-label="Reset draft"
                className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[7px] transition-colors hover:bg-[var(--bg-hover)]"
                style={{ color: "var(--ink-muted)" }}
                title="Reset draft"
              >
                <ArrowCounterClockwise weight="duotone" className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        <div role="group" aria-label="Reply recipient"
          className="flex items-baseline gap-2 pb-2 text-[12px]">
          <span className="shrink-0" style={{ color: "var(--ink-muted)" }}>To: </span>
          <span className="min-w-0 break-all" style={{ color: "var(--ink-primary)" }}>{record.email_id}</span>
        </div>

        {/* Single Canvas: Proof / Read-Only Refusal / Plain Textarea */}
        {showProof ? (
          <section
            aria-label="Pre-Send Check results"
            aria-live="polite"
            className="flex-1 px-3.5 py-3"
            style={{ opacity: preSendStale ? 0.78 : 1 }}
          >
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
              <span
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-[3px] font-semibold"
                style={{
                  background: !preSendStale && unsupportedCount === 0 ? "var(--answered-bg)" : "var(--human-bg)",
                  color: !preSendStale && unsupportedCount === 0 ? "var(--answered-ink)" : "var(--human-ink)",
                }}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{
                    background: !preSendStale && unsupportedCount === 0 ? "var(--answered-ink)" : "var(--human-ink)",
                  }}
                  aria-hidden="true"
                />
                {preSendStale ? "Previous check · no longer current" : unsupportedCount === 0
                  ? "All sentences supported"
                  : `${unsupportedCount} sentence${unsupportedCount === 1 ? " needs" : "s need"} review`}
              </span>

              {preSendStale && (
                <span className="inline-flex items-center gap-2 text-[11px]">
                  <span style={{ color: "var(--human-ink)" }}>Edited since check</span>
                  {onReverify && (
                    <button
                      type="button"
                      onClick={onReverify}
                      className="cursor-pointer font-semibold hover:underline"
                      style={{ color: "var(--uw-purple)" }}
                    >
                      Re-verify
                    </button>
                  )}
                </span>
              )}
            </div>

            <p
              className="m-0 min-h-[120px] text-[13px] leading-[1.7] whitespace-pre-wrap select-text"
              style={{ color: "var(--ink-primary)" }}
            >
              {aligned.segments.map((seg, i) => {
                if (seg.kind === "text") {
                  return (
                    <span
                      key={`t-${i}`}
                      onClick={() => setCanvasMode("edit")}
                      className="cursor-text"
                    >
                      {seg.text}
                    </span>
                  );
                }
                const isSupported = seg.check.status === "supported";
                const isKept = Boolean(keptClaims[seg.checkIndex]);
                const isActive = activeClaimIdx === seg.checkIndex;
                const cls = preSendStale || (isSupported && seg.check.matched_policies.length === 0) ? "" : isSupported
                  ? "hhd-proof-supported"
                  : isKept
                    ? "hhd-proof-kept"
                    : "hhd-proof-unsupported";
                const citeIndex =
                  isSupported && seg.check.matched_policies[0]
                    ? uniqueMatchedPolicies.findIndex(
                        (p) =>
                          (p.id || p.title) ===
                          (seg.check.matched_policies[0].id ||
                            seg.check.matched_policies[0].title),
                      ) + 1
                    : 0;
                return (
                  <button
                    key={`c-${seg.checkIndex}`}
                    type="button"
                    disabled={preSendStale}
                    data-active={isActive}
                    onClick={() => setActiveClaimIdx(isActive ? null : seg.checkIndex)}
                    className={`${cls} inline cursor-pointer border-0 bg-transparent p-0 text-left font-inherit`}
                    style={{ color: "inherit", font: "inherit" }}
                    title={
                      preSendStale ? "Previous check — verify the current draft" : isSupported
                        ? seg.check.matched_policies.length > 0 ? "Supported by official UW policy" : "Standard reply text"
                        : isKept
                          ? "Kept by staff"
                          : "Unverified sentence — click to remove or keep"
                    }
                  >
                    {seg.text}
                    {citeIndex > 0 && (
                      <sup
                        className="font-mono-meta ml-0.5 text-[10px] font-semibold"
                        style={{ color: "var(--answered-ink)" }}
                      >
                        [{citeIndex}]
                      </sup>
                    )}
                  </button>
                );
              })}
            </p>

            {!preSendStale && activeClaimSeg && activeClaimSeg.kind === "claim" && (
              <div
                role="region"
                aria-label="Claim details"
                className="apple-recessed-well mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-[8px] px-3 py-2 text-[11.5px]"
              >
                {activeClaimSeg.check.status === "supported" ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span style={{ color: "var(--ink-muted)" }}>
                      {activeClaimSeg.check.matched_policies.length > 0
                        ? "Source:"
                        : "Standard reply text; no policy claim."}
                    </span>
                    {activeClaimSeg.check.matched_policies.map((pol) => {
                      const href = safeExternalUrl(pol.url);
                      return href ? (
                        <a
                          key={pol.id || pol.title}
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 font-medium hover:underline"
                          style={{ color: "var(--outlook-brand)" }}
                        >
                          {pol.title}
                          <ArrowUpRight weight="duotone" className="h-3.5 w-3.5" />
                        </a>
                      ) : (
                        <span key={pol.id || pol.title} className="font-medium">
                          {pol.title}
                        </span>
                      );
                    })}
                  </div>
                ) : (
                  <>
                    <span style={{ color: "var(--human-ink)" }}>
                      {keptClaims[activeClaimSeg.checkIndex]
                        ? "Kept by staff (unverified)."
                        : "Not explicitly in UW policy."}
                    </span>
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          handleRemoveClaim(activeClaimSeg.start, activeClaimSeg.end)
                        }
                        className="inline-flex cursor-pointer items-center gap-1 font-semibold hover:underline"
                        style={{ color: "var(--refused-ink)" }}
                      >
                        <Trash weight="duotone" className="h-3.5 w-3.5" />
                        Remove sentence
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setKeptClaims((prev) => ({
                            ...prev,
                            [activeClaimSeg.checkIndex]: !prev[activeClaimSeg.checkIndex],
                          }));
                          setActiveClaimIdx(null);
                        }}
                        className="cursor-pointer font-medium hover:underline"
                        style={{ color: "var(--ink-secondary)" }}
                      >
                        {keptClaims[activeClaimSeg.checkIndex] ? "Unmark" : "Keep"}
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {aligned.unmatched.length > 0 && (
              <div
                className="mt-2.5 flex flex-col gap-1 border-t pt-2"
                style={{ borderColor: "var(--border-hairline)" }}
              >
                {aligned.unmatched.map(({ check, checkIndex }) => (
                  <div
                    key={`u-${checkIndex}`}
                    className="flex items-start gap-2 text-[11.5px]"
                    style={{
                      color:
                        check.status === "supported" ? "var(--ink-secondary)" : "var(--human-ink)",
                    }}
                  >
                    <span
                      className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{
                        background:
                          check.status === "supported"
                            ? "var(--answered-ink)"
                            : "var(--human-ink)",
                      }}
                    />
                    <span>{check.claim}</span>
                  </div>
                ))}
              </div>
            )}

            {uniqueMatchedPolicies.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11.5px]">
                {uniqueMatchedPolicies.map((pol, idx) => {
                  const href = safeExternalUrl(pol.url);
                  return href ? (
                    <a
                      key={pol.id || pol.title}
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 no-underline transition-colors hover:bg-[var(--bg-hover)]"
                      style={{ color: "var(--outlook-brand)" }}
                    >
                      <span
                        className="font-mono-meta text-[10px] font-semibold"
                        style={{ color: "var(--answered-ink)" }}
                      >
                        [{idx + 1}]
                      </span>
                      <span>{pol.title}</span>
                      <ArrowUpRight weight="duotone" className="h-3.5 w-3.5 opacity-70" />
                    </a>
                  ) : (
                    <span
                      key={pol.id || pol.title}
                      className="rounded-full px-2.5 py-0.5"
                      style={{
                        background: "var(--bg-subtle)",
                        color: "var(--ink-secondary)",
                      }}
                    >
                      [{idx + 1}] {pol.title}
                    </span>
                  );
                })}
              </div>
            )}
          </section>
        ) : isRefused ? (
          <div className="flex-1 px-3.5 py-3">
            <p
              aria-label="Standard refusal preview"
              className="m-0 text-[13px] leading-[1.68] whitespace-pre-wrap select-text"
              style={{ color: "var(--ink-secondary)" }}
            >
              {draftText}
            </p>
          </div>
        ) : (
          <div className="studio-draft-editor flex-1 px-3.5 py-3">
            {preSendStale && preSendResult && (
              <div className="mb-1.5 flex items-center justify-between text-[11.5px]">
                <span style={{ color: "var(--human-ink)" }}>Edited since check</span>
                {onReverify && (
                  <button
                    type="button"
                    onClick={onReverify}
                    className="cursor-pointer font-semibold hover:underline"
                    style={{ color: "var(--uw-purple)" }}
                  >
                    Re-verify
                  </button>
                )}
              </div>
            )}
            <textarea
              id="hhd-reply-draft"
              aria-label="Reply draft"
              value={draftText}
              onChange={(e) => onChangeDraft(e.target.value)}
              rows={rows}
              className="hhd-scroll block w-full resize-y border-0 bg-transparent p-0 text-[13px] leading-[1.68] outline-none select-text"
              style={{ color: "var(--ink-primary)" }}
              placeholder="Policy-grounded draft appears here…"
            />
          </div>
        )}

        {/* Dual-Language Summary */}
        <AnimatePresence initial={false}>
          {dualLanguage && nonEnglish && !isRefused && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.16 }}
              className="overflow-hidden border-t"
              style={{
                borderColor: "var(--border-hairline)",
                background: "var(--bg-subtle-solid)",
              }}
            >
              <div className="px-3.5 py-3">
                <div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold" style={{ color: "var(--ink-secondary)" }}>
                    {record.language} summary
                  </span>
                  <span style={{ color: "var(--ink-muted)" }}>
                    {record.native_summary?.disclaimer ??
                      "Official English policy text is binding."}
                  </span>
                </div>
                {nativeSummaryStale ? (
                  <p className="m-0 text-[12px]" style={{ color: "var(--ink-muted)" }}>
                    The summary does not reflect your edits. Only the English draft will be inserted.
                  </p>
                ) : loadingNative ? (
                  <div
                    className="inline-flex items-center gap-1.5 text-[12px]"
                    style={{ color: "var(--ink-muted)" }}
                  >
                    <CircleNotch weight="duotone" className="h-3.5 w-3.5 animate-spin" />
                    Translating summary…
                  </div>
                ) : record.native_summary ? (
                  <p
                    className="m-0 text-[12.5px] leading-relaxed select-text"
                    style={{ color: "var(--ink-primary)" }}
                  >
                    {record.native_summary.summary}
                  </p>
                ) : (
                  <p className="m-0 text-[12px]" style={{ color: "var(--ink-muted)" }}>
                    Summary unavailable right now. English policy text will be inserted.
                  </p>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Disclosure Footer — Truthful Policy Sources Only */}
        {hasFooterItems && (
          <div
            className="margin-draft-references border-t px-3.5 py-2.5"
            style={{
              borderColor: "var(--border-hairline)",
              background: "var(--bg-subtle-solid)",
            }}
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px]">
              {policyLinks.length > 0 && (
                <button
                  type="button"
                  onClick={() => toggleDrawer("sources")}
                  aria-expanded={openDrawer === "sources"}
                  className="inline-flex cursor-pointer items-center gap-1.5 transition-colors hover:underline"
                  style={{
                    color:
                      openDrawer === "sources" ? "var(--uw-purple)" : "var(--ink-secondary)",
                    fontWeight: openDrawer === "sources" ? 600 : 500,
                  }}
                >
                  <PolicyIndexGlyph className="h-4 w-4" />
                  <span>Official policy sources ({policyLinks.length})</span>
                  <CaretDown
                    weight="bold"
                    className="h-3 w-3 transition-transform duration-150"
                    style={{ transform: openDrawer === "sources" ? "rotate(180deg)" : "none" }}
                  />
                </button>
              )}

              {record.left_out.length > 0 && (
                <button
                  type="button"
                  onClick={() => toggleDrawer("removed")}
                  aria-expanded={openDrawer === "removed"}
                  className="inline-flex cursor-pointer items-center gap-1 transition-colors hover:underline"
                  style={{
                    color: "var(--human-ink)",
                    fontWeight: openDrawer === "removed" ? 600 : 500,
                  }}
                >
                  <span>
                    {record.left_out.length} claim{record.left_out.length === 1 ? "" : "s"} removed
                  </span>
                  <CaretDown
                    weight="bold"
                    className="h-3 w-3 transition-transform duration-150"
                    style={{ transform: openDrawer === "removed" ? "rotate(180deg)" : "none" }}
                  />
                </button>
              )}

              {detailItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => toggleDrawer("details")}
                  aria-expanded={openDrawer === "details"}
                  className="inline-flex cursor-pointer items-center gap-1 transition-colors hover:underline"
                  style={{
                    color: openDrawer === "details" ? "var(--ink-primary)" : "var(--ink-muted)",
                  }}
                >
                  <span>Dates &amp; fees ({detailItems.length})</span>
                  <CaretDown
                    weight="bold"
                    className="h-3 w-3 transition-transform duration-150"
                    style={{ transform: openDrawer === "details" ? "rotate(180deg)" : "none" }}
                  />
                </button>
              )}
            </div>

            <AnimatePresence initial={false}>
              {openDrawer === "sources" && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.16 }}
                  className="overflow-hidden"
                >
                  <ul className="mt-2.5 mb-0 flex list-none flex-col gap-1.5 p-0 text-[12px]">
                    {policyLinks.map((pol) => {
                      const safeHref = safeExternalUrl(pol.url);
                      const validOffice = isKnownOffice(pol.office) ? pol.office : null;
                      return (
                        <li key={`${pol.id}-${pol.title}`}>
                          {safeHref ? (
                            <a
                              href={safeHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="apple-btn-secondary flex items-center justify-between gap-2 rounded-[8px] px-2.5 py-2 no-underline"
                              style={{ color: "var(--outlook-brand)" }}
                            >
                              <span className="flex min-w-0 flex-col gap-0.5">
                                <span className="truncate font-medium">{pol.title}</span>
                                {(validOffice || pol.id) && (
                                  <span
                                    className="inline-flex items-center gap-1.5 text-[10.5px]"
                                    style={{ color: "var(--ink-muted)" }}
                                  >
                                    {validOffice && (
                                      <span className="inline-flex items-center gap-1">
                                        <OfficeGlyph office={validOffice} className="h-3 w-3" />
                                        {OFFICE_LABELS[validOffice]}
                                      </span>
                                    )}
                                    {pol.id && pol.id !== pol.title && (
                                      <span className="font-mono-meta">{pol.id}</span>
                                    )}
                                  </span>
                                )}
                              </span>
                              <ArrowUpRight weight="duotone" className="h-4 w-4 shrink-0 opacity-75" />
                            </a>
                          ) : (
                            <span
                              className="block rounded-[8px] px-2.5 py-1.5"
                              style={{
                                background: "var(--bg-control)",
                                color: "var(--ink-primary)",
                                boxShadow: "var(--shadow-control)",
                              }}
                            >
                              {pol.title}
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </motion.div>
              )}

              {openDrawer === "removed" && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.16 }}
                  className="overflow-hidden"
                >
                  <p className="mt-2 mb-1 text-[11px]" style={{ color: "var(--ink-muted)" }}>
                    Withheld automatically because official UW policy does not state it:
                  </p>
                  <ul
                    className="m-0 list-none space-y-1 p-0 text-[12px]"
                    style={{ color: "var(--ink-secondary)" }}
                  >
                    {record.left_out.map((claim, idx) => (
                      <li key={idx} className="leading-snug line-through opacity-85">
                        {claim}
                      </li>
                    ))}
                  </ul>
                </motion.div>
              )}

              {openDrawer === "details" && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.16 }}
                  className="overflow-hidden"
                >
                  <p
                    aria-label="Extracted policy details"
                    className="font-mono-meta mt-2 mb-0 text-[11px] leading-relaxed"
                    style={{ color: "var(--ink-secondary)" }}
                  >
                    {detailItems.join(" · ")}
                  </p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}
      </div>
    </div>
  );
}
