import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import {
  ArrowsClockwise,
  Check,
  GearSix,
  Moon,
  Pause,
  Play,
  SidebarSimple,
  Sun,
  Sparkle,
  WifiSlash,
  X,
} from "@phosphor-icons/react";
import type { CopilotApiClient } from "../../adapters/api/types";
import type { MailPageAdapter } from "../../adapters/mail/types";
import { useCopilot } from "../../hooks/useCopilot";
import type { AnalyzeEmailResponse, EmailRecord } from "../../types/domain";
import { HuskyAvatar } from "../brand/HuskyMark";
import { ActionBar } from "./ActionBar";
import {
  PolicyIndexGlyph,
  QuillGlyph,
  TimelineGlyph,
} from "./AssistantIcons";
import { DraftWorkspace } from "./DraftWorkspace";
import { FollowupTab } from "./FollowupTab";
import { ReviewPopover } from "./ReviewPopover";
import { TriageHeader } from "./TriageHeader";
import "./margin-assistant.css";

export type CopilotTabId = "draft" | "ask" | "context";

export interface CopilotPanelProps {
  mailAdapter: MailPageAdapter;
  apiClient: CopilotApiClient;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  apiBaseUrl?: string;
  onChangeApiBaseUrl?: (url: string) => void;
  onSwitchToDemo?: () => void;
  onSwitchToLive?: () => void;
  debounceMs?: number;
  hydratedRecord?: AnalyzeEmailResponse | null;
  editedDrafts?: Map<string, string>;
  onRecordMutated?: (updated: EmailRecord) => void;
  liveComposerText?: string | null;
  onSendDemo?: () => boolean;
  demoSent?: boolean;
  compactHeader?: boolean;
  onHide?: () => void;
  hasReadingPane?: boolean;
  contextPanel?: ReactNode;
  contextCount?: number;
  requestedTab?: { tab: CopilotTabId; seq: number } | null;
}

const CHECK_STEPS = ["Redacting locally", "Matching UW policies", "Checking claims"] as const;

function CalmCheckingState({ subject, debouncing }: { subject: string; debouncing: boolean }) {
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (debouncing) {
      setStep(0);
      return;
    }
    const t1 = setTimeout(() => setStep(1), 450);
    const t2 = setTimeout(() => setStep(2), 1100);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [debouncing, subject]);

  return (
    <div className="px-4 py-8" aria-busy="true" aria-label="Analyzing email">
      <div
        className="apple-card p-5 text-center"
        style={{ border: "1px solid var(--accent-border)" }}
      >
        <div className="flex flex-col items-center">
          <p
            className="font-display m-0 text-[14px] font-semibold"
            style={{ color: "var(--ink-primary)" }}
          >
            Checking UW policies…
          </p>
          <p
            className="mt-1 mb-4 max-w-[240px] truncate text-[12px]"
            style={{ color: "var(--ink-muted)" }}
          >
            {subject}
          </p>

          <ol className="m-0 flex w-full list-none flex-col gap-1.5 p-0 text-left text-[12px]">
            {CHECK_STEPS.map((label, idx) => {
              const isComplete = idx < step;
              const isCurrent = idx === step;
              return (
                <li
                  key={label}
                  className="flex items-center gap-2.5 rounded-[8px] px-3 py-2 transition-colors duration-200"
                  style={{
                    background: isCurrent ? "var(--bg-subtle)" : "transparent",
                    color: isCurrent
                      ? "var(--ink-primary)"
                      : isComplete
                        ? "var(--ink-secondary)"
                        : "var(--ink-muted)",
                    opacity: isCurrent ? 1 : isComplete ? 0.88 : 0.55,
                  }}
                >
                  {isComplete ? (
                    <span
                      className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full"
                      style={{ background: "var(--answered-bg)", color: "var(--answered-ink)" }}
                    >
                      <Check weight="bold" className="h-2.5 w-2.5" aria-hidden="true" />
                    </span>
                  ) : isCurrent ? (
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ background: "var(--uw-purple)" }}
                    />
                  ) : (
                    <span
                      className="mx-0.5 h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ background: "var(--border-strong)" }}
                    />
                  )}
                  <span className={isCurrent ? "font-medium" : ""}>{label}</span>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </div>
  );
}

export function CopilotPanel({
  mailAdapter,
  apiClient,
  theme,
  onToggleTheme,
  apiBaseUrl = "http://127.0.0.1:8000",
  onChangeApiBaseUrl,
  onSwitchToDemo,
  onSwitchToLive,
  debounceMs,
  hydratedRecord,
  editedDrafts,
  onRecordMutated,
  liveComposerText,
  onSendDemo,
  demoSent = false,
  compactHeader = false,
  onHide,
  hasReadingPane = false,
  contextPanel,
  contextCount = 0,
  requestedTab,
}: CopilotPanelProps) {
  const copilot = useCopilot(mailAdapter, apiClient, debounceMs, {
    hydratedRecord,
    editedDrafts,
    onRecordMutated,
    liveComposerText,
  });
  const tabPrefix = useId();
  const panelRef = useRef<HTMLElement>(null);
  const hasContextPanel = !!contextPanel;
  const [activeTab, setActiveTab] = useState<CopilotTabId>("draft");
  const [reviewOpen, setReviewOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [urlDraft, setUrlDraft] = useState(apiBaseUrl);
  const [nodPulse, setNodPulse] = useState(false);
  const nodTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const triggerNod = () => {
    setNodPulse(false);
    requestAnimationFrame(() => setNodPulse(true));
    if (nodTimerRef.current) clearTimeout(nodTimerRef.current);
    nodTimerRef.current = setTimeout(() => setNodPulse(false), 320);
  };

  useEffect(() => {
    return () => {
      if (nodTimerRef.current) clearTimeout(nodTimerRef.current);
    };
  }, []);

  const isDemo = apiClient.mode === "demo";
  const effectiveDecision = copilot.record
    ? (copilot.record.override_decision ?? copilot.record.decision)
    : "human";
  const effectiveOffice = copilot.record
    ? (copilot.record.override_office ?? copilot.record.office)
    : "unknown";

  const isComputing =
    copilot.phase === "loading" ||
    copilot.phase === "debouncing" ||
    copilot.verifying ||
    copilot.askingFollowup ||
    copilot.loadingNative;

  const liveSubtitle = copilot.verifying
    ? "Verifying claims…"
    : copilot.loadingNative
      ? "Translating summary…"
      : copilot.askingFollowup
        ? "Looking up UW policy…"
        : copilot.phase === "loading" || copilot.phase === "debouncing"
          ? "Analyzing message…"
          : null;

  useEffect(() => {
    setReviewOpen(false);
  }, [copilot.activeKey]);

  useEffect(() => {
    if (!requestedTab) return;
    if (requestedTab.tab === "context" && !hasContextPanel) return;
    setActiveTab(requestedTab.tab);
    setReviewOpen(false);
    const frame = requestAnimationFrame(() => {
      const tab = requestedTab.tab === "draft"
        ? panelRef.current?.querySelector<HTMLTextAreaElement>('[aria-label="Reply draft"]') ?? document.getElementById(`${tabPrefix}-draft`)
        : document.getElementById(`${tabPrefix}-${requestedTab.tab}`);
      (tab ?? panelRef.current)?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [requestedTab, hasContextPanel, tabPrefix]);

  const handleSaveSettings = (e: FormEvent) => {
    e.preventDefault();
    onChangeApiBaseUrl?.(urlDraft.trim());
    setSettingsOpen(false);
  };

  const handleVerify = async () => {
    const res = await copilot.verifyCurrentDraft();
    if (res) triggerNod();
  };

  const handleInsert = async () => {
    const ok = await copilot.insertDraft();
    if (ok) triggerNod();
  };

  const tabs: Array<{ id: CopilotTabId; label: string; icon: ReactNode }> = [
    { id: "draft", label: "Draft", icon: <QuillGlyph className="h-4 w-4" /> },
    {
      id: "ask",
      label:
        copilot.followupMessages.length > 0
          ? `Ask Policy (${Math.ceil(copilot.followupMessages.length / 2)})`
          : "Ask Policy",
      icon: <PolicyIndexGlyph className="h-4 w-4" />,
    },
    ...(contextPanel
      ? [
          {
            id: "context" as const,
            label: contextCount > 0 ? `Context (${contextCount})` : "Context",
            icon: <TimelineGlyph className="h-4 w-4" />,
          },
        ]
      : []),
  ];

  return (
    <MotionConfig reducedMotion="user">
      <aside
        ref={panelRef}
        tabIndex={-1}
        aria-label="Husky Help Desk Copilot"
        className={`${compactHeader ? "margin-assistant" : "apple-glass-sheet"} relative flex h-full w-full flex-col overflow-hidden select-text`}
        style={{ background: "var(--pane-sidebar)", color: "var(--ink-primary)" }}
      >
        <header
          className="margin-assistant-heading flex h-[52px] shrink-0 items-center justify-between gap-2 border-b px-3"
          style={{ borderColor: "var(--divider)" }}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            {compactHeader ? (
              <Sparkle size={18} weight="regular" aria-hidden="true" fill={`url(#${tabPrefix}-sparkle)`}>
                <defs>
                  <linearGradient id={`${tabPrefix}-sparkle`} x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#4f88e8" />
                    <stop offset="100%" stopColor="#d970bd" />
                  </linearGradient>
                </defs>
              </Sparkle>
            ) : (
              <HuskyAvatar size="header" mood={isComputing ? "working" : nodPulse ? "nod" : "calm"} />
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="margin-assistant-name font-display truncate text-[13.5px] font-semibold leading-tight">
                  {compactHeader ? "AI Assistant" : "Husky Assistant"}
                </span>
                {!compactHeader && (
                  <button
                    type="button"
                    onClick={() => (isDemo ? onSwitchToLive?.() : onSwitchToDemo?.())}
                    className="apple-btn-secondary font-mono-meta cursor-pointer rounded-full px-2 py-[1px] text-[10px] font-medium"
                    style={{
                      color: isDemo ? "var(--ink-muted)" : "var(--answered-ink)",
                    }}
                  >
                    {isDemo ? "Demo" : "Live"}
                  </button>
                )}
              </div>
              {liveSubtitle && (
                <div className="mt-0.5 truncate text-[11px] font-medium text-[var(--uw-purple)]" role="status">
                  {liveSubtitle}
                </div>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {compactHeader && onHide && (
              <button
                type="button"
                onClick={onHide}
                aria-label="Hide AI Assistant"
                title="Hide AI Assistant"
                className="margin-assistant-hide"
              >
                <SidebarSimple size={18} weight="duotone" aria-hidden="true" />
              </button>
            )}
            {!compactHeader && (
              <button
                type="button"
                onClick={() => copilot.setAutoAnalyze(!copilot.autoAnalyze)}
                aria-label={copilot.autoAnalyze ? "Pause auto-analyze" : "Resume auto-analyze"}
                aria-pressed={!copilot.autoAnalyze}
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  color: copilot.autoAnalyze ? "var(--ink-muted)" : "var(--human-ink)",
                }}
                title={
                  copilot.autoAnalyze
                    ? "Auto-analyze ON (click to pause)"
                    : "Auto-analyze PAUSED (click to resume)"
                }
              >
                {copilot.autoAnalyze ? (
                  <Pause weight="duotone" className="h-[18px] w-[18px]" />
                ) : (
                  <Play weight="duotone" className="h-[18px] w-[18px]" />
                )}
              </button>
            )}

            {!compactHeader && (
              <button
                type="button"
                disabled={!copilot.activeEmail || copilot.phase === "loading"}
                onClick={() => void copilot.reanalyze()}
                aria-label="Re-analyze email"
                className="apple-btn-secondary inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] disabled:opacity-35"
                style={{ color: "var(--ink-secondary)" }}
                title="Re-run policy analysis"
              >
                <ArrowsClockwise
                  weight="duotone"
                  className={`h-[18px] w-[18px] ${copilot.phase === "loading" ? "animate-spin" : ""}`}
                />
              </button>
            )}

            {!compactHeader && (
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label="Toggle color theme"
                className="apple-btn-secondary inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px]"
                style={{ color: "var(--ink-secondary)" }}
                title={`Switch to ${theme === "light" ? "dark" : "light"} theme`}
              >
                {theme === "light" ? (
                  <Moon weight="duotone" className="h-[18px] w-[18px]" />
                ) : (
                  <Sun weight="duotone" className="h-[18px] w-[18px]" />
                )}
              </button>
            )}

            {!compactHeader && onChangeApiBaseUrl && (
              <button
                type="button"
                onClick={() => {
                  setUrlDraft(apiBaseUrl);
                  setSettingsOpen((v) => !v);
                }}
                aria-label="API settings"
                className="apple-btn-secondary inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px]"
                style={{
                  color: settingsOpen ? "var(--uw-purple)" : "var(--ink-secondary)",
                }}
                title="Configure FastAPI endpoint"
              >
                <GearSix weight="duotone" className="h-[18px] w-[18px]" />
              </button>
            )}
          </div>
        </header>

        {/* Settings Drawer (extension mode) */}
        <AnimatePresence initial={false}>
          {settingsOpen && onChangeApiBaseUrl && !compactHeader && (
            <motion.form
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.16 }}
              onSubmit={handleSaveSettings}
              className="overflow-hidden border-b px-4 py-2.5"
              style={{ borderColor: "var(--divider)" }}
            >
              <label className="block text-[11.5px] font-medium" style={{ color: "var(--ink-secondary)" }}>
                FastAPI backend URL
                <div className="mt-1.5 flex gap-1.5">
                  <input
                    type="url"
                    value={urlDraft}
                    onChange={(e) => setUrlDraft(e.target.value)}
                    className="apple-recessed-well font-mono-meta min-w-0 flex-1 rounded-[8px] px-2.5 py-1 text-[11.5px] outline-none"
                    style={{ color: "var(--ink-primary)" }}
                  />
                  <button
                    type="submit"
                    className="apple-btn-primary cursor-pointer rounded-[8px] px-3 py-1 text-[12px] font-semibold"
                  >
                    Save
                  </button>
                </div>
              </label>
            </motion.form>
          )}
        </AnimatePresence>

        {/* States */}
        {copilot.phase === "idle" && (
          <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
            {!compactHeader && <HuskyAvatar size="lg" className="mb-3.5" />}
            <p
              className="font-display m-0 text-[14.5px] font-semibold"
              style={{ color: "var(--ink-primary)" }}
            >
              Select an email in Outlook
            </p>
            <p className="mt-1 mb-0 text-[12px] leading-relaxed" style={{ color: "var(--ink-muted)" }}>
              Personal details are redacted locally before UW policy replies are drafted.
            </p>
          </div>
        )}

        {copilot.phase === "waiting_manual" && copilot.activeEmail && (
          <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
            {!compactHeader && <HuskyAvatar size="md" className="mb-3" />}
            <p className="font-display m-0 text-[14px] font-semibold" style={{ color: "var(--ink-primary)" }}>
              Auto-analyze is paused
            </p>
            <p
              className="mt-1 mb-4 max-w-[260px] truncate text-[12px]"
              style={{ color: "var(--ink-muted)" }}
            >
              {copilot.activeEmail.subject}
            </p>
            <button
              type="button"
              onClick={() => void copilot.analyzeNow()}
              className="apple-btn-primary h-[34px] cursor-pointer rounded-[9px] px-4 text-[12.5px] font-semibold"
            >
              Analyze email
            </button>
          </div>
        )}

        {(copilot.phase === "debouncing" || copilot.phase === "loading") && copilot.activeEmail && (
          <div className="flex-1 overflow-y-auto">
            <CalmCheckingState
              subject={copilot.activeEmail.subject}
              debouncing={copilot.phase === "debouncing"}
            />
          </div>
        )}

        {copilot.phase === "error" && copilot.error && (
          <div className="flex flex-1 flex-col justify-center px-4">
            <div className="apple-card p-4">
              <div className="flex items-center gap-2 text-[13px] font-semibold">
                <WifiSlash weight="duotone" className="h-5 w-5" style={{ color: "var(--refused-ink)" }} />
                {copilot.error.isNetworkError ? "Local backend offline" : "Analysis failed"}
              </div>
              <p
                className="mt-1.5 mb-3 text-[12px] leading-relaxed"
                style={{ color: "var(--ink-secondary)" }}
              >
                {copilot.error.message}
              </p>
              {copilot.error.isNetworkError && (
                <code
                  className="apple-recessed-well font-mono-meta mb-3 block overflow-x-auto rounded-[8px] px-2.5 py-2 text-[10.5px]"
                  style={{ color: "var(--ink-secondary)" }}
                >
                  python3 -m uvicorn api.app:create_app --factory --reload
                </code>
              )}
              <div className="flex items-center gap-2">
                {onSwitchToDemo && !isDemo && (
                  <button
                    type="button"
                    onClick={onSwitchToDemo}
                    className="apple-btn-primary h-8 flex-1 cursor-pointer rounded-[8px] px-3 text-[12px] font-semibold"
                  >
                    Switch to Demo Mode
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void copilot.analyzeNow()}
                  className="apple-btn-secondary h-8 cursor-pointer rounded-[8px] px-3 text-[12px] font-medium"
                >
                  Retry
                </button>
              </div>
            </div>
          </div>
        )}

        {copilot.phase === "ready" && copilot.record && (
          <>
            {!hasReadingPane && <TriageHeader record={copilot.record} />}

            {/* Segmented Mode Control */}
            <div className="margin-tabs-wrap shrink-0 border-b px-3 py-2" style={{ borderColor: "var(--divider)" }}>
              <div
                role="tablist"
                aria-label="Copilot views"
                className="apple-recessed-well relative grid rounded-[9px] p-[2.5px]"
                style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
              >
                {tabs.map((tab) => {
                  const selected = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      id={`${tabPrefix}-${tab.id}`}
                      aria-controls={`${tabPrefix}-panel-${tab.id}`}
                      tabIndex={selected ? 0 : -1}
                      onKeyDown={(event) => {
                        const index = tabs.findIndex((item) => item.id === tab.id);
                        let next: number;
                        switch (event.key) {
                          case "ArrowLeft": next = (index - 1 + tabs.length) % tabs.length; break;
                          case "ArrowRight": next = (index + 1) % tabs.length; break;
                          case "Home": next = 0; break;
                          case "End": next = tabs.length - 1; break;
                          default: return;
                        }
                        event.preventDefault();
                        const button = document.getElementById(`${tabPrefix}-${tabs[next].id}`);
                        button?.focus();
                        setActiveTab(tabs[next].id);
                        setReviewOpen(false);
                      }}
                      aria-selected={selected}
                      onClick={() => {
                        setActiveTab(tab.id);
                        setReviewOpen(false);
                      }}
                      className="relative z-10 inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[7px] py-1 text-[11.5px] transition-colors"
                      style={{
                        background: selected ? "var(--bg-selected)" : undefined,
                        color: selected ? "var(--uw-purple)" : "var(--ink-muted)",
                        fontWeight: selected ? 600 : 500,
                        boxShadow: selected ? "var(--shadow-segmented-pill)" : "none",
                      }}
                    >
                      {!compactHeader && tab.icon}
                      <span className="truncate">{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {activeTab === "draft" && (
              <>
                <div
                  key={copilot.record.email_key}
                  role="tabpanel" id={`${tabPrefix}-panel-draft`} aria-labelledby={`${tabPrefix}-draft`}
                  className="hhd-scroll flex flex-1 flex-col gap-2.5 overflow-y-auto px-3 py-2.5"
                >
                <button type="button" className="self-end px-3 py-1 text-[12px]" onClick={() => setReviewOpen(v => !v)} aria-expanded={reviewOpen}>Review</button>
                  <DraftWorkspace
                    record={copilot.record}
                    effectiveDecision={effectiveDecision}
                    draftText={copilot.draftText}
                    draftDirty={copilot.draftDirty}
                    onChangeDraft={copilot.setDraftText}
                    onResetDraft={copilot.resetDraft}
                    dualLanguage={copilot.dualLanguage}
                    loadingNative={copilot.loadingNative}
                    onToggleDualLanguage={(val) => void copilot.toggleDualLanguage(val)}
                    verifying={copilot.verifying}
                    preSendResult={copilot.preSendResult}
                    preSendStale={copilot.preSendStale}
                    onReverify={() => void handleVerify()}
                  />
                </div>

                <AnimatePresence>
                  {reviewOpen && (
                    <ReviewPopover
                      record={copilot.record}
                      draftText={copilot.draftText}
                      saving={copilot.savingReview}
                      onClose={() => setReviewOpen(false)}
                      onSubmit={async (req) => {
                        const updated = await copilot.submitReview(req);
                        if (updated) triggerNod();
                        return updated;
                      }}
                    />
                  )}
                </AnimatePresence>

                <ActionBar
                  decision={effectiveDecision}
                  verifying={copilot.verifying}
                  verified={copilot.preSendResult?.status === "supported" && !copilot.preSendStale}
                  demoSend={Boolean(onSendDemo)}
                  sent={demoSent}
                  canInsert={Boolean(copilot.draftText.trim())}
                  savingReview={copilot.savingReview}
                  onInsert={() => {
                    if (!onSendDemo) { void handleInsert(); return; }
                    if (copilot.verifying || copilot.preSendStale || copilot.preSendResult?.status !== "supported" || !copilot.draftText.trim() || demoSent) return;
                    onSendDemo();
                  }}
                  onVerify={() => void handleVerify()}
                  onDismissRefused={() =>
                    void copilot.submitReview({
                      review_status: "approved",
                      note: "Blocked request dismissed without reply.",
                    })
                  }
                />
              </>
            )}

            {activeTab === "ask" && (
              <div role="tabpanel" id={`${tabPrefix}-panel-ask`} aria-labelledby={`${tabPrefix}-ask`} className="min-h-0 flex-1">
                <FollowupTab
                  record={copilot.record}
                  effectiveOffice={effectiveOffice}
                  messages={copilot.followupMessages}
                  asking={copilot.askingFollowup}
                  onSend={copilot.sendFollowup}
                />
              </div>
            )}

            {activeTab === "context" && contextPanel && (
              <div role="tabpanel" id={`${tabPrefix}-panel-context`} aria-labelledby={`${tabPrefix}-context`} className="hhd-scroll min-h-0 flex-1 overflow-y-auto px-3.5 py-2.5">
                {contextPanel}
                {compactHeader && (
                  <button
                    type="button"
                    onClick={() => void copilot.reanalyze()}
                    className="mt-3 cursor-pointer rounded px-1 py-1 text-[12px] font-medium text-[var(--uw-purple)] hover:underline"
                  >
                    Re-analyze email
                  </button>
                )}
              </div>
            )}
          </>
        )}

        {/* Toast Notification */}
        <AnimatePresence>
          {copilot.toast && (
            <motion.div
              key={copilot.toast.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              transition={{ duration: 0.16 }}
              role="status"
              className="apple-glass-popover pointer-events-auto absolute right-3.5 bottom-16 left-3.5 z-20 flex items-center justify-between gap-2 rounded-[10px] px-3 py-2 text-[12px] font-medium"
              style={{
                color:
                  copilot.toast.tone === "success"
                    ? "var(--answered-ink)"
                    : copilot.toast.tone === "warning"
                      ? "var(--human-ink)"
                      : "var(--ink-primary)",
              }}
            >
              <span className="min-w-0 truncate">{copilot.toast.message}</span>
              <button
                type="button"
                onClick={copilot.dismissToast}
                aria-label="Dismiss notification"
                className="inline-flex shrink-0 cursor-pointer items-center justify-center opacity-65 hover:opacity-100"
                style={{ background: "transparent", border: 0, boxShadow: "none", color: "var(--ink-muted)" }}
              >
                <X weight="regular" className="h-4 w-4" aria-hidden="true" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </aside>
    </MotionConfig>
  );
}
