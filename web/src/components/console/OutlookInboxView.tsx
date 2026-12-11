import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowBendUpLeft,
  ArrowLeft,
  ChartBar,
  Check,
  CheckCircle,
  ClockCounterClockwise,
  DotsThree,
  DownloadSimple,
  EnvelopeSimple,
  LockKey,
  PaperPlaneTilt,
  Sparkle,
  UploadSimple,
  WarningOctagon,
  X,
} from "@phosphor-icons/react";
import type { CopilotApiClient } from "../../adapters/api/types";
import { MockInboxAdapter } from "../../adapters/mail/mock";
import { receivedTimeMs, newestReceivedFirst } from "../../lib/receivedTime";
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
} from "../../types/domain";
import { HuskySceneSelectEmail } from "../brand/HuskyIllustrations";
import { CopilotPanel } from "../copilot/CopilotPanel";
import { BatchImportModal, SimulateEmailModal } from "./OutlookModals";
import { MailboxFilters } from "./MailboxFilters";
import { HistorySummaryDialog } from "./HistorySummaryDialog";
import { PrivacyXrayBody } from "./PrivacyXrayBody";
import { TriageLine } from "../copilot/TriageHeader";
import { EmailSummary } from "../copilot/EmailIntake";
import { SplitHandle } from "./SplitHandle";
import { MessageActionsMenu, type MessageMenuTarget } from "./MessageActionsMenu";
import "./mail-editorial.css";
import "./message-actions.css";

export type QueueTab = "all" | "needs_action" | "refused" | "answered" | "cross_office";
type NarrowPane = "queue" | "reading" | "assistant";

interface OutlookInboxViewProps {
  drafts: { manual: Map<string, string>; assistant: Map<string, string> };
  apiClient: CopilotApiClient;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  searchQuery: string;
  onResetSearch?: () => void;
  queueTab: QueueTab;
  onChangeQueueTab: (tab: QueueTab) => void;
  copilotOpen: boolean;
  onToggleCopilot: () => void;
  importTrigger: number;
  newEmailTrigger: number;
  shortcutsDisabled: boolean;
  workspaceSearch?: React.ReactNode;
  overviewRequest?: number;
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
  const match = /^(\d{4}-\d{2}-\d{2})(?: |T)/.exec(raw);
  if (!match) return raw;
  const date = new Date(match[1] + "T00:00:00Z");
  return Number.isNaN(date.getTime()) ? raw : date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function decisionDot(decision: Decision): { color: string; label: string } {
  if (decision === "answered") return { color: "var(--answered-ink)", label: "Draft ready" };
  if (decision === "refused") return { color: "var(--refused-ink)", label: "Blocked" };
  return { color: "var(--human-ink)", label: "Needs Staff" };
}

function clampWidth(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function OutlookInboxView({
  drafts,
  apiClient,
  theme,
  onToggleTheme,
  searchQuery,
  onResetSearch,
  queueTab,
  onChangeQueueTab,
  copilotOpen,
  onToggleCopilot,
  importTrigger,
  newEmailTrigger,
  shortcutsDisabled,
  workspaceSearch,
  overviewRequest,
}: OutlookInboxViewProps) {
  const [officeFilter, setOfficeFilter] = useState<Office | "all">("all");
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [messageMenu, setMessageMenu] = useState<MessageMenuTarget | null>(null);
  const [narrowPane, setNarrowPane] = useState<NarrowPane>("queue");
  const [wideLayout, setWideLayout] = useState(() =>
    window.matchMedia?.("(min-width: 1100px)").matches ?? true,
  );
  const [draftRequest, setDraftRequest] = useState<{ tab: "draft"; seq: number } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [focusedRowId, setFocusedRowId] = useState<number | null>(null);
  const [mailFilter, setMailFilter] = useState<"all" | "unread" | "unreplied">("all");
  const [inboxRevision, setInboxRevision] = useState(0);
  const listGeneration = useRef(0);

  useEffect(() => {
    const media = window.matchMedia?.("(min-width: 1100px)");
    if (!media) return;
    const updateLayout = () => setWideLayout(media.matches);
    updateLayout();
    media.addEventListener("change", updateLayout);
    return () => media.removeEventListener("change", updateLayout);
  }, []);

  useEffect(() => {
    setNarrowPane("queue");
    setMessageMenu(null);
  }, [searchQuery, queueTab, officeFilter, overviewRequest]);

  const [assistantWidth, setAssistantWidth] = useState<number>(() => {
    const saved = Number(readLocalStorage("hhd_assistant_width", "396"));
    return Number.isFinite(saved) && saved >= 340 ? clampWidth(saved, 340, 460) : 396;
  });

  useEffect(() => {
    writeLocalStorage("hhd_assistant_width", String(assistantWidth));
  }, [assistantWidth]);

  const [counts, setCounts] = useState<EmailListCounts>(EMPTY_COUNTS);
  const [items, setItems] = useState<EmailRecord[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<EmailDetailResponse | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [redactedView, setRedactedView] = useState(false);
  const [composerExpanded, setComposerExpanded] = useState(false);
  const [composerText, setComposerTextState] = useState("");
  const composerFingerprint = useRef<string | undefined>(undefined);
  const pendingReply = useRef<number | null>(null);
  const setComposerText = useCallback((text: string) => {
    const key = composerFingerprint.current;
    if (key) {
      if (text.length) drafts.manual.set(key, text);
      else drafts.manual.delete(key);
    }
    setComposerTextState(text);
  }, [drafts]);
  const [justInserted, setJustInserted] = useState(false);
  const [sentNotice, setSentNotice] = useState(false);


  const [savingApprove, setSavingApprove] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    if (!toast) return;
    const timeout = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timeout);
  }, [toast]);

  const [importOpen, setImportOpen] = useState(false);
  const [newMailOpen, setNewMailOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const moreButtonRef = useRef<HTMLButtonElement | null>(null);
  const messageContentRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const replyButtonRef = useRef<HTMLButtonElement | null>(null);
  const aiDraftButtonRef = useRef<HTMLButtonElement | null>(null);
  const selectedIdRef = useRef<number | null>(selectedId);
  selectedIdRef.current = selectedId;
  const insertTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastImportTrigger = useRef(importTrigger);
  const lastNewEmailTrigger = useRef(newEmailTrigger);

  const showMessageBody = (redacted: boolean) => {
    setRedactedView(redacted);
    setNarrowPane("reading");
    requestAnimationFrame(() => {
      const content = messageContentRef.current;
      if (content) {
        content.scrollTop = 0;
        content.focus();
      }
    });
  };

  const focusReplyComposer = useCallback(() => {
    setComposerExpanded(true);
    setNarrowPane("reading");
    requestAnimationFrame(() => composerRef.current?.focus());
  }, []);

  const mailAdapter = useMemo(
    () =>
      new MockInboxAdapter(null, (text) => {
        focusReplyComposer();
        setComposerText(text);
        setSentNotice(false);
        setJustInserted(true);
        if (insertTimerRef.current) clearTimeout(insertTimerRef.current);
        insertTimerRef.current = setTimeout(() => setJustInserted(false), 1200);
      }),
    [focusReplyComposer, setComposerText],
  );

  useEffect(() => {
    mailAdapter.setComposerState({ open: selectedId !== null, text: composerText });
  }, [selectedId, composerText, mailAdapter]);

  useEffect(() => {
    return () => {
      if (insertTimerRef.current) clearTimeout(insertTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!moreMenuOpen) return;
    moreMenuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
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
    async (signal?: AbortSignal) => {
      const generation = ++listGeneration.current;
      setLoadingList(true);
      setListError(null);
      try {
        const res = await apiClient.listEmails(queryParams, signal);
        if (signal?.aborted || generation !== listGeneration.current) return;
        setCounts(res.counts);
        setItems([...res.items].sort(newestReceivedFirst));
        setSelectedId((current) => res.items.some((row) => row.id === current) ? current : null);
      } catch (err) {
        if (isAbortError(err) || generation !== listGeneration.current) return;
        setListError(err instanceof Error ? err.message : "Failed to load mailbox.");
      } finally {
        if (!signal?.aborted && generation === listGeneration.current) setLoadingList(false);
      }
    },
    [apiClient, queryParams],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadList(controller.signal);
    return () => controller.abort();
  }, [loadList, inboxRevision]);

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
      setNarrowPane("queue");
      setDetail(null);
      mailAdapter.setActiveEmail(null);
      return;
    }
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

  useLayoutEffect(() => {
    const key = activeRecord?.fingerprint;
    composerFingerprint.current = key;
    const saved = key ? drafts.manual.get(key) : undefined;
    setComposerTextState(saved ?? "");
    setComposerExpanded(saved !== undefined);
    if (activeRecord && pendingReply.current === activeRecord.id) {
      pendingReply.current = null;
      focusReplyComposer();
    }
    setJustInserted(false);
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
  }, [activeKey, activeRecord?.fingerprint, mailAdapter, focusReplyComposer, drafts]);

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

  const matchingItems = useMemo(() => {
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
  const unreadItems = useMemo(() => matchingItems.filter((row) => row.unread === true), [matchingItems]);
  const unrepliedItems = useMemo(() => matchingItems.filter((row) => row.reply_recorded_at === null), [matchingItems]);
  const visibleItems = mailFilter === "unread" ? unreadItems : mailFilter === "unreplied" ? unrepliedItems : matchingItems;

  const menuRecord = messageMenu ? items.find((row) => row.id === messageMenu.id) : undefined;
  const closeMessageMenu = useCallback((restoreFocus: boolean) => {
    setMessageMenu(null);
    if (!restoreFocus || !messageMenu) return;
    const { trigger, id } = messageMenu;
    const index = visibleItems.findIndex((item) => item.id === id);
    requestAnimationFrame(() => {
      if (trigger.isConnected && !trigger.closest("[hidden]")) {
        trigger.focus({ preventScroll: true });
        return;
      }
      const rows = listRef.current?.querySelectorAll<HTMLButtonElement>("[data-mail-id]");
      const nearest = rows?.[Math.min(Math.max(index, 0), rows.length - 1)];
      (nearest ?? listRef.current)?.focus({ preventScroll: true });
    });
  }, [messageMenu, visibleItems]);

  const showMessageMenu = (id: number, trigger: HTMLElement, reader = false, point?: { x: number; y: number }) => {
    if (!point && messageMenu?.trigger === trigger && messageMenu.id === id) {
      closeMessageMenu(true);
      return;
    }
    const bounds = trigger.getBoundingClientRect();
    setMoreMenuOpen(false);
    setMessageMenu({ id, trigger, reader, x: point?.x ?? bounds.left, y: point?.y ?? bounds.bottom + 3 });
  };

  const setReadStatus = useCallback((id: number, unread: boolean) => {
    if (!apiClient.setEmailUnread) return;
    apiClient.setEmailUnread(id, unread);
    setItems((rows) => rows.map((row) => row.id === id ? { ...row, unread } : row));
  }, [apiClient]);

  const handleRecordMutated = useCallback(
    (updated: EmailRecord) => {
      setItems((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      void loadList();
      if (selectedIdRef.current === updated.id) {
        void loadDetail(updated.id);
      }
    },
    [loadList, loadDetail],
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

  const openEmail = useCallback((id: number) => {
    setReadStatus(id, false);
    setFocusedRowId(id);
    setSelectedId(id);
    setNarrowPane("reading");
    requestAnimationFrame(() => messageContentRef.current?.focus({ preventScroll: true }));
  }, [setReadStatus]);

  const replyToMessage = (id: number) => {
    openEmail(id);
    if (activeRecord?.id === id) focusReplyComposer();
    else pendingReply.current = id;
  };

  const backToInbox = () => {
    setNarrowPane("queue");
    requestAnimationFrame(() => {
      const card = listRef.current?.querySelector<HTMLButtonElement>(`[data-mail-id="${selectedIdRef.current}"]`);
      (card ?? listRef.current?.querySelector<HTMLButtonElement>("[data-mail-id]"))?.focus();
    });
  };

  useEffect(() => {
    if (shortcutsDisabled || importOpen || newMailOpen || historyOpen || moreMenuOpen || messageMenu) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isEditableTarget(e.target)) return;
      const key = e.key.toLowerCase();
      if ((key === "j" || key === "k") && visibleItems.length > 0) {
        e.preventDefault();
        const currentId = narrowPane === "queue" ? focusedRowId : selectedId;
        const idx = visibleItems.findIndex((r) => r.id === currentId);
        const next = Math.max(0, Math.min(visibleItems.length - 1, idx + (key === "j" ? 1 : -1)));
        if (narrowPane === "queue") {
          listRef.current?.querySelector<HTMLButtonElement>(`[data-mail-id="${visibleItems[next].id}"]`)?.focus();
        } else {
          openEmail(visibleItems[next].id);
        }
      } else if (key === "e" && narrowPane !== "queue" && selectedId !== null && !savingApprove) {
        e.preventDefault();
        void handleQuickApprove("Approved via keyboard shortcut.");
      } else if (key === "escape" && narrowPane !== "queue") {
        backToInbox();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [shortcutsDisabled, importOpen, newMailOpen, historyOpen, moreMenuOpen, messageMenu, visibleItems, selectedId,
      narrowPane, focusedRowId, savingApprove, handleQuickApprove, openEmail]);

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

  const showIncomingList = () => {
    onResetSearch?.();
    onChangeQueueTab("all");
    setOfficeFilter("all");
    setMailFilter("all");
    setNarrowPane("queue");
    setInboxRevision((value) => value + 1);
    requestAnimationFrame(() => {
      const collection = listRef.current?.parentElement;
      if (collection) collection.scrollTop = 0;
    });
  };

  const handleImportBatch = async (emails: ActiveEmail[]) => {
    const res = await apiClient.analyzeBatch(emails);
    setToast(`Imported ${res.processed} new, ${res.cached} already processed.`);
    showIncomingList();
  };

  const handleSimulateEmail = async (email: ActiveEmail) => {
    const result = await apiClient.analyzeEmail(email);
    setToast(result.cached ? "This email is already in the inbox." : `Received “${result.subject}”.`);
    showIncomingList();
  };

  const hideAssistant = () => {
    onToggleCopilot();
    setNarrowPane("reading");
    requestAnimationFrame(() => aiDraftButtonRef.current?.focus());
  };

  const showAIDraft = () => {
    if (!copilotOpen) onToggleCopilot();
    setNarrowPane("assistant");
    setDraftRequest((previous) => ({ tab: "draft", seq: (previous?.seq ?? 0) + 1 }));
  };

  const folders: Array<{ id: QueueTab; label: string }> = [
    { id: "all", label: "Inbox" },
    { id: "needs_action", label: "Needs action" },
    { id: "refused", label: "Security refused" },
    { id: "answered", label: "Draft ready" },
    { id: "cross_office", label: "Cross-office" },
  ];

  const activePrivateCount = activeRecord ? countPrivateDataItems(activeRecord.private_data) : 0;
  const senderTimeline = detail && detail.id === selectedId ? detail.sender_timeline : [];
  const reviewActions = detail && detail.id === selectedId ? detail.review_actions : [];
  const hasFiltersActive = searchQuery.trim() !== "" || officeFilter !== "all" || mailFilter !== "all";
  const assistantVisible = wideLayout ? copilotOpen : narrowPane === "assistant";
  const emptyQueue = !hasFiltersActive && counts.all > 0;
  const rovingId = visibleItems.some((r) => r.id === focusedRowId) ? focusedRowId : visibleItems[0]?.id;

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
                onClick={() => openEmail(prior.id)}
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
            No reviews yet.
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
          <button
            type="button"
            onClick={() => showMessageBody(true)}
            className="mt-1.5 cursor-pointer text-[12px] font-medium text-[var(--uw-purple)] hover:underline"
          >
            View redacted email
          </button>
        </div>
      </section>
    </div>
  ) : null;

  return (
    <div className="editorial-mail flex h-full min-w-0 flex-1 flex-col overflow-hidden">
      {listError && (
        <div
          role="alert"
          className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-2 text-[12.5px]"
          style={{ background: "var(--refused-bg)", borderColor: "var(--divider)" }}
        >
          <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: "var(--refused-ink)" }}>
            <WarningOctagon weight="duotone" className="h-4 w-4" />
            Unable to load queue
          </span>
          <span className="min-w-0 flex-1 break-words" style={{ color: "var(--ink-secondary)" }}>
            {listError}
          </span>
          <button
            type="button"
            onClick={() => void loadList()}
            className="apple-btn-secondary h-8 cursor-pointer rounded-[8px] px-3"
          >
            Retry
          </button>
        </div>
      )}
      <div className={`studio-mail-head ${narrowPane === "queue" ? "" : "is-reading"}`}>
        {narrowPane === "queue" ? (
          <h1>{folders.find((folder) => folder.id === queueTab)?.label}</h1>
        ) : (
          <button type="button" className="studio-mail-back" onClick={backToInbox} aria-label="Back to inbox">
            <ArrowLeft size={16} /> Inbox
          </button>
        )}
        <div className="studio-mail-head-actions" role="group" aria-label="Mailbox actions">
          {workspaceSearch}
          {narrowPane !== "queue" && activeRecord && !assistantVisible && (
            <button ref={aiDraftButtonRef} type="button" className="mail-ai-draft" onClick={showAIDraft}>
              <Sparkle size={16} aria-hidden="true" />
              <span>Draft with AI</span>
            </button>
          )}
              <div ref={moreMenuRef} className="relative"
                onBlur={(event) => {
                  if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setMoreMenuOpen(false);
                }}>
                <button
                  ref={moreButtonRef}
                  type="button"
                  onClick={() => setMoreMenuOpen((v) => !v)}
                  aria-label="More mail actions"
                  aria-haspopup="menu"
                  aria-expanded={moreMenuOpen}
                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] transition-colors hover:bg-[var(--bg-hover)]"
                  style={{ color: "var(--ink-secondary)" }}
                  title="Mailbox actions"
                >
                  <DotsThree weight="bold" className="h-5 w-5" />
                </button>

                {moreMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Mailbox actions"
                    onKeyDown={(event) => {
                      if (event.key === "Escape") {
                        event.preventDefault();
                        event.stopPropagation();
                        setMoreMenuOpen(false);
                        moreButtonRef.current?.focus();
                      } else if (["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) {
                        event.preventDefault();
                        const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
                        const current = options.indexOf(document.activeElement as HTMLButtonElement);
                        const next = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1
                          : (current + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length;
                        options[next]?.focus();
                      }
                    }}
                    className="mail-menu apple-glass-popover absolute top-9 right-0 z-40 w-56 rounded-[12px] p-1.5"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      aria-haspopup="dialog"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setHistoryOpen(true);
                      }}
                      className="flex w-full cursor-pointer items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-[12.5px] transition-colors hover:bg-[var(--bg-hover)]"
                      style={{ color: "var(--ink-primary)" }}
                    >
                      <ChartBar weight="duotone" className="h-4 w-4" style={{ color: "var(--ink-muted)" }} />
                      History summary
                    </button>
                    <div role="separator" className="my-1 border-t border-[var(--divider)]" />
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
                      Export email records (JSON)
                    </button>
                  </div>
                )}
              </div>
        </div>
      </div>

      <section aria-label="Email queue" hidden={narrowPane !== "queue"} className="studio-collection hhd-scroll">
        <div className="mail-filter-bar">
          <span className="mail-filter-count" aria-live="polite">{loadingList ? "Loading messages…" : `${visibleItems.length} ${visibleItems.length === 1 ? "message" : "messages"}`}</span>
          <MailboxFilters
            summary={[
              mailFilter === "unread" ? "Unread" : mailFilter === "unreplied" ? "Unreplied" : "",
              officeFilter === "all" ? "" : OFFICE_LABELS[officeFilter],
            ].filter(Boolean).join(" · ")}
            onClear={() => { setMailFilter("all"); setOfficeFilter("all"); }}>
            {(apiClient.setEmailUnread || apiClient.recordSandboxReply || items.some((row) => typeof row.unread === "boolean")) && (
              <label>Show
                <select aria-label="Filter messages" value={mailFilter}
                  onChange={(event) => setMailFilter(event.target.value as typeof mailFilter)}>
                  <option value="all">All messages</option>
                  <option value="unread">Unread ({unreadItems.length})</option>
                  {apiClient.recordSandboxReply && <option value="unreplied">Unreplied</option>}
                </select>
              </label>
            )}
            <label>Office
              <select aria-label="Filter by office" value={officeFilter}
                onChange={(event) => setOfficeFilter(event.target.value as Office | "all")}>
                <option value="all">All offices</option>
                {OFFICES.map((office) => <option key={office} value={office}>{OFFICE_LABELS[office]}</option>)}
              </select>
            </label>
            <label className="mail-filter-queue">Queue
              <select aria-label="Filter by queue" value={queueTab}
                onChange={(event) => onChangeQueueTab(event.target.value as QueueTab)}>
                {folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.id === "all" ? "All mail" : folder.label}</option>)}
              </select>
            </label>
          </MailboxFilters>
        </div>
        {toast && narrowPane === "queue" && <p className="mail-incoming-notice" role="status">{toast}</p>}
        <div role="listbox" aria-label="Inbox messages" tabIndex={-1} ref={listRef} className="mail-message-list"
          onKeyDown={(e) => {
            if (!["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
            const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("[data-mail-id]"));
            const current = buttons.indexOf(e.target as HTMLButtonElement);
            if (current < 0) return;
            e.preventDefault();
            const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1;
            const index = e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1 : Math.max(0, Math.min(buttons.length - 1, current + step));
            buttons[index]?.focus();
          }}>
          {loadingList && !items.length && !listError && (
            <div aria-busy="true" aria-label="Loading queue" className="mail-loading-rows">
              {[1, 2, 3].map((n) => <span key={n} className="hhd-skeleton" />)}
            </div>
          )}
          {!listError && visibleItems.map((rec) => {
            const office = effectiveOffice(rec);
            const sender = displayName(rec.email_id);
            const decision = effectiveDecision(rec);
            const status = decisionDot(decision);
            const showOffice = office !== queryParams.office;
            const showStatus = decision !== queryParams.decision;
            const snippet = rec.intake?.summary || rec.redacted_text || rec.body;
            const unread = rec.unread === true;
            const timeMs = receivedTimeMs(rec);
            const date = new Date(timeMs);
            const validDate = Number.isFinite(timeMs) && !Number.isNaN(date.getTime());
            const today = validDate && date.toDateString() === new Date().toDateString();
            const displayTime = !validDate ? "—" : today
              ? date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
              : date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
            return (
              <div key={rec.id} className="mail-message-item" role="presentation">
              <button type="button" role="option" aria-selected={focusedRowId === rec.id}
                data-mail-id={rec.id} data-unread={unread} data-routing={showOffice || showStatus} className="mail-message-row"
                tabIndex={rovingId === rec.id ? 0 : -1}
                onFocus={() => setFocusedRowId(rec.id)} onClick={() => openEmail(rec.id)}
                aria-keyshortcuts="Shift+F10"
                onContextMenu={(event) => {
                  event.preventDefault();
                  showMessageMenu(rec.id, event.currentTarget, false, { x: event.clientX, y: event.clientY });
                }}
                onKeyDown={(event) => {
                  if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
                    event.preventDefault();
                    showMessageMenu(rec.id, event.currentTarget);
                  }
                }}>
                <span className="mail-read-dot" aria-hidden="true" />
                {rec.unread !== undefined && <span className="sr-only">{unread ? "Unread." : "Read."}</span>}
                <span className="mail-row-correspondent">
                  <span className="mail-row-sender">{sender}</span>
                  {rec.reply_recorded_at && (
                    <span className="mail-row-replied" title="Replied">
                      <ArrowBendUpLeft aria-hidden="true" size={14} /><span className="sr-only">Replied</span>
                    </span>
                  )}
                </span>
                <span className="mail-row-text">
                  <span className="mail-row-subject">{rec.subject}</span>
                  <span className="mail-row-excerpt">{snippet}</span>
                </span>
                {(showOffice || showStatus) && <span className="mail-row-routing">
                  {showOffice && <span className="mail-row-office">{OFFICE_LABELS[office]}</span>}
                  {showStatus && <span className="mail-row-status"><i aria-hidden="true" style={{ background: status.color }} />{status.label}</span>}
                </span>}
                <time className="mail-row-time" dateTime={validDate ? date.toISOString() : undefined}
                  title={validDate ? date.toLocaleString("en-US") : rec.time}>{displayTime}</time>
              </button>
              <button type="button" className="mail-row-more" tabIndex={rec.id === rovingId ? 0 : -1}
                aria-label={`More actions for ${rec.subject}`} title="More message actions" aria-haspopup="menu"
                aria-expanded={messageMenu?.id === rec.id && !messageMenu.reader}
                onFocus={() => setFocusedRowId(rec.id)}
                onClick={(event) => showMessageMenu(rec.id, event.currentTarget)}>
                <DotsThree size={18} weight="bold" aria-hidden="true" />
              </button>
              </div>
            );
          })}
        </div>
        {!listError && !loadingList && !visibleItems.length && (
          <div className="studio-queue-empty">
            <h2>{mailFilter === "unread" ? "No unread emails" : mailFilter === "unreplied" ? "No unreplied emails" : hasFiltersActive ? "No matching emails" : emptyQueue ? "All caught up" : "No student emails loaded"}</h2>
            {!emptyQueue && (
              <p>{mailFilter !== "all" ? "Choose All messages in Filters to see other emails." : hasFiltersActive ? "Try another search or filter." : "Import a batch or simulate an incoming email to get started."}</p>
            )}
            {officeFilter !== "all" && <button onClick={() => setOfficeFilter("all")}>Show all offices</button>}
          </div>
        )}
      </section>

      {selectedId !== null && (
      <div className="studio-read-workspace" hidden={narrowPane === "queue"} data-pane={narrowPane}>
        <div role="group" aria-label="Workspace pane switcher" className="studio-read-switch">
          <button type="button" aria-pressed={narrowPane === "reading"} onClick={() => setNarrowPane("reading")}>Email</button>
          <button type="button" aria-pressed={narrowPane === "assistant"} onClick={() => setNarrowPane("assistant")}>AI Assistant</button>
        </div>
        {toast && (
          <div role="status" className="mail-incoming-notice flex shrink-0 items-center justify-between gap-2">
            <span>{toast}</span>
            <button type="button" onClick={() => setToast(null)} aria-label="Dismiss status notice"
              className="cursor-pointer opacity-60 hover:opacity-100">
              <X weight="duotone" className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
        <div className="studio-read-columns">
        <section aria-label="Reading pane" className="studio-reading-pane">
          {/* Message and reply */}
          {listError ? null : loadingList && !activeRecord ? (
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
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <div
                key={activeRecord.id}
                ref={messageContentRef}
                tabIndex={-1}
                role="region"
                aria-label={redactedView ? "Redacted message content" : "Original message content"}
                className="mail-letter-scroll hhd-scroll min-h-0 flex-1 overflow-y-auto"
              >
                <article className="mail-letter">
                  <header className="mail-letter-head">
                    <h2 className="mail-letter-title">{activeRecord.subject}</h2>
                    <div className="mail-correspondent">
                      <span aria-hidden="true" className="mail-monogram" style={{ background: avatarTone(activeRecord.email_id) }}>
                        {initials(displayName(activeRecord.email_id))}
                      </span>
                      <div className="mail-sender min-w-0">
                        <div className="mail-sender-name">{displayName(activeRecord.email_id)}</div>
                        <div className="mail-address">{activeRecord.email_id}</div>
                      </div>
                      <div className="mail-letter-meta">
                        <span className="mail-letter-date">{activeRecord.time}</span>
                        <div role="toolbar" aria-label="Mail actions" className="mail-letter-actions">
                          <button
                            type="button"
                            ref={replyButtonRef}
                            onClick={focusReplyComposer}
                            aria-expanded={composerExpanded}
                            aria-controls="sandbox-reply"
                            className="apple-btn-secondary inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] px-2.5 text-[12px] font-medium"
                            title="Write a reply manually"
                          >
                            <ArrowBendUpLeft weight="duotone" size={18} aria-hidden="true" style={{ color: "var(--uw-purple)" }} />
                            <span>Reply manually</span>
                          </button>
                          <button type="button" className="mail-reader-more" aria-label="More message actions"
                            title="More message actions" aria-haspopup="menu" aria-expanded={!!messageMenu?.reader}
                            onClick={(event) => showMessageMenu(activeRecord.id, event.currentTarget, true)}>
                            <DotsThree size={18} weight="bold" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </div>
                    <TriageLine record={activeRecord} />
                  </header>
                  {(!loadingDetail || activeRecord.intake) && (
                    <div className="mail-note" data-ai-summary={!!activeRecord.intake?.summary?.trim()}>
                      <EmailSummary intake={activeRecord.intake} />
                    </div>
                  )}
                  <PrivacyXrayBody
                    body={activeRecord.body}
                    redactedText={activeRecord.redacted_text}
                    privateData={activeRecord.private_data}
                    redacted={redactedView}
                    onShowOriginal={() => showMessageBody(false)}
                    requestHighlights={activeRecord.intake?.request_highlights}
                    loading={loadingDetail && detail?.id !== activeRecord.id}
                  />
                </article>
              </div>

              <div
                id="sandbox-reply"
                hidden={!composerExpanded}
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
                    placeholder="Write a reply…"
                    className="hhd-scroll block w-full resize-y border-0 bg-transparent px-3.5 py-2.5 text-[13px] leading-[1.6] outline-none"
                    style={{ color: "var(--ink-primary)" }}
                  />

                  <div
                    className="flex flex-wrap items-center justify-between gap-2 border-t px-3.5 py-2"
                    style={{ borderColor: "var(--border-hairline)" }}
                  >
                    <div className="flex items-center gap-2">
                      {apiClient.recordSandboxReply && (
                        <button
                          type="button"
                          disabled={!composerText.trim() || sentNotice}
                          onClick={() => {
                            if (selectedId === null) return;
                            const updated = apiClient.recordSandboxReply?.(selectedId);
                            if (!updated) return;
                            drafts.manual.delete(updated.fingerprint);
                            drafts.assistant.delete(updated.fingerprint);
                            setItems((rows) => rows.map((row) => row.id === updated.id ? updated : row));
                            setDetail((current) => current?.id === updated.id ? { ...current, ...updated } : current);
                            setSentNotice(true);
                          }}
                          className="apple-btn-primary inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] px-3 text-[12px] font-semibold disabled:opacity-45"
                        >
                          <PaperPlaneTilt weight="duotone" className="h-4 w-4" />
                          Send (demo)
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setComposerText("");
                          setSentNotice(false);
                          setJustInserted(false);
                          setComposerExpanded(false);
                          replyButtonRef.current?.focus();
                        }}
                        className="h-8 cursor-pointer rounded-[8px] px-2.5 text-[12px] transition-colors hover:bg-[var(--bg-hover)]"
                        style={{ color: "var(--ink-muted)" }}
                      >
                        Discard
                      </button>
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
                                if (next) openEmail(next.id);
                              }}
                              className="cursor-pointer font-medium hover:underline"
                              style={{ color: "var(--uw-purple)" }}
                            >
                              Next email →
                            </button>
                          )}
                        </span>
                      ) : !apiClient.recordSandboxReply && (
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
          className="studio-assist-pane" data-open={copilotOpen || undefined}
          style={{ ["--a-width" as string]: `${assistantWidth}px` }}
        >
          {narrowPane === "assistant" && activeRecord && (
            <div className="shrink-0 px-4 pt-2 min-[1100px]:hidden">
              <TriageLine record={activeRecord} />
            </div>
          )}
          <div className="min-h-0 w-full flex-1">
            <CopilotPanel
              mailAdapter={mailAdapter}
              apiClient={apiClient}
              theme={theme}
              onToggleTheme={onToggleTheme}
              hydratedRecord={hydratedRecord}
              editedDrafts={drafts.assistant}
              onRecordMutated={handleRecordMutated}
              liveComposerText={composerExpanded ? composerText : null}
              compactHeader
              onHide={hideAssistant}
              requestedTab={draftRequest}
              hasReadingPane
              contextPanel={copilotContextSlot}
              contextCount={senderTimeline.length + reviewActions.length}
            />
          </div>
        </div>
        </div>
      </div>
      )}

      {historyOpen && (
        <HistorySummaryDialog
          apiClient={apiClient}
          onClose={() => {
            setHistoryOpen(false);
            moreButtonRef.current?.focus();
          }}
        />
      )}
      {messageMenu && menuRecord && (
        <MessageActionsMenu target={messageMenu} unread={apiClient.setEmailUnread ? menuRecord.unread : undefined}
          onClose={closeMessageMenu}
          onReply={() => { closeMessageMenu(false); replyToMessage(menuRecord.id); }}
          onToggleRead={() => {
            setReadStatus(menuRecord.id, !menuRecord.unread);
            if (messageMenu.reader) {
              closeMessageMenu(false);
              backToInbox();
            } else {
              closeMessageMenu(true);
            }
          }}
          onReview={() => { closeMessageMenu(true); void handleQuickApprove("Marked as reviewed."); }}
          reviewDisabled={savingApprove || menuRecord.review_status === "approved"}
        />
      )}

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
