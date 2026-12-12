import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiClientError, type CopilotApiClient } from "../adapters/api/types";
import type { InsertResult, MailPageAdapter } from "../adapters/mail/types";
import { EMAIL_CLOSING, formatEmailReply } from "../lib/emailFormatting";
import { copyToClipboard, isAbortError, isNonEnglish } from "../lib/utils";
import {
  emailClientKey,
  type ActiveEmail,
  type AnalyzeEmailResponse,
  type Decision,
  type DraftVerifyResponse,
  type EmailRecord,
  type PolicyRef,
  type ReviewUpdateRequest,
} from "../types/domain";

export interface UseCopilotOptions {
  hydratedRecord?: AnalyzeEmailResponse | null;
  editedDrafts?: Map<string, string>;
  onRecordMutated?: (updated: EmailRecord) => void;
  /** Live text inside Outlook's Reply composer when open; verified automatically on Verify Draft. */
  liveComposerText?: string | null;
}

export type CopilotPhase =
  | "idle"
  | "waiting_manual"
  | "debouncing"
  | "loading"
  | "ready"
  | "error";

export interface CopilotError {
  message: string;
  isNetworkError: boolean;
  status: number | null;
}

export interface FollowupMessage {
  id: string;
  role: "staff" | "copilot";
  text: string;
  decision?: Decision;
  policies?: PolicyRef[];
  left_out?: string[];
}

export interface CopilotToast {
  id: number;
  tone: "neutral" | "success" | "warning";
  message: string;
}

const DEFAULT_DEBOUNCE_MS = 600;

function toCopilotError(err: unknown): CopilotError {
  if (err instanceof ApiClientError) {
    return {
      message: err.message,
      isNetworkError: err.isNetworkError,
      status: err.status,
    };
  }
  if (err instanceof Error) {
    return { message: err.message, isNetworkError: false, status: null };
  }
  return { message: "Unexpected error occurred.", isNetworkError: false, status: null };
}

export function formatInsertText(
  englishDraft: string,
  record: AnalyzeEmailResponse | null,
  dualLanguage: boolean,
): string {
  const base = englishDraft.trim();
  if (!dualLanguage || !record?.native_summary) return base;
  const { language, summary, disclaimer } = record.native_summary;
  if (!summary.trim() || !isNonEnglish(language)) return base;
  const summaryBlock = `---\n${language} Summary (${disclaimer}):\n${summary.trim()}`;
  if (base.endsWith(`\n\n${EMAIL_CLOSING}`)) {
    const body = base.slice(0, -EMAIL_CLOSING.length).trimEnd();
    return `${body}\n\n${summaryBlock}\n\n${EMAIL_CLOSING}`;
  }
  return `${base}\n\n${summaryBlock}`;
}

export function useCopilot(
  mailAdapter: MailPageAdapter,
  apiClient: CopilotApiClient,
  debounceMs = DEFAULT_DEBOUNCE_MS,
  options: UseCopilotOptions = {},
) {
  const { hydratedRecord, onRecordMutated, liveComposerText, editedDrafts } = options;
  const hydratedRef = useRef<AnalyzeEmailResponse | null | undefined>(hydratedRecord);
  const onMutatedRef = useRef<((updated: EmailRecord) => void) | undefined>(onRecordMutated);
  const liveComposerRef = useRef<string | null | undefined>(liveComposerText);
  hydratedRef.current = hydratedRecord;
  onMutatedRef.current = onRecordMutated;
  liveComposerRef.current = liveComposerText;
  const [activeEmail, setActiveEmail] = useState<ActiveEmail | null>(null);
  const [phase, setPhase] = useState<CopilotPhase>("idle");
  const [autoAnalyze, setAutoAnalyzeState] = useState<boolean>(true);
  const [record, setRecord] = useState<AnalyzeEmailResponse | null>(null);
  const [error, setError] = useState<CopilotError | null>(null);

  const [draftText, setDraftTextState] = useState<string>("");
  const [draftDirty, setDraftDirty] = useState<boolean>(false);
  const [dualLanguage, setDualLanguage] = useState<boolean>(false);
  const [loadingNative, setLoadingNative] = useState<boolean>(false);
  // The API summarizes the generated reply, never a staff edit or a saved final reply.
  const generatedReply = record ? formatEmailReply(record.reply) : "";

  const [preSendResult, setPreSendResult] = useState<DraftVerifyResponse | null>(null);
  const [preSendStale, setPreSendStale] = useState<boolean>(false);
  const [verifying, setVerifying] = useState<boolean>(false);

  const [followupByKey, setFollowupByKey] = useState<Record<string, FollowupMessage[]>>({});
  const [askingByKey, setAskingByKey] = useState<Record<string, boolean>>({});
  const [savingReview, setSavingReview] = useState<boolean>(false);
  const [toast, setToast] = useState<CopilotToast | null>(null);

  const activeKey = useMemo(
    () => (activeEmail ? emailClientKey(activeEmail) : null),
    [activeEmail],
  );

  const activeKeyRef = useRef<string | null>(null);
  const activeEmailRef = useRef<ActiveEmail | null>(null);
  const autoAnalyzeRef = useRef<boolean>(autoAnalyze);
  const draftTextRef = useRef<string>(draftText);
  const preSendResultRef = useRef<DraftVerifyResponse | null>(preSendResult);

  const analyzeAbortRef = useRef<AbortController | null>(null);
  const verifyAbortRef = useRef<AbortController | null>(null);
  const followupAbortRef = useRef<AbortController | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const analyzeSeqRef = useRef<number>(0);
  const verifySeqRef = useRef<number>(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastSeqRef = useRef<number>(0);

  activeKeyRef.current = activeKey;
  activeEmailRef.current = activeEmail;
  autoAnalyzeRef.current = autoAnalyze;
  draftTextRef.current = draftText;
  preSendResultRef.current = preSendResult;

  const showToast = useCallback((message: string, tone: CopilotToast["tone"] = "neutral") => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    const id = ++toastSeqRef.current;
    setToast({ id, tone, message });
    toastTimerRef.current = setTimeout(() => {
      setToast((current) => (current?.id === id ? null : current));
    }, 3200);
  }, []);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast(null);
  }, []);

  const cancelPending = useCallback(() => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    if (analyzeAbortRef.current) {
      analyzeAbortRef.current.abort();
      analyzeAbortRef.current = null;
    }
    if (verifyAbortRef.current) {
      verifyAbortRef.current.abort();
      verifyAbortRef.current = null;
    }
    if (followupAbortRef.current) {
      followupAbortRef.current.abort();
      followupAbortRef.current = null;
    }
    setVerifying(false);
    setLoadingNative(false);
  }, []);

  const loadDraft = useCallback((next: EmailRecord) => {
    const edited = editedDrafts?.get(next.fingerprint);
    const text = edited ?? next.final_reply ?? formatEmailReply(next.reply);
    draftTextRef.current = text;
    setDraftTextState(text);
    setDraftDirty(edited !== undefined);
  }, [editedDrafts]);

  const runAnalysis = useCallback(
    async (
      email: ActiveEmail,
      opts: { forceRefresh?: boolean; includeNativeSummary?: boolean; preserveDraft?: boolean } = {},
    ) => {
      const targetKey = emailClientKey(email);
      if (analyzeAbortRef.current) analyzeAbortRef.current.abort();
      const controller = new AbortController();
      analyzeAbortRef.current = controller;
      const seq = ++analyzeSeqRef.current;

      if (!opts.preserveDraft) {
        setPhase("loading");
      }
      setError(null);

      try {
        const analyzed = await apiClient.analyzeEmail(
          {
            ...email,
            force_refresh: opts.forceRefresh ?? false,
            include_native_summary: opts.includeNativeSummary ?? false,
          },
          controller.signal,
        );
        if (
          controller.signal.aborted ||
          seq !== analyzeSeqRef.current ||
          activeKeyRef.current !== targetKey
        ) {
          return null;
        }
        setRecord(analyzed);
        if (!opts.preserveDraft) {
          if (opts.forceRefresh) editedDrafts?.delete(analyzed.fingerprint);
          loadDraft(analyzed);
          setPreSendResult(null);
          preSendResultRef.current = null;
          setPreSendStale(false);
        }
        setPhase("ready");
        if (opts.forceRefresh) {
          onMutatedRef.current?.(analyzed);
        }
        return analyzed;
      } catch (err) {
        if (
          isAbortError(err) ||
          seq !== analyzeSeqRef.current ||
          activeKeyRef.current !== targetKey
        ) {
          return null;
        }
        const parsed = toCopilotError(err);
        if (!opts.preserveDraft) {
          setError(parsed);
          setPhase("error");
        } else {
          showToast(parsed.message, "warning");
        }
        return null;
      }
    },
    [apiClient, showToast, loadDraft, editedDrafts],
  );

  // Subscribe to mail page email changes + read initial email.
  useEffect(() => {
    let mounted = true;
    const applyEmail = (next: ActiveEmail | null) => {
      if (!mounted) return;
      setActiveEmail((prev) => {
        const prevKey = prev ? emailClientKey(prev) : null;
        const nextKey = next ? emailClientKey(next) : null;
        return prevKey === nextKey ? prev : next;
      });
    };

    let changedSinceMount = false;
    const unsub = mailAdapter.subscribeToEmailChange((next) => {
      changedSinceMount = true;
      applyEmail(next);
    });
    void mailAdapter.readActiveEmail().then((initial) => {
      if (!changedSinceMount) applyEmail(initial);
    });
    return () => {
      mounted = false;
      unsub();
    };
  }, [mailAdapter]);

  // Trigger debounced auto-analyze whenever activeEmail or apiClient changes.
  useEffect(() => {
    cancelPending();
    setRecord(null);
    setError(null);
    setDraftTextState("");
    draftTextRef.current = "";
    setDraftDirty(false);
    setDualLanguage(false);
    setPreSendResult(null);
    preSendResultRef.current = null;
    setPreSendStale(false);

    if (!activeEmail) {
      setPhase("idle");
      return;
    }

    const activeEmailKey = emailClientKey(activeEmail);
    const hydrated = hydratedRef.current;
    if (hydrated && emailClientKey(hydrated) === activeEmailKey) {
      setRecord(hydrated);
      loadDraft(hydrated);
      setPhase("ready");
      return () => {
        cancelPending();
      };
    }

    if (!autoAnalyzeRef.current) {
      setPhase("waiting_manual");
      return;
    }

    setPhase("debouncing");
    debounceRef.current = setTimeout(() => {
      debounceRef.current = null;
      void runAnalysis(activeEmail);
    }, debounceMs);

    return () => {
      cancelPending();
    };
  }, [activeEmail, apiClient, cancelPending, debounceMs, runAnalysis, loadDraft]);

  // Sync external mutations (e.g. parent E keyboard shortcut) without wiping a dirty draft.
  useEffect(() => {
    if (!hydratedRecord || !activeKey) return;
    if (emailClientKey(hydratedRecord) !== activeKey) return;
    if (!record || record.fingerprint !== hydratedRecord.fingerprint) {
      loadDraft(hydratedRecord);
      setPreSendResult(null);
      preSendResultRef.current = null;
      setPreSendStale(false);
      setPhase("ready");
      setRecord(hydratedRecord);
      return;
    }
    const sameReply = record.reply === hydratedRecord.reply;
    if (
      sameReply &&
      record.review_status === hydratedRecord.review_status &&
      record.override_decision === hydratedRecord.override_decision &&
      record.override_office === hydratedRecord.override_office &&
      record.updated_at === hydratedRecord.updated_at &&
      record.sender_history_count === hydratedRecord.sender_history_count
    ) return;
    setRecord({
      ...record,
      ...hydratedRecord,
      native_summary: hydratedRecord.native_summary ?? (sameReply ? record.native_summary : null),
    });
  }, [hydratedRecord, activeKey, loadDraft]);

  useEffect(() => {
    return () => {
      cancelPending();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, [cancelPending]);

  const setAutoAnalyze = useCallback(
    (enabled: boolean) => {
      setAutoAnalyzeState(enabled);
      autoAnalyzeRef.current = enabled;
      if (!enabled) {
        if (debounceRef.current) {
          clearTimeout(debounceRef.current);
          debounceRef.current = null;
          setPhase((current) => (current === "debouncing" ? "waiting_manual" : current));
        }
      } else if (activeEmailRef.current && phase === "waiting_manual") {
        setPhase("debouncing");
        const email = activeEmailRef.current;
        debounceRef.current = setTimeout(() => {
          debounceRef.current = null;
          void runAnalysis(email);
        }, debounceMs);
      }
    },
    [debounceMs, phase, runAnalysis],
  );

  const analyzeNow = useCallback(async () => {
    if (!activeEmailRef.current) return;
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    await runAnalysis(activeEmailRef.current);
  }, [runAnalysis]);

  const reanalyze = useCallback(async () => {
    if (!activeEmailRef.current) return;
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    await runAnalysis(activeEmailRef.current, {
      forceRefresh: true,
      includeNativeSummary: dualLanguage,
    });
  }, [dualLanguage, runAnalysis]);

  const setDraftText = useCallback((value: string) => {
    if (record && activeKeyRef.current === emailClientKey(record)) {
      editedDrafts?.set(record.fingerprint, value);
    }
    draftTextRef.current = value;
    setDraftTextState(value);
    setDraftDirty(true);
    if (preSendResultRef.current !== null) {
      setPreSendStale(true);
    }
  }, [record, editedDrafts]);

  const resetDraft = useCallback(() => {
    if (!record) return;
    editedDrafts?.delete(record.fingerprint);
    const text = formatEmailReply(record.reply);
    draftTextRef.current = text;
    setDraftTextState(text);
    setDraftDirty(false);
    if (preSendResultRef.current !== null) {
      setPreSendStale(true);
    }
  }, [record, editedDrafts]);

  const pullFromComposer = useCallback(async () => {
    const targetKey = activeKeyRef.current;
    const composerText = await mailAdapter.readComposeDraft();
    if (activeKeyRef.current !== targetKey) return;
    if (!composerText || !composerText.trim()) {
      showToast("Reply composer is empty or closed.", "warning");
      return;
    }
    setDraftText(composerText);
    showToast("Loaded current Outlook draft for verification.", "neutral");
  }, [mailAdapter, setDraftText, showToast]);

  const toggleDualLanguage = useCallback(
    async (enabled: boolean) => {
      setDualLanguage(enabled);
      if (!enabled || !activeEmailRef.current || !record) return;
      if (draftTextRef.current.trim() !== generatedReply) return;
      if (record.native_summary || !isNonEnglish(record.language)) return;
      const targetKey = activeKeyRef.current;
      setLoadingNative(true);
      try {
        await runAnalysis(activeEmailRef.current, {
          includeNativeSummary: true,
          preserveDraft: true,
        });
      } finally {
        if (activeKeyRef.current === targetKey) {
          setLoadingNative(false);
        }
      }
    },
    [record, runAnalysis, generatedReply],
  );

  const verifyCurrentDraft = useCallback(async () => {
    const targetKey = activeKeyRef.current;
    if (!targetKey) {
      showToast("Write or load a reply before running Pre-Send Check.", "warning");
      return null;
    }
    // If staff edited directly inside Outlook's open Reply composer, verify that live text.
    const liveComposer = liveComposerRef.current;
    if (liveComposer && liveComposer.trim() && liveComposer !== draftTextRef.current) {
      setDraftText(liveComposer);
    }
    const submittedText = draftTextRef.current;
    if (!submittedText.trim()) {
      showToast("Write or load a reply before running Pre-Send Check.", "warning");
      return null;
    }
    if (verifyAbortRef.current) verifyAbortRef.current.abort();
    const controller = new AbortController();
    verifyAbortRef.current = controller;
    const seq = ++verifySeqRef.current;
    setVerifying(true);
    setPreSendStale(true);
    try {
      const policyIds = record?.escalation_brief.policy_links
        .map((p) => p.id)
        .filter(Boolean);
      const checked = await apiClient.verifyDraft(
        {
          draft_text: submittedText,
          policy_ids: policyIds && policyIds.length > 0 ? policyIds : undefined,
          question: record?.redacted_text || undefined,
        },
        controller.signal,
      );
      if (
        controller.signal.aborted ||
        seq !== verifySeqRef.current ||
        activeKeyRef.current !== targetKey
      ) {
        return null;
      }
      preSendResultRef.current = checked;
      setPreSendResult(checked);
      // Mark stale if staff edited the draft while verification was in flight.
      const editedDuringCheck = draftTextRef.current !== submittedText;
      setPreSendStale(editedDuringCheck);
      if (editedDuringCheck) {
        showToast("Draft changed during verification — re-check before sending.", "warning");
      } else if (checked.status === "supported") {
        showToast("All claims verified against official policy.", "success");
      } else {
        const flagged = checked.checks.filter((c) => c.status === "unsupported").length;
        showToast(`${flagged} claim${flagged === 1 ? "" : "s"} flagged for review.`, "warning");
      }
      return checked;
    } catch (err) {
      if (
        !isAbortError(err) &&
        seq === verifySeqRef.current &&
        activeKeyRef.current === targetKey
      ) {
        showToast(toCopilotError(err).message, "warning");
      }
      return null;
    } finally {
      if (seq === verifySeqRef.current) {
        setVerifying(false);
      }
    }
  }, [apiClient, record, showToast, setDraftText]);

  const insertDraft = useCallback(async (): Promise<InsertResult> => {
    const draft = draftTextRef.current.trim();
    const text = formatInsertText(draft, record, dualLanguage && draft === generatedReply);
    if (!text) {
      const empty: InsertResult = { ok: false, method: "failed", message: "Draft is empty." };
      showToast("Draft is empty.", "warning");
      return empty;
    }
    if (!record || emailClientKey(record) !== activeKeyRef.current) {
      const message = "Select the analyzed email before inserting.";
      showToast(message, "warning");
      return { ok: false, method: "failed", message };
    }
    const result = await mailAdapter.insertReplyDraft(text, activeKeyRef.current);
    if (result.ok) {
      showToast("Inserted into Reply composer. Review before sending.", "success");
      return result;
    }
    if (await copyToClipboard(text)) {
      showToast("Not inserted. Copied draft to clipboard.", "neutral");
      return { ok: true, method: "clipboard" };
    }
    showToast(result.message ?? "Open a Reply box first to insert.", "warning");
    return result;
  }, [dualLanguage, generatedReply, mailAdapter, record, showToast]);

  const sendFollowup = useCallback(
    async (rawQuestion: string) => {
      const question = rawQuestion.trim();
      const targetKey = activeKeyRef.current;
      if (!question || !record || !targetKey) return null;

      if (followupAbortRef.current) followupAbortRef.current.abort();
      const controller = new AbortController();
      followupAbortRef.current = controller;

      const staffMsg: FollowupMessage = {
        id: `s-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: "staff",
        text: question,
      };
      setFollowupByKey((prev) => ({
        ...prev,
        [targetKey]: [...(prev[targetKey] ?? []), staffMsg],
      }));
      setAskingByKey((prev) => ({ ...prev, [targetKey]: true }));

      try {
        const resp = await apiClient.askFollowup(record.id, question, controller.signal);
        if (controller.signal.aborted) return null;
        const answerText =
          resp.answer.trim() ||
          (resp.decision === "refused"
            ? "I'm sorry, but I cannot share private records or personal information."
            : "No official policy fully answers that follow-up. Please confirm with an office advisor.");
        const botMsg: FollowupMessage = {
          id: `c-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: "copilot",
          text: answerText,
          decision: resp.decision,
          policies: resp.policies,
          left_out: resp.left_out,
        };
        setFollowupByKey((prev) => ({
          ...prev,
          [targetKey]: [...(prev[targetKey] ?? []), botMsg],
        }));
        return resp;
      } catch (err) {
        if (!isAbortError(err) && activeKeyRef.current === targetKey) {
          showToast(toCopilotError(err).message, "warning");
        }
        return null;
      } finally {
        setAskingByKey((prev) => ({ ...prev, [targetKey]: false }));
      }
    },
    [apiClient, record, showToast],
  );

  const submitReview = useCallback(
    async (req: ReviewUpdateRequest) => {
      if (!record) return null;
      const targetId = record.id;
      const targetKey = activeKeyRef.current;
      setSavingReview(true);
      try {
        const updated = await apiClient.submitReview(targetId, req);
        setRecord((prev) =>
          prev && prev.id === targetId
            ? {
                ...prev,
                ...updated,
                sender_history_count: prev.sender_history_count,
                cached: prev.cached,
              }
            : prev,
        );
        if (activeKeyRef.current === targetKey) {
          showToast(`Marked as ${req.review_status}.`, "success");
        }
        onMutatedRef.current?.(updated);
        return updated;
      } catch (err) {
        if (activeKeyRef.current === targetKey) {
          showToast(toCopilotError(err).message, "warning");
        }
        return null;
      } finally {
        setSavingReview(false);
      }
    },
    [apiClient, record, showToast],
  );

  const followupMessages = activeKey ? (followupByKey[activeKey] ?? []) : [];
  const askingFollowup = activeKey ? Boolean(askingByKey[activeKey]) : false;
  const nativeSummaryStale = draftText.trim() !== generatedReply;

  return {
    activeEmail,
    activeKey,
    phase,
    autoAnalyze,
    setAutoAnalyze,
    record,
    error,
    draftText,
    setDraftText,
    draftDirty,
    resetDraft,
    pullFromComposer,
    dualLanguage,
    nativeSummaryStale,
    loadingNative: loadingNative && !nativeSummaryStale,
    toggleDualLanguage,
    preSendResult,
    preSendStale,
    verifying,
    verifyCurrentDraft,
    insertDraft,
    analyzeNow,
    reanalyze,
    followupMessages,
    askingFollowup,
    sendFollowup,
    savingReview,
    submitReview,
    toast,
    dismissToast,
  };
}
