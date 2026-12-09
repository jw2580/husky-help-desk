import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowBendUpLeft,
  ArrowRight,
  ArrowsClockwise,
  ArrowsLeftRight,
  CaretDown,
  CaretRight,
  Check,
  CheckCircle,
  ClockCounterClockwise,
  DotsThree,
  DownloadSimple,
  EnvelopeSimple,
  Flag,
  Folder,
  LockKey,
  PaperPlaneTilt,
  SidebarSimple,
  Tray,
  UploadSimple,
  WarningOctagon,
  X,
} from "@phosphor-icons/react";
import type { CopilotApiClient } from "../../adapters/api/types";
import { MockInboxAdapter } from "../../adapters/mail/mock";
import { isAbortError, readLocalStorage, writeLocalStorage } from "../../lib/utils";
import {
  OFFICE_LABELS,
  countPrivateDataItems,
  effectiveDecision,
  effectiveOffice,
  emailClientKey,
  type ActiveEmail,
  type AnalyzeEmailResponse,
  type Decision,
  type EmailDetailResponse,
  type EmailListCounts,
  type EmailRecord,
  type ListEmailsParams,
  type Office,
  type PolicyGapCluster,
} from "../../types/domain";
import {
  HuskySceneAllCaughtUp,
  HuskySceneSelectEmail,
} from "../brand/HuskyIllustrations";
import {
  CrossOfficeHandoffGlyph,
  OfficeGlyph,
} from "../copilot/AssistantIcons";
import { CopilotPanel, type CopilotTabId } from "../copilot/CopilotPanel";
import { BatchImportModal, SimulateEmailModal } from "./OutlookModals";
import { PrivacyXrayBody } from "./PrivacyXrayBody";
import { EmailSummary } from "../copilot/EmailIntake";
import { SplitHandle } from "./SplitHandle";

export type QueueTab = "all" | "needs_action" | "refused" | "answered" | "cross_office";
type NarrowPane = "queue" | "reading" | "assistant";

interface OutlookInboxViewProps {
  apiClient: CopilotApiClient;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  searchQuery: string;
  queueTab: QueueTab;
  onChangeQueueTab: (tab: QueueTab) => void;
  copilotOpen: boolean;
  onToggleCopilot: () => void;
  importTrigger: number;
  newEmailTrigger: number;
  shortcutsDisabled: boolean;
  onOpenGapReplay: (cluster: PolicyGapCluster) => void;
  onDraftPolicyForRecord: (record: EmailRecord) => void;
}

const OFFICES = Object.keys(OFFICE_LABELS) as Office[];

const EMPTY_COUNTS: EmailListCounts = {
  all: 0,
  needs_action: 0,
  refused: 0,
  answered: 0,
  cross_office: 0,
};

const CONTACT_TONES = [
  "#5D6B7D",
  "#476E8E",
  "#3F7672",
  "#9B6D38",
  "#8A5252",
];

function avatarTone(emailId: string): string {
  let hash = 0;
  for (let i = 0; i < emailId.length; i++) hash = (hash * 31 + emailId.charCodeAt(i)) >>> 0;
  return CONTACT_TONES[hash % CONTACT_TONES.length];
}

function displayName(emailId: string): string {
  const local = emailId.split("@")[0] ?? "UW Student";
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join(" ");
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

function shortTime(raw: string): string {
  const parts = raw.split(" ");
  if (parts.length < 2) return raw;
  const [, month, day] = parts[0].split("-");
  return month && day ? `${Number(month)}/${Number(day)} ${parts[1]}` : raw;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function decisionDot(decision: Decision): { color: string; label: string } {
  if (decision === "answered") return { color: "var(--answered-ink)", label: "Auto-Draft" };
  if (decision === "refused") return { color: "var(--refused-ink)", label: "Blocked" };
  return { color: "var(--human-ink)", label: "Needs Staff" };
}

function clampWidth(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function OutlookInboxView({
  apiClient,
  theme,
  onToggleTheme,
  searchQuery,
  queueTab,
  onChangeQueueTab,
  copilotOpen,
  onToggleCopilot,
  importTrigger,
  newEmailTrigger,
  shortcutsDisabled,
  onOpenGapReplay,
  onDraftPolicyForRecord,
}: OutlookInboxViewProps) {
  const [foldersOpen, setFoldersOpen] = useState(false);
  const [officesExpanded, setOfficesExpanded] = useState(true);
  const [officeFilter, setOfficeFilter] = useState<Office | "all">("all");
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [narrowPane, setNarrowPane] = useState<NarrowPane>("reading");

  // Resizable column widths (Missive / shadcn v3 Mail ResizablePanelGroup pattern)
  const [queueWidth, setQueueWidth] = useState<number>(() => {
    const saved = Number(readLocalStorage("hhd_queue_width", "292"));
    return Number.isFinite(saved) && saved >= 240 ? clampWidth(saved, 240, 360) : 292;
  });
  const [assistantWidth, setAssistantWidth] = useState<number>(() => {
    const saved = Number(readLocalStorage("hhd_assistant_width", "396"));
    return Number.isFinite(saved) && saved >= 340 ? clampWidth(saved, 340, 460) : 396;
  });

  useEffect(() => {
    writeLocalStorage("hhd_queue_width", String(queueWidth));
  }, [queueWidth]);

  useEffect(() => {
    writeLocalStorage("hhd_assistant_width", String(assistantWidth));
  }, [assistantWidth]);

  const [counts, setCounts] = useState<EmailListCounts>(EMPTY_COUNTS);
  const [items, setItems] = useState<EmailRecord[]>([]);
  const [gaps, setGaps] = useState<PolicyGapCluster[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<EmailDetailResponse | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [readIds, setReadIds] = useState<Record<number, boolean>>({});

  const [redactedView, setRedactedView] = useState(false);
  // Continuous Reply composer stays docked cleanly whenever an email is selected (shadcn Mail + Missive flow)
  const [composerOpen, setComposerOpen] = useState(true);
  const [composerText, setComposerText] = useState("");
  const [justInserted, setJustInserted] = useState(false);
  const [sentNotice, setSentNotice] = useState(false);

  const [requestedCopilotTab, setRequestedCopilotTab] = useState<{
    tab: CopilotTabId;
    seq: number;
  } | null>(null);

  const [savingApprove, setSavingApprove] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [newMailOpen, setNewMailOpen] = useState(false);

  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const selectedIdRef = useRef<number | null>(selectedId);
  selectedIdRef.current = selectedId;
  const insertTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastImportTrigger = useRef(importTrigger);
  const lastNewEmailTrigger = useRef(newEmailTrigger);

  const mailAdapter = useMemo(
    () =>
      new MockInboxAdapter(null, (text) => {
        setComposerOpen(true);
        setComposerText(text);
        setSentNotice(false);
        setJustInserted(true);
        setNarrowPane("reading");
        if (insertTimerRef.current) clearTimeout(insertTimerRef.current);
        insertTimerRef.current = setTimeout(() => setJustInserted(false), 1200);
      }),
    [],
  );

  useEffect(() => {
    mailAdapter.setComposerState({ open: composerOpen, text: composerText });
  }, [composerOpen, composerText, mailAdapter]);

  useEffect(() => {
    return () => {
      if (insertTimerRef.current) clearTimeout(insertTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!moreMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [moreMenuOpen]);

  useEffect(() => {
    if (importTrigger !== lastImportTrigger.current) {
      lastImportTrigger.current = importTrigger;
      setImportOpen(true);
    }
  }, [importTrigger]);

  useEffect(() => {
    if (newEmailTrigger !== lastNewEmailTrigger.current) {
      lastNewEmailTrigger.current = newEmailTrigger;
      setNewMailOpen(true);
    }
  }, [newEmailTrigger]);

  const queryParams = useMemo<ListEmailsParams>(() => {
    const params: ListEmailsParams = { limit: 100 };
    if (queueTab === "needs_action") params.decision = "human";
    else if (queueTab === "refused") params.decision = "refused";
    else if (queueTab === "answered") params.decision = "answered";
    else if (queueTab === "cross_office") params.cross_office = true;
    if (officeFilter !== "all") params.office = officeFilter;
    return params;
  }, [queueTab, officeFilter]);

  const loadList = useCallback(
    async (signal?: AbortSignal, preferredId?: number | null) => {
      setLoadingList(true);
      setListError(null);
      try {
        const res = await apiClient.listEmails(queryParams, signal);
        if (signal?.aborted) return;
        setCounts(res.counts);
        setItems(res.items);
        setSelectedId((prev) => {
          const target = preferredId !== undefined ? preferredId : prev;
          if (target !== null && res.items.some((r) => r.id === target)) return target;
          return res.items[0]?.id ?? null;
        });
      } catch (err) {
        if (isAbortError(err)) return;
        setListError(err instanceof Error ? err.message : "Failed to load mailbox.");
      } finally {
        if (!signal?.aborted) setLoadingList(false);
      }
    },
    [apiClient, queryParams],
  );

  const loadGaps = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const res = await apiClient.getPolicyGaps(signal);
        if (!signal?.aborted) setGaps(res.gaps);
      } catch {
        // Non-blocking context lookup.
      }
    },
    [apiClient],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadList(controller.signal);
    return () => controller.abort();
  }, [loadList]);

  useEffect(() => {
    const controller = new AbortController();
    void loadGaps(controller.signal);
    return () => controller.abort();
  }, [loadGaps, counts.all, counts.needs_action]);

  const loadDetail = useCallback(
    async (id: number, signal?: AbortSignal) => {
      setLoadingDetail(true);
      try {
        const res = await apiClient.getEmailDetail(id, signal);
        if (signal?.aborted || selectedIdRef.current !== id) return;
        setDetail(res);
      } catch (err) {
        if (isAbortError(err)) return;
        setToast(err instanceof Error ? err.message : "Could not load email details.");
      } finally {
        if (!signal?.aborted) setLoadingDetail(false);
      }
    },
    [apiClient],
  );

  useEffect(() => {
    if (selectedId === null) {
      setDetail(null);
      mailAdapter.setActiveEmail(null);
      return;
    }
    setReadIds((prev) => (prev[selectedId] ? prev : { ...prev, [selectedId]: true }));
    const controller = new AbortController();
    void loadDetail(selectedId, controller.signal);
    return () => controller.abort();
  }, [selectedId, loadDetail, mailAdapter]);

  const selectedListItem = useMemo(
    () => items.find((r) => r.id === selectedId) ?? null,
    [items, selectedId],
  );
  const activeRecord: EmailRecord | null =
    detail && detail.id === selectedId ? detail : selectedListItem;
  const activeKey = activeRecord ? emailClientKey(activeRecord) : null;

  useEffect(() => {
    setComposerText("");
    setComposerOpen(Boolean(activeRecord));
    setSentNotice(false);
    setRedactedView(false);
    if (!activeRecord) {
      mailAdapter.setActiveEmail(null);
      return;
    }
    mailAdapter.setActiveEmail({
      time: activeRecord.time,
      email_id: activeRecord.email_id,
      subject: activeRecord.subject,
      body: activeRecord.body,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKey, mailAdapter]);

  const hydratedRecord = useMemo<AnalyzeEmailResponse | null>(() => {
    if (!activeRecord) return null;
    const priorCount =
      detail && detail.id === activeRecord.id ? detail.sender_timeline.length : 0;
    return {
      ...activeRecord,
      sender_history_count: priorCount,
      cached: true,
    };
  }, [activeRecord, detail]);

  const visibleItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (r) =>
        r.subject.toLowerCase().includes(q) ||
        r.email_id.toLowerCase().includes(q) ||
        displayName(r.email_id).toLowerCase().includes(q) ||
        r.body.toLowerCase().includes(q) ||
        OFFICE_LABELS[effectiveOffice(r)].toLowerCase().includes(q),
    );
  }, [items, searchQuery]);

  const handleRecordMutated = useCallback(
    (updated: EmailRecord) => {
      setItems((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      void loadList(undefined, updated.id);
      if (selectedIdRef.current === updated.id) {
        void loadDetail(updated.id);
      }
      void loadGaps();
    },
    [loadList, loadDetail, loadGaps],
  );

  const handleQuickApprove = useCallback(
    async (note = "Approved in Outlook.") => {
      if (selectedId === null || savingApprove) return;
      const targetId = selectedId;
      setSavingApprove(true);
      try {
        const updated = await apiClient.submitReview(targetId, {
          review_status: "approved",
          note,
        });
        handleRecordMutated(updated);
        setToast("Review marked approved.");
      } catch (err) {
        setToast(err instanceof Error ? err.message : "Failed to approve email.");
      } finally {
        setSavingApprove(false);
      }
    },
    [apiClient, selectedId, savingApprove, handleRecordMutated],
  );

  useEffect(() => {
    if (shortcutsDisabled || importOpen || newMailOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isEditableTarget(e.target)) return;
      const key = e.key.toLowerCase();
      if (key === "j" && visibleItems.length > 0) {
        e.preventDefault();
        const idx = visibleItems.findIndex((r) => r.id === selectedId);
        const nextIdx = idx < 0 ? 0 : Math.min(idx + 1, visibleItems.length - 1);
        setSelectedId(visibleItems[nextIdx].id);
      } else if (key === "k" && visibleItems.length > 0) {
        e.preventDefault();
        const idx = visibleItems.findIndex((r) => r.id === selectedId);
        const prevIdx = idx <= 0 ? 0 : idx - 1;
        setSelectedId(visibleItems[prevIdx].id);
      } else if (key === "e" && selectedId !== null && !savingApprove) {
        e.preventDefault();
        void handleQuickApprove("Approved via keyboard shortcut.");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    shortcutsDisabled,
    importOpen,
    newMailOpen,
    visibleItems,
    selectedId,
    savingApprove,
    handleQuickApprove,
  ]);

  const handleExportHistory = async () => {
    setMoreMenuOpen(false);
    try {
      const rows = await apiClient.exportHistory();
      const blob = new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "history.json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setToast(`Exported ${rows.length} history record${rows.length === 1 ? "" : "s"}.`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Export failed.");
    }
  };

  const handleImportBatch = async (emails: ActiveEmail[]) => {
    const res = await apiClient.analyzeBatch(emails);
    setToast(`Imported ${res.processed} new, ${res.cached} already processed.`);
    const firstId = res.records[0]?.id ?? null;
    await loadList(undefined, firstId);
    if (firstId !== null) setSelectedId(firstId);
    void loadGaps();
  };

  const handleSimulateEmail = async (email: ActiveEmail) => {
    const created = await apiClient.analyzeEmail(email);
    setToast(`Received “${created.subject}”.`);
    onChangeQueueTab("all");
    setOfficeFilter("all");
    await loadList(undefined, created.id);
    setSelectedId(created.id);
    void loadGaps();
  };

  const handleAssistantToolbarClick = () => {
    if (typeof window !== "undefined" && !window.matchMedia("(min-width: 1280px)").matches) {
      setNarrowPane((p) => (p === "assistant" ? "reading" : "assistant"));
      return;
    }
    onToggleCopilot();
  };

  const focusReplyComposer = () => {
    setComposerOpen(true);
    setNarrowPane("reading");
    requestAnimationFrame(() => composerRef.current?.focus());
  };

  const folders: Array<{ id: QueueTab; shortLabel: string; label: string; count: number; dot?: string }> = [
    { id: "all", shortLabel: "All", label: "Inbox (All)", count: counts.all },
    { id: "needs_action", shortLabel: "Needs Action", label: "Needs Action", count: counts.needs_action, dot: "var(--human-ink)" },
    { id: "refused", shortLabel: "Refused", label: "Security Refused", count: counts.refused, dot: "var(--refused-ink)" },
    { id: "answered", shortLabel: "Auto", label: "Auto-Handled", count: counts.answered, dot: "var(--answered-ink)" },
    { id: "cross_office", shortLabel: "Cross", label: "Cross-Office", count: counts.cross_office, dot: "var(--uw-purple)" },
  ];

  const hideRowDecisionDot =
    queueTab === "needs_action" || queueTab === "refused" || queueTab === "answered";

  const activeDec = activeRecord ? effectiveDecision(activeRecord) : null;
  const activeOff = activeRecord ? effectiveOffice(activeRecord) : null;
  const activeSecondaryOffices = activeRecord?.escalation_brief?.secondary_offices ?? [];
  const activePrivateCount = activeRecord ? countPrivateDataItems(activeRecord.private_data) : 0;
  const senderTimeline = detail && detail.id === selectedId ? detail.sender_timeline : [];
  const reviewActions = detail && detail.id === selectedId ? detail.review_actions : [];
  const hasFiltersActive = searchQuery.trim() !== "" || officeFilter !== "all";

  const matchedGap = useMemo(() => {
    if (!activeRecord || activeDec !== "human") return null;
    return (
      gaps.find((g) => g.record_ids.includes(activeRecord.id)) ??
      gaps.find((g) => g.office === activeOff && g.count >= 2) ??
      null
    );
  }, [activeRecord, activeDec, activeOff, gaps]);

  const copilotContextSlot = activeRecord ? (
    <div className="flex flex-col gap-4 text-[12.5px]">
      <section aria-label="Sender Timeline">
        <div
          className="mb-1.5 flex items-center justify-between text-[11px] font-semibold tracking-wide uppercase"
          style={{ color: "var(--ink-muted)" }}
        >
          <span className="inline-flex items-center gap-1.5">
            <ClockCounterClockwise weight="duotone" className="h-4 w-4" style={{ color: "var(--slate-accent)" }} />
            Sender Timeline
          </span>
          <span
            className="font-mono-meta rounded-full px-1.5 py-0.5 text-[10.5px]"
            style={{ background: "var(--bg-subtle)", color: "var(--ink-secondary)" }}
          >
            {senderTimeline.length}
          </span>
        </div>
        {senderTimeline.length === 0 ? (
          <p className="m-0 text-[12px]" style={{ color: "var(--ink-muted)" }}>
            No earlier emails from this sender.
          </p>
        ) : (
          <div className="apple-card divide-y divide-[var(--border-hairline)] overflow-hidden">
            {senderTimeline.map((prior) => (
              <button
                key={prior.id}
                type="button"
                onClick={() => setSelectedId(prior.id)}
                className="flex w-full cursor-pointer flex-col gap-0.5 px-3 py-2 text-left transition-colors hover:bg-[var(--bg-hover)]"
              >
                <span className="truncate font-medium" style={{ color: "var(--ink-primary)" }}>
                  {prior.subject}
                </span>
                <span
                  className="font-mono-meta flex items-center justify-between text-[11px]"
                  style={{ color: "var(--ink-muted)" }}
                >
                  <span>{shortTime(prior.time)}</span>
                  <span>{effectiveDecision(prior)}</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section aria-label="Review history">
        <div
          className="mb-1.5 flex items-center justify-between text-[11px] font-semibold tracking-wide uppercase"
          style={{ color: "var(--ink-muted)" }}
        >
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle weight="duotone" className="h-4 w-4" style={{ color: "var(--answered-ink)" }} />
            Review History
          </span>
          <span
            className="font-mono-meta rounded-full px-1.5 py-0.5 text-[10.5px]"
            style={{ background: "var(--bg-subtle)", color: "var(--ink-secondary)" }}
          >
            {reviewActions.length}
          </span>
        </div>
        {reviewActions.length === 0 ? (
          <p className="m-0 text-[12px]" style={{ color: "var(--ink-muted)" }}>
            No review recorded yet. Press E or flag to log a review.
          </p>
        ) : (
          <div className="apple-card divide-y divide-[var(--border-hairline)] overflow-hidden">
            {reviewActions.map((action) => (
              <div key={action.id} className="px-3 py-2">
                <div
                  className="flex items-center justify-between font-medium capitalize"
                  style={{ color: "var(--ink-primary)" }}
                >
                  <span>{action.review_status}</span>
                  {action.override_decision && (
                    <span className="font-mono-meta text-[11px]" style={{ color: "var(--ink-muted)" }}>
                      → {action.override_decision}
                    </span>
                  )}
                </div>
                {action.override_office && (
                  <div className="mt-0.5 text-[11.5px]" style={{ color: "var(--ink-muted)" }}>
                    Office: {OFFICE_LABELS[action.override_office]}
                  </div>
                )}
                {action.note && (
                  <p className="mt-0.5 mb-0 text-[12px]" style={{ color: "var(--ink-secondary)" }}>
                    {action.note}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <div
          className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold tracking-wide uppercase"
          style={{ color: "var(--ink-muted)" }}
        >
          <LockKey weight="duotone" className="h-4 w-4" />
          Hidden personal details
        </div>
        <div
          className="rounded-[9px] px-3 py-2"
          style={{
            background: "var(--bg-subtle)",
            boxShadow: "inset 0 0 0 1px var(--border-hairline)",
          }}
        >
          <p className="font-mono-meta m-0 text-[12px]" style={{ color: "var(--ink-secondary)" }}>
            {activePrivateCount === 0
              ? "None detected"
              : [
                  activeRecord.private_data.names.length > 0
                    ? `${activeRecord.private_data.names.length} name`
                    : null,
                  activeRecord.private_data.student_numbers.length > 0
                    ? `${activeRecord.private_data.student_numbers.length} student ID`
                    : null,
                  activeRecord.private_data.phones.length > 0
                    ? `${activeRecord.private_data.phones.length} phone`
                    : null,
                  activeRecord.private_data.emails.length > 0
                    ? `${activeRecord.private_data.emails.length} email`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
          </p>
        </div>
      </section>

      {activeDec === "human" && (
        <section className="border-t pt-3" style={{ borderColor: "var(--border-hairline)" }}>
          <button
            type="button"
            onClick={() =>
              matchedGap ? onOpenGapReplay(matchedGap) : onDraftPolicyForRecord(activeRecord)
            }
            className="inline-flex cursor-pointer items-center gap-1.5 text-[12.5px] font-medium hover:underline"
            style={{ color: "var(--uw-purple)" }}
          >
            <span>
              {matchedGap
                ? `Preview policy impact for “${matchedGap.topic}” (${matchedGap.count})`
                : "Draft policy in Policy Impact"}
            </span>
            <ArrowRight weight="duotone" className="h-4 w-4" />
          </button>
        </section>
      )}
    </div>
  ) : null;

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
      {/* Narrow-screen Switcher (< 1280px, keeps all mounted panels in DOM) */}
      <div
        role="group"
        aria-label="Workspace pane switcher"
        className="flex shrink-0 items-center border-b px-2.5 py-1.5 xl:hidden"
        style={{ background: "var(--pane-sidebar)", borderColor: "var(--divider)" }}
      >
        <div className="apple-recessed-well inline-flex flex-1 items-center rounded-[8px] p-[2px]">
          <button
            type="button"
            aria-pressed={narrowPane === "queue"}
            onClick={() => setNarrowPane("queue")}
            className="flex-1 cursor-pointer rounded-[6px] px-2.5 py-1 text-[12px] font-medium transition-colors md:hidden"
            style={{
              background: narrowPane === "queue" ? "var(--bg-selected)" : undefined,
              color: narrowPane === "queue" ? "var(--uw-purple)" : "var(--ink-secondary)",
              fontWeight: narrowPane === "queue" ? 600 : 500,
              boxShadow: narrowPane === "queue" ? "var(--shadow-segmented-pill)" : "none",
            }}
          >
            Queue ({visibleItems.length})
          </button>
          <button
            type="button"
            aria-pressed={narrowPane !== "assistant" && narrowPane !== "queue"}
            onClick={() => setNarrowPane("reading")}
            className="flex-1 cursor-pointer rounded-[6px] px-2.5 py-1 text-[12px] font-medium transition-colors"
            style={{
              background: narrowPane !== "assistant" && narrowPane !== "queue" ? "var(--bg-selected)" : undefined,
              color:
                narrowPane !== "assistant" && narrowPane !== "queue"
                  ? "var(--uw-purple)"
                  : "var(--ink-secondary)",
              fontWeight: narrowPane !== "assistant" && narrowPane !== "queue" ? 600 : 500,
              boxShadow:
                narrowPane !== "assistant" && narrowPane !== "queue"
                  ? "var(--shadow-segmented-pill)"
                  : "none",
            }}
          >
            Message
          </button>
          <button
            type="button"
            aria-pressed={narrowPane === "assistant"}
            onClick={() => setNarrowPane("assistant")}
            className="flex-1 cursor-pointer rounded-[6px] px-2.5 py-1 text-[12px] font-medium transition-colors"
            style={{
              background: narrowPane === "assistant" ? "var(--bg-selected)" : undefined,
              color: narrowPane === "assistant" ? "var(--uw-purple)" : "var(--ink-secondary)",
              fontWeight: narrowPane === "assistant" ? 600 : 500,
              boxShadow: narrowPane === "assistant" ? "var(--shadow-segmented-pill)" : "none",
            }}
          >
            Assistant
          </button>
        </div>
      </div>

      {/* Connected Flush 3-Column Workbench */}
      <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
        {/* Optional Collapsible Folders Sidebar (xl+ desktop) */}
        {foldersOpen && (
          <>
            <nav
              aria-label="Mail folders"
              className="hhd-scroll hidden w-[196px] shrink-0 flex-col gap-5 overflow-y-auto px-2.5 py-3.5 xl:flex"
              style={{ background: "var(--pane-sidebar)" }}
            >
              <div>
                <div
                  className="mb-1.5 px-2.5 text-[10.5px] font-semibold tracking-wider uppercase"
                  style={{ color: "var(--ink-muted)" }}
                >
                  Queues
                </div>
                <div role="tablist" aria-label="Split inbox queues" className="flex flex-col gap-0.5">
                  {folders.map((folder) => {
                    const active = queueTab === folder.id;
                    return (
                      <button
                        key={folder.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => onChangeQueueTab(folder.id)}
                        className="flex h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-[8px] px-2.5 text-left text-[12.5px] transition-colors hover:bg-[var(--bg-hover)]"
                        style={{
                          background: active ? "var(--bg-selected)" : undefined,
                          color: active ? "var(--uw-purple)" : "var(--ink-secondary)",
                          fontWeight: active ? 600 : 500,
                          boxShadow: active ? "var(--shadow-selected-row)" : "none",
                        }}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          {folder.id === "cross_office" ? (
                            <CrossOfficeHandoffGlyph className="h-4 w-4 shrink-0" />
                          ) : folder.dot ? (
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ background: folder.dot }}
                            />
                          ) : (
                            <Tray weight="duotone" className="h-4 w-4 shrink-0 opacity-80" />
                          )}
                          <span className="truncate">{folder.label}</span>
                        </span>
                        <span
                          className="font-mono-meta shrink-0 text-[11px]"
                          style={{ color: active ? "var(--uw-purple)" : "var(--ink-muted)" }}
                        >
                          {folder.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => setOfficesExpanded((v) => !v)}
                  className="mb-1.5 flex w-full cursor-pointer items-center gap-1 px-2 text-left text-[10.5px] font-semibold tracking-wider uppercase"
                  style={{ color: "var(--ink-muted)" }}
                >
                  {officesExpanded ? (
                    <CaretDown weight="bold" className="h-3 w-3" />
                  ) : (
                    <CaretRight weight="bold" className="h-3 w-3" />
                  )}
                  UW Offices
                </button>
                {officesExpanded && (
                  <div className="flex flex-col gap-0.5">
                    <button
                      type="button"
                      onClick={() => setOfficeFilter("all")}
                      className="flex h-7.5 w-full cursor-pointer items-center gap-2 rounded-[8px] px-2.5 text-left text-[12.5px] transition-colors hover:bg-[var(--bg-hover)]"
                      style={{
                        background: officeFilter === "all" ? "var(--bg-selected)" : undefined,
                        color: officeFilter === "all" ? "var(--uw-purple)" : "var(--ink-secondary)",
                        fontWeight: officeFilter === "all" ? 600 : 400,
                        boxShadow: officeFilter === "all" ? "var(--shadow-control)" : "none",
                      }}
                    >
                      <Folder weight="duotone" className="h-4 w-4 shrink-0 opacity-75" />
                      All offices
                    </button>
                    {OFFICES.map((office) => {
                      const active = officeFilter === office;
                      return (
                        <button
                          key={office}
                          type="button"
                          onClick={() => setOfficeFilter(office)}
                          className="flex h-7.5 w-full cursor-pointer items-center gap-2 rounded-[8px] px-2.5 text-left text-[12.5px] transition-colors hover:bg-[var(--bg-hover)]"
                          style={{
                            background: active ? "var(--bg-selected)" : undefined,
                            color: active ? "var(--uw-purple)" : "var(--ink-secondary)",
                            fontWeight: active ? 600 : 400,
                            boxShadow: active ? "var(--shadow-control)" : "none",
                          }}
                        >
                          <OfficeGlyph office={office} className="h-4 w-4" />
                          <span className="truncate">{OFFICE_LABELS[office]}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </nav>
            <div className="hidden w-[1px] shrink-0 xl:block" style={{ background: "var(--divider)" }} />
          </>
        )}

        {/* Column 1: Missive + shadcn Mail Queue List */}
        <section
          aria-label="Email queue"
          className={`${
            narrowPane === "queue" ? "flex w-full" : "hidden"
          } md:flex md:w-[262px] xl:w-[var(--q-width)] shrink-0 flex-col overflow-hidden`}
          style={{
            background: "var(--pane-sidebar)",
            ["--q-width" as string]: `${queueWidth}px`,
          }}
        >
          {/* Aligned 52px Queue Header */}
          <div
            className="flex h-[52px] shrink-0 items-center justify-between gap-2 border-b px-3"
            style={{ borderColor: "var(--divider)" }}
          >
            <div className="flex min-w-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => setFoldersOpen((v) => !v)}
                aria-label="Toggle folders pane"
                aria-pressed={foldersOpen}
                className="hidden h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] transition-colors hover:bg-[var(--bg-hover)] xl:inline-flex"
                style={{
                  background: foldersOpen ? "var(--bg-selected)" : undefined,
                  color: foldersOpen ? "var(--uw-purple)" : "var(--ink-secondary)",
                  boxShadow: foldersOpen ? "var(--shadow-control)" : "none",
                }}
                title="Show or hide folders"
              >
                <SidebarSimple weight="duotone" className="h-[18px] w-[18px]" />
              </button>

              <select
                aria-label="Filter by office"
                value={officeFilter}
                onChange={(e) => setOfficeFilter(e.target.value as Office | "all")}
                className="min-w-0 cursor-pointer rounded-md border-0 bg-transparent py-1 text-[13px] font-semibold outline-none"
                style={{ color: "var(--ink-primary)" }}
              >
                <option value="all">All UW offices</option>
                {OFFICES.map((office) => (
                  <option key={office} value={office}>
                    {OFFICE_LABELS[office]}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {hasFiltersActive && (
                <span className="font-mono-meta text-[11px]" style={{ color: "var(--ink-muted)" }}>
                  {visibleItems.length}
                </span>
              )}
              <div ref={moreMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setMoreMenuOpen((v) => !v)}
                  aria-label="More mail actions"
                  aria-expanded={moreMenuOpen}
                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] transition-colors hover:bg-[var(--bg-hover)]"
                  style={{ color: "var(--ink-secondary)" }}
                  title="More actions (Simulate incoming email, Import JSON, Export history)"
                >
                  <DotsThree weight="bold" className="h-5 w-5" />
                </button>

                {moreMenuOpen && (
                  <div
                    role="menu"
                    className="apple-glass-popover absolute top-9 right-0 z-40 w-56 rounded-[12px] p-1.5"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setNewMailOpen(true);
                      }}
                      className="flex w-full cursor-pointer items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-[12.5px] transition-colors hover:bg-[var(--bg-hover)]"
                      style={{ color: "var(--ink-primary)" }}
                    >
                      <EnvelopeSimple weight="duotone" className="h-4 w-4" style={{ color: "var(--ink-muted)" }} />
                      Simulate incoming email
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setImportOpen(true);
                      }}
                      className="flex w-full cursor-pointer items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-[12.5px] transition-colors hover:bg-[var(--bg-hover)]"
                      style={{ color: "var(--ink-primary)" }}
                    >
                      <UploadSimple weight="duotone" className="h-4 w-4" style={{ color: "var(--ink-muted)" }} />
                      Import JSON batch
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => void handleExportHistory()}
                      className="flex w-full cursor-pointer items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-[12.5px] transition-colors hover:bg-[var(--bg-hover)]"
                      style={{ color: "var(--ink-primary)" }}
                    >
                      <DownloadSimple weight="duotone" className="h-4 w-4" style={{ color: "var(--ink-muted)" }} />
                      Export history.json
                    </button>
                    <div
                      className="my-1 border-t"
                      style={{ borderColor: "var(--border-hairline)" }}
                    />
                    <div
                      className="font-mono-meta px-2.5 py-1 text-[10.5px]"
                      style={{ color: "var(--ink-muted)" }}
                    >
                      J / K move · E approve · ⌘K
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Compact Split Queue Filter Strip */}
          {!foldersOpen && (
            <div
              role="tablist"
              aria-label="Split inbox queues"
              className="flex shrink-0 flex-wrap gap-1 border-b px-2.5 py-2"
              style={{ borderColor: "var(--divider)" }}
            >
              {folders.map((folder) => {
                const active = queueTab === folder.id;
                return (
                  <button
                    key={`c-${folder.id}`}
                    type="button"
                    role="tab"
                    aria-label={`${folder.label} ${folder.count}`}
                    aria-selected={active}
                    onClick={() => onChangeQueueTab(folder.id)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-[7px] px-2 py-1 text-[11px] transition-colors hover:bg-[var(--bg-hover)]"
                    style={{
                      background: active ? "var(--bg-selected)" : undefined,
                      color: active ? "var(--uw-purple)" : "var(--ink-secondary)",
                      fontWeight: active ? 600 : 500,
                      boxShadow: active ? "var(--shadow-segmented-pill)" : "none",
                    }}
                  >
                    {folder.id === "cross_office" ? (
                      <ArrowsLeftRight weight="duotone" className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      folder.dot && (
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ background: folder.dot }}
                        />
                      )
                    )}
                    <span>{folder.shortLabel}</span>
                    <span
                      className="font-mono-meta text-[10.5px]"
                      style={{ color: active ? "var(--uw-purple)" : "var(--ink-muted)" }}
                    >
                      {folder.count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Dense Structured Mail List (Missive + shadcn MailList hierarchy) */}
          <div
            role="listbox"
            aria-label="Inbox messages"
            className="hhd-scroll flex flex-1 flex-col gap-1.5 overflow-y-auto p-2.5"
          >
            {listError ? (
              <div
                role="alert"
                className="apple-card flex flex-col gap-2.5 border-l-[3px] p-3.5 text-[12px]"
                style={{ borderLeftColor: "var(--refused-ink)" }}
              >
                <div className="flex items-center gap-2 font-semibold" style={{ color: "var(--refused-ink)" }}>
                  <WarningOctagon weight="duotone" className="h-5 w-5 shrink-0" />
                  <span>Unable to load queue</span>
                </div>
                <p className="m-0 leading-relaxed" style={{ color: "var(--ink-secondary)" }}>
                  {listError}
                </p>
                <button
                  type="button"
                  onClick={() => void loadList()}
                  className="apple-btn-secondary inline-flex h-8 w-fit cursor-pointer items-center gap-1.5 rounded-[8px] px-3 text-[12px] font-medium"
                >
                  <ArrowsClockwise weight="duotone" className="h-4 w-4" />
                  Retry
                </button>
              </div>
            ) : loadingList ? (
              <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading queue">
                {[1, 2, 3, 4, 5].map((n) => (
                  <div key={n} className="hhd-skeleton h-[96px] rounded-[10px]" />
                ))}
              </div>
            ) : visibleItems.length === 0 ? (
              hasFiltersActive ? (
                <div className="p-6 text-center text-[12.5px]">
                  <p className="m-0 font-medium" style={{ color: "var(--ink-primary)" }}>
                    No matching emails
                  </p>
                  <p className="mt-1 mb-3 text-[12px]" style={{ color: "var(--ink-muted)" }}>
                    Try adjusting the search term or UW office filter.
                  </p>
                  {officeFilter !== "all" && (
                    <button
                      type="button"
                      onClick={() => setOfficeFilter("all")}
                      className="apple-btn-secondary inline-flex h-7.5 cursor-pointer items-center rounded-[8px] px-3 text-[11.5px] font-medium"
                    >
                      Show all offices
                    </button>
                  )}
                </div>
              ) : counts.all === 0 ? (
                <div className="p-6 text-center text-[12.5px]">
                  <p className="m-0 font-medium" style={{ color: "var(--ink-primary)" }}>
                    No student emails loaded
                  </p>
                  <p className="mt-1 mb-3 text-[12px]" style={{ color: "var(--ink-muted)" }}>
                    Simulate an incoming email or import JSON to begin triage.
                  </p>
                  <button
                    type="button"
                    onClick={() => setNewMailOpen(true)}
                    className="apple-btn-secondary inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] px-3 text-[11.5px] font-medium"
                  >
                    <EnvelopeSimple weight="duotone" className="h-4 w-4" />
                    Simulate email
                  </button>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center px-4 py-8 text-center">
                  <HuskySceneAllCaughtUp className="mb-3 h-40 w-auto" />
                  <p className="font-display m-0 text-[14px] font-semibold" style={{ color: "var(--ink-primary)" }}>
                    All caught up
                  </p>
                  <p className="mt-1 mb-0 text-[12px]" style={{ color: "var(--ink-muted)" }}>
                    No emails remaining in this queue.
                  </p>
                </div>
              )
            ) : (
              visibleItems.map((rec, idx) => {
                const selected = rec.id === selectedId;
                const unread = idx < 3 && !readIds[rec.id] && rec.review_status === "pending";
                const dec = effectiveDecision(rec);
                const off = effectiveOffice(rec);
                const dot = decisionDot(dec);
                const sender = displayName(rec.email_id);
                const hasCross = (rec.escalation_brief?.secondary_offices?.length ?? 0) > 0;

                return (
                  <button
                    key={rec.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => {
                      setSelectedId(rec.id);
                      setNarrowPane("reading");
                    }}
                    className="relative flex w-full cursor-pointer flex-col gap-1 rounded-[10px] border p-2.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
                    style={{
                      background: selected ? "var(--row-selected-bg)" : "var(--bg-control)",
                      borderColor: selected ? "var(--accent-border)" : "var(--border-hairline)",
                    }}
                  >
                    {selected && (
                      <span
                        aria-hidden="true"
                        className="absolute top-2 bottom-2 left-0 w-[3px] rounded-r-full"
                        style={{ background: "var(--uw-purple)" }}
                      />
                    )}

                    {/* Row 1: Sender + Unread + Time */}
                    <div className="flex w-full items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        {unread && (
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ background: "var(--uw-purple)" }}
                            aria-label="Unread"
                          />
                        )}
                        <span
                          className="truncate text-[13px] leading-tight"
                          style={{
                            color: "var(--ink-primary)",
                            fontWeight: unread || selected ? 600 : 500,
                          }}
                        >
                          {sender}
                        </span>
                      </div>
                      <span
                        className="font-mono-meta shrink-0 text-[10.5px]"
                        style={{ color: selected ? "var(--ink-secondary)" : "var(--ink-muted)" }}
                      >
                        {shortTime(rec.time)}
                      </span>
                    </div>

                    {/* Row 2: Subject */}
                    <div className="flex items-center gap-1.5">
                      {!hideRowDecisionDot && (
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ background: dot.color }}
                          title={dot.label}
                        />
                      )}
                      <span
                        className="truncate text-[12px] leading-snug font-medium"
                        style={{ color: "var(--ink-primary)" }}
                      >
                        {rec.subject}
                      </span>
                    </div>

                    {/* Row 3: 2-line Snippet */}
                    <div
                      className="line-clamp-2 text-[11.5px] leading-[1.4]"
                      style={{ color: "var(--ink-muted)" }}
                    >
                      {rec.body}
                    </div>

                    {/* Row 4: Office badge + Handoff + Review Status */}
                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          className="inline-flex min-w-0 items-center gap-1 rounded-[5px] px-1.5 py-[1px] text-[10.5px] font-medium"
                          style={{
                            background: selected ? "var(--bg-control)" : "var(--bg-subtle)",
                            color: "var(--ink-secondary)",
                          }}
                        >
                          <OfficeGlyph office={off} className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{OFFICE_LABELS[off]}</span>
                        </span>
                        {hasCross && (
                          <span
                            className="inline-flex items-center rounded-[5px] px-1 py-[1px] text-[10px] font-medium"
                            style={{
                              background: "var(--uw-gold-soft)",
                              color: "var(--uw-gold)",
                            }}
                            title="Cross-office request"
                          >
                            <ArrowsLeftRight weight="duotone" className="h-3 w-3" />
                          </span>
                        )}
                      </div>

                      {rec.review_status === "flagged" ? (
                        <Flag
                          weight="duotone"
                          className="h-3.5 w-3.5 shrink-0"
                          style={{ color: "var(--human-ink)" }}
                          aria-label="Flagged"
                        />
                      ) : rec.review_status !== "pending" ? (
                        <CheckCircle
                          weight="duotone"
                          className="h-3.5 w-3.5 shrink-0"
                          style={{ color: "var(--answered-ink)" }}
                          aria-label={rec.review_status}
                        />
                      ) : null}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Responsive Divider between Queue and Reading */}
        <SplitHandle
          label="Resize inbox list"
          onDelta={(dx) => setQueueWidth((w) => clampWidth(w + dx, 240, 360))}
        />
        <div
          className="hidden w-[1px] shrink-0 md:block xl:hidden"
          style={{ background: "var(--divider)" }}
        />

        {/* Column 2: Reading Display + Continuous Docked Reply Workspace */}
        <section
          aria-label="Reading pane"
          className={`${
            narrowPane === "reading"
              ? "flex"
              : narrowPane === "queue"
                ? "hidden md:flex"
                : "hidden xl:flex"
          } min-w-0 flex-1 flex-col overflow-hidden`}
          style={{ background: "var(--pane-paper)" }}
        >
          {/* Aligned 52px Reading Toolbar */}
          <div
            role="toolbar"
            aria-label="Mail actions"
            className="flex h-[52px] shrink-0 items-center justify-between gap-2 border-b px-4 sm:px-5"
            style={{ borderColor: "var(--divider)" }}
          >
            <div className="flex min-w-0 items-center gap-1.5">
              <button
                type="button"
                disabled={selectedId === null || savingApprove}
                onClick={() => void handleQuickApprove()}
                className="apple-btn-secondary inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] px-2.5 text-[12px] font-medium disabled:opacity-40"
                title="Mark triage review approved (E) — records staff review only; does not send or approve exceptions"
              >
                <CheckCircle weight="duotone" className="h-[18px] w-[18px]" style={{ color: "var(--answered-ink)" }} />
                <span>Approve</span>
              </button>

              <button
                type="button"
                disabled={!activeRecord}
                onClick={focusReplyComposer}
                className="apple-btn-secondary inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] px-2.5 text-[12px] font-medium disabled:opacity-40"
                title="Focus Outlook reply composer"
              >
                <ArrowBendUpLeft weight="duotone" className="h-[18px] w-[18px]" style={{ color: "var(--uw-purple)" }} />
                <span>Reply</span>
              </button>

              {toast && (
                <span
                  role="status"
                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11.5px] font-medium"
                  style={{
                    background: "var(--bg-subtle)",
                    color: "var(--ink-secondary)",
                  }}
                >
                  <span className="max-w-[180px] truncate">{toast}</span>
                  <button
                    type="button"
                    onClick={() => setToast(null)}
                    aria-label="Dismiss status notice"
                    className="cursor-pointer opacity-60 hover:opacity-100"
                  >
                    <X weight="duotone" className="h-3.5 w-3.5" />
                  </button>
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {activeRecord && (
                <button
                  type="button"
                  onClick={() => setRedactedView((v) => !v)}
                  aria-pressed={redactedView}
                  className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] px-2.5 text-[12px] font-medium transition-colors ${
                    redactedView ? "" : "apple-btn-secondary"
                  }`}
                  style={
                    redactedView
                      ? {
                          background: "var(--redact-bg)",
                          color: "var(--redact-ink)",
                        }
                      : { color: "var(--ink-secondary)" }
                  }
                  title="Preview redacted text used for policy lookup"
                >
                  <LockKey weight="duotone" className="h-[18px] w-[18px] shrink-0" />
                  <span className="hidden sm:inline">
                    {redactedView
                      ? "Original view"
                      : activePrivateCount > 0
                        ? `Redacted view · ${activePrivateCount}`
                        : "Redacted view"}
                  </span>
                </button>
              )}

              <div className="h-5 w-[1px]" style={{ background: "var(--divider)" }} />

              <button
                type="button"
                onClick={handleAssistantToolbarClick}
                aria-label={copilotOpen ? "Hide Assistant" : "Show Assistant"}
                aria-pressed={copilotOpen}
                className="apple-btn-secondary inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] px-2.5 text-[12px] font-medium"
                style={{
                  color: copilotOpen ? "var(--uw-purple)" : "var(--ink-secondary)",
                }}
              >
                <SidebarSimple weight="duotone" className="h-[18px] w-[18px]" />
                <span>Assistant</span>
              </button>
            </div>
          </div>

          {/* Body + Continuous Docked Reply */}
          {listError ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <WarningOctagon weight="duotone" className="mb-3 h-10 w-10" style={{ color: "var(--refused-ink)" }} />
              <p className="font-display m-0 text-[15px] font-semibold" style={{ color: "var(--ink-primary)" }}>
                Could not connect to mailbox
              </p>
              <p className="mt-1 mb-4 max-w-sm text-[12.5px]" style={{ color: "var(--ink-muted)" }}>
                {listError}
              </p>
              <button
                type="button"
                onClick={() => void loadList()}
                className="apple-btn-secondary inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-[8px] px-4 text-[12.5px] font-medium"
              >
                <ArrowsClockwise weight="duotone" className="h-4 w-4" />
                Retry
              </button>
            </div>
          ) : loadingList && !activeRecord ? (
            <div className="mx-auto flex w-full max-w-[68ch] flex-1 flex-col gap-4 px-6 py-7">
              <div className="hhd-skeleton h-7 w-2/3 rounded-[8px]" />
              <div className="hhd-skeleton h-10 w-1/2 rounded-[8px]" />
              <div className="hhd-skeleton mt-3 h-36 w-full rounded-[12px]" />
            </div>
          ) : !activeRecord ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <HuskySceneSelectEmail className="mb-4 h-48 w-auto" />
              <p
                className="font-display m-0 text-[15.5px] font-semibold"
                style={{ color: "var(--ink-primary)" }}
              >
                Select an email to read
              </p>
              <p className="mt-1 mb-0 max-w-xs text-[12.5px]" style={{ color: "var(--ink-muted)" }}>
                Husky Assistant drafts policy-grounded replies while personal details stay local.
              </p>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {/* Message Metadata Header (shadcn MailDisplay pattern) */}
              <header
                className="shrink-0 border-b px-5 py-4 sm:px-6"
                style={{ borderColor: "var(--divider)" }}
              >
                <div className="flex items-start gap-3">
                  <span
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold text-white"
                    style={{ background: avatarTone(activeRecord.email_id) }}
                  >
                    {initials(displayName(activeRecord.email_id))}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span
                          className="text-[14px] font-semibold"
                          style={{ color: "var(--ink-primary)" }}
                        >
                          {displayName(activeRecord.email_id)}
                        </span>
                        <span
                          className="truncate text-[12px] select-text"
                          style={{ color: "var(--ink-muted)" }}
                        >
                          &lt;{activeRecord.email_id}&gt;
                        </span>
                      </div>
                      <span
                        className="font-mono-meta shrink-0 text-[11px]"
                        style={{ color: "var(--ink-muted)" }}
                      >
                        {activeRecord.time}
                      </span>
                    </div>
                    <h2
                      className="font-display mt-0.5 mb-0 break-words text-[18px] leading-[25px] font-semibold select-text sm:text-[19px]"
                      style={{ color: "var(--ink-primary)" }}
                    >
                      {activeRecord.subject}
                    </h2>
                    {activeOff && (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <span
                          className="inline-flex items-center gap-1 rounded-[6px] px-2 py-0.5 text-[11px] font-semibold"
                          style={{
                            background: "var(--accent-soft)",
                            color: "var(--uw-purple)",
                          }}
                        >
                          <OfficeGlyph office={activeOff} className="h-4 w-4" />
                          {OFFICE_LABELS[activeOff]}
                        </span>
                        {activeSecondaryOffices.length > 0 && (
                          <span
                            className="inline-flex items-center gap-1 rounded-[6px] px-2 py-0.5 text-[11px] font-medium"
                            style={{
                              background: "var(--uw-gold-soft)",
                              color: "var(--uw-gold)",
                              boxShadow: "inset 0 0 0 1px var(--uw-gold-border)",
                            }}
                          >
                            <CrossOfficeHandoffGlyph className="h-3.5 w-3.5" />
                            + {activeSecondaryOffices.map((o) => OFFICE_LABELS[o]).join(", ")}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {!copilotOpen && activeDec && (
                  <div
                    className="mt-3 flex items-center justify-between gap-2 border-t pt-2.5 text-[12px]"
                    style={{ borderColor: "var(--border-hairline)" }}
                  >
                    <span className="inline-flex items-center gap-2 truncate" style={{ color: "var(--ink-secondary)" }}>
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ background: decisionDot(activeDec).color }}
                      />
                      <span className="truncate">{activeRecord.staff_note}</span>
                    </span>
                    <button
                      type="button"
                      onClick={handleAssistantToolbarClick}
                      className="shrink-0 cursor-pointer font-medium hover:underline"
                      style={{ color: "var(--uw-purple)" }}
                    >
                      Open Assistant →
                    </button>
                  </div>
                )}
              </header>

              {/* Clean Scrollable Student Email Body */}
              <div className="hhd-scroll min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
                <div className="max-w-[68ch]">
                  {(!loadingDetail || activeRecord.intake) && (
                    <div className="mb-4">
                      <EmailSummary intake={activeRecord.intake} />
                    </div>
                  )}
                  <PrivacyXrayBody
                    body={activeRecord.body}
                    redactedText={activeRecord.redacted_text}
                    privateData={activeRecord.private_data}
                    redacted={redactedView}
                    requestHighlights={activeRecord.intake?.request_highlights}
                    loading={loadingDetail && detail?.id !== activeRecord.id}
                  />
                </div>
              </div>

              {/* Continuous Docked Reply Workspace (eliminates empty middle void) */}
              <div
                className="mt-auto shrink-0 border-t px-5 py-3 sm:px-6"
                style={{
                  borderColor: "var(--divider)",
                  background: "var(--bg-subtle)",
                }}
              >
                <div
                  className="apple-card overflow-hidden"
                  style={{
                    boxShadow: justInserted
                      ? "0 0 0 1.5px var(--uw-purple), var(--shadow-card)"
                      : "var(--shadow-card)",
                  }}
                >
                  <div
                    className="flex items-center justify-between border-b px-3.5 py-1.5 text-[11.5px]"
                    style={{
                      background: "var(--bg-subtle-solid)",
                      borderColor: "var(--border-hairline)",
                      color: "var(--ink-secondary)",
                    }}
                  >
                    <span className="truncate">
                      Reply to <strong style={{ color: "var(--ink-primary)" }}>{activeRecord.email_id}</strong>
                    </span>
                    {justInserted && (
                      <span
                        className="inline-flex shrink-0 items-center gap-1 font-medium"
                        style={{ color: "var(--answered-ink)" }}
                      >
                        <Check weight="bold" className="h-3.5 w-3.5" />
                        Inserted
                      </span>
                    )}
                  </div>

                  <textarea
                    ref={composerRef}
                    aria-label="Outlook reply composer"
                    rows={4}
                    value={composerText}
                    onChange={(e) => {
                      setComposerText(e.target.value);
                      setSentNotice(false);
                    }}
                    placeholder={`Reply to ${displayName(activeRecord.email_id)}, or click Insert into Outlook from Husky Assistant…`}
                    className="hhd-scroll block w-full resize-y border-0 bg-transparent px-3.5 py-2.5 text-[13px] leading-[1.6] outline-none"
                    style={{ color: "var(--ink-primary)" }}
                  />

                  <div
                    className="flex flex-wrap items-center justify-between gap-2 border-t px-3.5 py-2"
                    style={{ borderColor: "var(--border-hairline)" }}
                  >
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!composerText.trim()}
                        onClick={() => {
                          setSentNotice(true);
                          void handleQuickApprove("Sent reply from Outlook.");
                        }}
                        className="apple-btn-primary inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] px-3 text-[12px] font-semibold disabled:opacity-45"
                      >
                        <PaperPlaneTilt weight="duotone" className="h-4 w-4" />
                        Send
                      </button>
                      {composerText && (
                        <button
                          type="button"
                          onClick={() => {
                            setComposerText("");
                            setSentNotice(false);
                          }}
                          className="h-8 cursor-pointer rounded-[8px] px-2.5 text-[12px] transition-colors hover:bg-[var(--bg-hover)]"
                          style={{ color: "var(--ink-muted)" }}
                        >
                          Discard
                        </button>
                      )}
                    </div>
                    <span className="text-[11px]" style={{ color: "var(--ink-muted)" }}>
                      {sentNotice ? (
                        <span className="inline-flex items-center gap-2">
                          <span style={{ color: "var(--answered-ink)" }}>
                            Reply recorded (sandbox)
                          </span>
                          {visibleItems.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                const idx = visibleItems.findIndex((r) => r.id === selectedId);
                                const next = visibleItems[(idx + 1) % visibleItems.length];
                                if (next) setSelectedId(next.id);
                              }}
                              className="cursor-pointer font-medium hover:underline"
                              style={{ color: "var(--uw-purple)" }}
                            >
                              Next email →
                            </button>
                          )}
                        </span>
                      ) : (
                        "Replies are never sent automatically"
                      )}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Responsive Divider between Reading and Assistant */}
        {(copilotOpen || narrowPane === "assistant") && (
          <SplitHandle
            label="Resize assistant panel"
            onDelta={(dx) => setAssistantWidth((w) => clampWidth(w - dx, 340, 460))}
          />
        )}

        {/* Column 3: Docked Husky Assistant */}
        <div
          className={`h-full min-w-0 shrink-0 overflow-hidden ${
            narrowPane === "assistant"
              ? "flex flex-1 xl:flex-none xl:w-[var(--a-width)]"
              : copilotOpen
                ? "hidden xl:flex xl:w-[var(--a-width)]"
                : "hidden"
          }`}
          style={{ ["--a-width" as string]: `${assistantWidth}px` }}
        >
          <div className="h-full w-full">
            <CopilotPanel
              mailAdapter={mailAdapter}
              apiClient={apiClient}
              theme={theme}
              onToggleTheme={onToggleTheme}
              hydratedRecord={hydratedRecord}
              onRecordMutated={handleRecordMutated}
              liveComposerText={composerOpen ? composerText : null}
              compactHeader
              hasReadingPane
              contextPanel={copilotContextSlot}
              contextCount={senderTimeline.length + reviewActions.length}
              requestedTab={requestedCopilotTab}
            />
          </div>
        </div>
      </div>

      <BatchImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImport={handleImportBatch}
      />
      <SimulateEmailModal
        open={newMailOpen}
        onClose={() => setNewMailOpen(false)}
        onCreate={handleSimulateEmail}
      />
    </div>
  );
}
