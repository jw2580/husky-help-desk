import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiClientError, type CopilotApiClient } from "../adapters/api/types";
import { MockInboxAdapter } from "../adapters/mail/mock";
import { emailClientKey, type ActiveEmail, type AnalyzeEmailResponse } from "../types/domain";
import { useCopilot } from "./useCopilot";

function makeEmail(subject: string, id = "student@example.com"): ActiveEmail {
  return {
    time: "2026-12-07 09:00",
    email_id: id,
    subject,
    body: `Body for ${subject}`,
  };
}

function makeRecord(email: ActiveEmail, overrides: Partial<AnalyzeEmailResponse> = {}): AnalyzeEmailResponse {
  return {
    id: 1,
    email_key: `${email.email_id}|${email.subject}`,
    fingerprint: "fp-1",
    policy_version: 1,
    ...email,
    redacted_text: email.body,
    language: "English",
    office: "registrar",
    decision: "answered",
    reply: `Reply for ${email.subject}.`,
    policy: { title: "Official transcripts", url: "https://example.edu/t" },
    policies: [{ title: "Official transcripts", url: "https://example.edu/t" }],
    left_out: [],
    staff_note: "Answered from Official transcripts.",
    private_data: { names: [], student_numbers: [], phones: [], emails: [] },
    details: { deadlines: [], fees: ["$13"], required_documents: [] },
    escalation_brief: {
      urgency: "normal",
      primary_office: "registrar",
      secondary_offices: [],
      details: { deadlines: [], fees: ["$13"], required_documents: [] },
      missing_info: [],
      reason: "Answered.",
      policy_links: [{ id: "transcripts", title: "Official transcripts", url: "https://example.edu/t", office: "registrar" }],
    },
    native_summary: null,
    review_status: "pending",
    override_decision: null,
    override_office: null,
    final_reply: null,
    created_at: null,
    updated_at: null,
    sender_history_count: 0,
    cached: false,
    ...overrides,
  };
}

function makeClient(overrides: Partial<CopilotApiClient> = {}): CopilotApiClient {
  return {
    mode: "http",
    health: vi.fn().mockResolvedValue({
      status: "ok",
      llm_provider: "ollama",
      pre_redaction_provider: "ollama",
      hybrid_privacy: true,
      policy_count: 10,
    }),
    analyzeEmail: vi.fn().mockImplementation(async (req) => makeRecord(req)),
    verifyDraft: vi.fn().mockResolvedValue({
      status: "supported",
      checks: [{ claim: "Ok.", status: "supported", matched_policies: [] }],
    }),
    askFollowup: vi.fn().mockResolvedValue({
      decision: "answered",
      answer: "Policy text.",
      policies: [],
      left_out: [],
    }),
    submitReview: vi.fn().mockImplementation(async (_id, req) =>
      makeRecord(makeEmail("Reviewed"), { review_status: req.review_status }),
    ),
    listEmails: vi.fn().mockResolvedValue({
      counts: { all: 0, needs_action: 0, refused: 0, answered: 0, cross_office: 0 },
      items: [],
    }),
    getEmailDetail: vi.fn(),
    analyzeBatch: vi.fn().mockResolvedValue({ processed: 0, cached: 0, records: [] }),
    exportHistory: vi.fn().mockResolvedValue([]),
    listPolicies: vi.fn().mockResolvedValue([]),
    createPolicy: vi.fn(),
    updatePolicy: vi.fn(),
    getPolicyGaps: vi.fn(),
    getHistorySummary: vi.fn(),
    runShadowReplay: vi.fn(),
    ...overrides,
  };
}

describe("useCopilot controller (AC-M2-03, 04, 07, 08, 09, 10, 11)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("loads a formatted draft and inserts or copies the same text", async () => {
    const adapter = new MockInboxAdapter(makeEmail("Fee"));
    const insert = vi.spyOn(adapter, "insertReplyDraft");
    const client = makeClient();
    const { result } = renderHook(() => useCopilot(adapter, client));
    await act(async () => { await Promise.resolve(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(650); });
    const expected = "Hi,\n\nReply for Fee.\n\nBest wishes,\nHusky Help Desk";
    expect(result.current.draftText).toBe(expected);
    await act(async () => { await result.current.insertDraft(); });
    expect(insert).toHaveBeenCalledWith(expected, emailClientKey(makeEmail("Fee")));

    insert.mockResolvedValue({ ok: false, method: "failed" });
    const writeText = vi.fn().mockResolvedValue(undefined);
    const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    try {
      await act(async () => { await result.current.insertDraft(); });
      expect(writeText).toHaveBeenCalledWith(expected);
    } finally {
      if (original) Object.defineProperty(navigator, "clipboard", original);
      else Reflect.deleteProperty(navigator, "clipboard");
    }
  });

  it("restores a staff final reply and local edits after returning to an email", async () => {
    const email = makeEmail("Fee");
    const adapter = new MockInboxAdapter(email);
    const client = makeClient({ analyzeEmail: vi.fn().mockImplementation(async req =>
      makeRecord(req, {
        final_reply: "Hello, my edited reply. Regards, Staff.",
        language: "Chinese",
        native_summary: { language: "Chinese", summary: "原文摘要", disclaimer: "English is binding." },
      })) });
    const editedDrafts = new Map<string, string>();
    const { result } = renderHook(() => useCopilot(adapter, client, 650, { editedDrafts }));
    await act(async () => { await Promise.resolve(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(650); });
    expect(result.current.draftText).toBe("Hello, my edited reply. Regards, Staff.");
    await act(async () => { await result.current.toggleDualLanguage(true); });
    await act(async () => { await result.current.insertDraft(); });
    expect(await adapter.readComposeDraft()).toBe("Hello, my edited reply. Regards, Staff.");
    act(() => result.current.setDraftText("A new edit."));
    await act(async () => { adapter.setActiveEmail(null); });
    await act(async () => { adapter.setActiveEmail(email); });
    await act(async () => { await vi.advanceTimersByTimeAsync(650); });
    expect(result.current.draftText).toBe("A new edit.");
    expect(result.current.draftDirty).toBe(true);
    await act(async () => { await result.current.toggleDualLanguage(true); });
    await act(async () => { await result.current.insertDraft(); });
    expect(await adapter.readComposeDraft()).toBe("A new edit.");
    act(() => result.current.resetDraft());
    expect(result.current.draftText).toBe("Hi,\n\nReply for Fee.\n\nBest wishes,\nHusky Help Desk");
  });

  it("keeps a newly selected email when the adapter finishes an older initial read", async () => {
    const adapter = new MockInboxAdapter(null);
    const selected = makeEmail("Current student inquiry");
    let finishInitialRead!: (value: ActiveEmail | null) => void;
    vi.spyOn(adapter, "readActiveEmail").mockImplementation(
      () => new Promise((resolve) => { finishInitialRead = resolve; }),
    );
    const client = makeClient();
    const { result } = renderHook(() => useCopilot(adapter, client));

    await act(async () => { adapter.setActiveEmail(selected); });
    await act(async () => { finishInitialRead(null); });
    expect(result.current.activeEmail).toEqual(selected);
  });

  it("debounces rapid email switches across 3 emails and only analyzes the final one (AC-M2-03)", async () => {
    const adapter = new MockInboxAdapter(makeEmail("First"));
    const client = makeClient();
    const { result } = renderHook(() => useCopilot(adapter, client));

    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(150);
      adapter.setActiveEmail(makeEmail("Second"));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(150);
      adapter.setActiveEmail(makeEmail("Third"));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(650);
    });

    expect(client.analyzeEmail).toHaveBeenCalledTimes(1);
    expect((client.analyzeEmail as ReturnType<typeof vi.fn>).mock.calls[0][0].subject).toBe("Third");
    expect(result.current.phase).toBe("ready");
    expect(result.current.record?.subject).toBe("Third");
  });

  it("aborts in-flight request when switching email mid-analysis (AC-M2-03)", async () => {
    const signals: AbortSignal[] = [];
    let resolveFirst!: (val: AnalyzeEmailResponse) => void;
    const analyzeEmail = vi.fn().mockImplementation((req, signal?: AbortSignal) => {
      if (signal) signals.push(signal);
      if (req.subject === "Slow") {
        return new Promise<AnalyzeEmailResponse>((resolve) => {
          resolveFirst = resolve;
        });
      }
      return Promise.resolve(makeRecord(req, { id: 2 }));
    });

    const adapter = new MockInboxAdapter(makeEmail("Slow"));
    const client = makeClient({ analyzeEmail });
    const { result } = renderHook(() => useCopilot(adapter, client));

    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(650);
    });
    expect(signals[0]?.aborted).toBe(false);

    await act(async () => {
      adapter.setActiveEmail(makeEmail("Fast"));
    });
    expect(signals[0]?.aborted).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(650);
    });
    expect(result.current.record?.subject).toBe("Fast");

    // Late resolution from stale request must be ignored.
    await act(async () => {
      resolveFirst(makeRecord(makeEmail("Slow"), { id: 1 }));
      await Promise.resolve();
    });
    expect(result.current.record?.subject).toBe("Fast");
  });

  it("respects paused auto-analyze and supports force_refresh re-analyze (AC-M2-04)", async () => {
    const adapter = new MockInboxAdapter(makeEmail("One"));
    const client = makeClient();
    const { result } = renderHook(() => useCopilot(adapter, client));

    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      result.current.setAutoAnalyze(false);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });
    expect(client.analyzeEmail).not.toHaveBeenCalled();
    expect(result.current.phase).toBe("waiting_manual");

    await act(async () => {
      await result.current.analyzeNow();
    });
    expect(client.analyzeEmail).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.reanalyze();
    });
    expect((client.analyzeEmail as ReturnType<typeof vi.fn>).mock.calls[1][0].force_refresh).toBe(true);
  });

  it("marks Pre-Send Check stale when the draft is edited afterward (AC-M2-07)", async () => {
    const adapter = new MockInboxAdapter(makeEmail("Fee"));
    const client = makeClient();
    const { result } = renderHook(() => useCopilot(adapter, client));

    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(650);
    });
    await act(async () => {
      await result.current.verifyCurrentDraft();
    });
    expect(result.current.preSendResult?.status).toBe("supported");
    expect(result.current.preSendStale).toBe(false);

    act(() => {
      result.current.setDraftText("Edited promise with wrong fee $0.");
    });
    expect(result.current.draftDirty).toBe(true);
    expect(result.current.preSendStale).toBe(true);
  });

  it("loads native summary on EN + Native toggle and inserts combined text (AC-M2-08)", async () => {
    const onInsert = vi.fn();
    const chineseEmail = makeEmail("FAFSA申请");
    const analyzeEmail = vi
      .fn()
      .mockResolvedValueOnce(makeRecord(chineseEmail, { language: "Chinese", native_summary: null }))
      .mockResolvedValueOnce(
        makeRecord(chineseEmail, {
          language: "Chinese",
          cached: true,
          native_summary: {
            language: "Chinese",
            summary: "请在2027年2月1日前申请。",
            disclaimer: "Official English policy text is binding.",
          },
        }),
      );
    const adapter = new MockInboxAdapter(chineseEmail, onInsert);
    const client = makeClient({ analyzeEmail });
    const { result } = renderHook(() => useCopilot(adapter, client));

    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(650);
    });
    await act(async () => {
      await result.current.toggleDualLanguage(true);
    });
    expect(analyzeEmail.mock.calls[1][0].include_native_summary).toBe(true);

    await act(async () => {
      await result.current.insertDraft();
    });
    const inserted = onInsert.mock.calls[0][0] as string;
    expect(inserted).toContain("Reply for FAFSA申请.");
    expect(inserted).toContain("请在2027年2月1日前申请。");
    expect(inserted).toContain("Official English policy text is binding.");
  });

  it.each(["before", "during", "after"] as const)(
    "inserts English only when staff edit %s a summary request (AC-M2-14)",
    async (timing) => {
      const email = makeEmail("FAFSA申请");
      const initial = makeRecord(email, { language: "Chinese", reply: "Apply by February 1." });
      let resolve!: (record: AnalyzeEmailResponse) => void;
      const pending = new Promise<AnalyzeEmailResponse>((done) => { resolve = done; });
      const analyzeEmail = vi.fn().mockResolvedValueOnce(initial).mockReturnValue(pending);
      const adapter = new MockInboxAdapter(email);
      const client = makeClient({ analyzeEmail });
      const { result } = renderHook(() => useCopilot(adapter, client));
      await act(async () => { await Promise.resolve(); });
      await act(async () => { await vi.advanceTimersByTimeAsync(650); });

      const corrected = "Apply by February 8.";
      const edit = () => act(() => result.current.setDraftText(corrected));
      if (timing === "before") edit();
      let request!: Promise<void>;
      act(() => { request = result.current.toggleDualLanguage(true); });
      if (timing === "during") edit();
      await act(async () => {
        resolve({
          ...initial,
          native_summary: { language: "Chinese", summary: "请在2月1日前申请。", disclaimer: "English is binding." },
        });
        await request;
      });
      if (timing === "after") edit();
      await act(async () => { await result.current.insertDraft(); });
      expect(await adapter.readComposeDraft()).toBe(corrected);
      if (timing === "before") expect(analyzeEmail).toHaveBeenCalledTimes(1);
      else {
        act(() => result.current.resetDraft());
        await act(async () => { await result.current.insertDraft(); });
        expect(await adapter.readComposeDraft()).toContain("请在2月1日前申请。");
      }
    },
  );

  it("does not carry an older summary into a refreshed reply for the same email", async () => {
    const email = makeEmail("FAFSA申请");
    const initial = makeRecord(email, {
      language: "Chinese", reply: "Apply by February 1.",
      native_summary: { language: "Chinese", summary: "请在2月1日前申请。", disclaimer: "English is binding." },
    });
    const adapter = new MockInboxAdapter(email);
    const client = makeClient();
    const { result, rerender } = renderHook(
      (hydratedRecord) => useCopilot(adapter, client, 650, { hydratedRecord }),
      { initialProps: initial },
    );
    await act(async () => { await Promise.resolve(); });
    await act(async () => { await result.current.toggleDualLanguage(true); });
    rerender({ ...initial, reply: "Apply by February 8.", native_summary: null, updated_at: "2026-12-10" });
    act(() => result.current.resetDraft());
    await act(async () => { await result.current.insertDraft(); });
    expect(await adapter.readComposeDraft()).toBe("Hi,\n\nApply by February 8.\n\nBest wishes,\nHusky Help Desk");
  });

  it("scopes follow-up threads per active email (AC-M2-09) and handles offline errors (AC-M2-11)", async () => {
    const first = makeEmail("Email A");
    const second = makeEmail("Email B");
    const adapter = new MockInboxAdapter(first);
    const client = makeClient();
    const { result } = renderHook(() => useCopilot(adapter, client));

    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(650);
    });
    await act(async () => {
      await result.current.sendFollowup("What about OPT?");
    });
    expect(result.current.followupMessages).toHaveLength(2);

    await act(async () => {
      adapter.setActiveEmail(second);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(650);
    });
    expect(result.current.followupMessages).toHaveLength(0);

    // Offline failure captures structured network error.
    const offlineClient = makeClient({
      analyzeEmail: vi
        .fn()
        .mockRejectedValue(new ApiClientError("Offline", { isNetworkError: true })),
    });
    const offlineHook = renderHook(() => useCopilot(new MockInboxAdapter(first), offlineClient));
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(650);
    });
    expect(offlineHook.result.current.phase).toBe("error");
    expect(offlineHook.result.current.error?.isNetworkError).toBe(true);
  });

  it("marks Pre-Send Check stale when draft changes mid-flight and ignores late responses after switch", async () => {
    let resolveVerify!: (val: { status: "supported"; checks: [] }) => void;
    let resolveReview!: (val: AnalyzeEmailResponse) => void;
    const first = makeEmail("Alpha");
    const second = makeEmail("Beta");
    const adapter = new MockInboxAdapter(first);
    const client = makeClient({
      analyzeEmail: vi.fn().mockImplementation(async (req) =>
        makeRecord(req, { id: req.subject === "Alpha" ? 1 : 2 }),
      ),
      verifyDraft: vi.fn().mockImplementation(
        () => new Promise((resolve) => { resolveVerify = resolve; }),
      ),
      submitReview: vi.fn().mockImplementation(
        () => new Promise((resolve) => { resolveReview = resolve; }),
      ),
    });
    const { result } = renderHook(() => useCopilot(adapter, client));

    await act(async () => { await Promise.resolve(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(650); });

    // Start verify, edit draft while request is in flight, then resolve -> must be stale!
    let verifyPromise!: Promise<unknown>;
    act(() => {
      verifyPromise = result.current.verifyCurrentDraft();
      result.current.setDraftText("Changed while checking.");
    });
    await act(async () => {
      resolveVerify({ status: "supported", checks: [] });
      await verifyPromise;
    });
    expect(result.current.preSendStale).toBe(true);

    // Start review on record 1, switch to record 2, then resolve record 1 -> must NOT overwrite record 2!
    let reviewPromise!: Promise<unknown>;
    act(() => {
      reviewPromise = result.current.submitReview({ review_status: "flagged" });
    });
    await act(async () => { adapter.setActiveEmail(second); });
    await act(async () => { await vi.advanceTimersByTimeAsync(650); });
    expect(result.current.record?.id).toBe(2);

    await act(async () => {
      resolveReview(makeRecord(first, { id: 1, review_status: "flagged" }));
      await reviewPromise;
    });
    expect(result.current.record?.id).toBe(2);
    expect(result.current.record?.review_status).toBe("pending");
  });
});
