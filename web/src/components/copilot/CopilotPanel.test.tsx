import { useEffect, useState } from "react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiClientError, type CopilotApiClient } from "../../adapters/api/types";
import { MockInboxAdapter } from "../../adapters/mail/mock";
import type { ActiveEmail, AnalyzeEmailResponse } from "../../types/domain";
import { CopilotPanel } from "./CopilotPanel";

const CROSS_OFFICE_EMAIL: ActiveEmail = {
  time: "2026-12-07 09:42",
  email_id: "maya.chen@example.com",
  subject: "Late drop below full-time",
  body: "I am Maya Chen. Phone 206-555-0148. Can I drop below full-time as F-1?",
};

const HUMAN_RECORD: AnalyzeEmailResponse = {
  id: 42,
  email_key: "k42",
  fingerprint: "fp42",
  policy_version: 1,
  ...CROSS_OFFICE_EMAIL,
  redacted_text: "I am [NAME]. Phone [PHONE]. Can I drop below full-time as F-1?",
  language: "English",
  office: "registrar",
  decision: "human",
  reply: "Thank you for reaching out. In the Late Course Drop Period, a $20 fee is charged.",
  policy: { title: "Winter 2027 course drops", url: "https://uw.edu/drops" },
  policies: [
    { title: "Winter 2027 course drops", url: "https://uw.edu/drops" },
    { title: "Enrolling less than full-time (F-1)", url: "https://iss.uw.edu/rcl" },
  ],
  left_out: [],
  staff_note: "Cross-office fee waiver and F-1 reduced load request.",
  private_data: {
    names: ["Maya Chen"],
    student_numbers: [],
    phones: ["206-555-0148"],
    emails: [],
  },
  details: { deadlines: ["January 10, 2027"], fees: ["$20"], required_documents: [] },
  escalation_brief: {
    urgency: "high",
    primary_office: "registrar",
    secondary_offices: ["international_student"],
    details: { deadlines: ["January 10, 2027"], fees: ["$20"], required_documents: [] },
    missing_info: ["UW student number (7-digit ID)", "Course code (e.g., CSE 142)"],
    reason: "Cross-office fee waiver and F-1 reduced load request.",
    policy_links: [
      { id: "winter_drops", title: "Winter 2027 course drops", url: "https://uw.edu/drops", office: "registrar" },
      { id: "reduced_load", title: "Enrolling less than full-time (F-1)", url: "https://iss.uw.edu/rcl", office: "international_student" },
    ],
  },
  native_summary: null,
  review_status: "pending",
  override_decision: null,
  override_office: null,
  final_reply: null,
  created_at: null,
  updated_at: null,
  sender_history_count: 3,
  cached: true,
};

function makeClient(overrides: Partial<CopilotApiClient> = {}): CopilotApiClient {
  return {
    mode: "http",
    health: vi.fn(),
    analyzeEmail: vi.fn().mockResolvedValue(HUMAN_RECORD),
    verifyDraft: vi.fn().mockResolvedValue({
      status: "needs_review",
      checks: [
        {
          claim: "In the Late Course Drop Period, a $20 fee is charged.",
          status: "supported",
          matched_policies: [{ id: "winter_drops", title: "Winter 2027 course drops", url: "https://uw.edu/drops" }],
        },
        {
          claim: "We waive this fee automatically.",
          status: "unsupported",
          matched_policies: [],
        },
      ],
    }),
    askFollowup: vi.fn().mockResolvedValue({
      decision: "answered",
      answer: "F-1 students must get ISS authorization first.",
      policies: [{ id: "reduced_load", title: "Enrolling less than full-time (F-1)", url: "https://iss.uw.edu/rcl" }],
      left_out: [],
    }),
    submitReview: vi.fn().mockResolvedValue({
      ...HUMAN_RECORD,
      review_status: "flagged",
      override_office: "international_student",
    }),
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

describe("CopilotPanel (AC-M2-05..12)", () => {
  it("shows who the editable reply is for and allows insertion without verification", async () => {
    const user = userEvent.setup();
    const adapter = new MockInboxAdapter(CROSS_OFFICE_EMAIL);
    const client = makeClient();
    render(<CopilotPanel hasReadingPane compactHeader mailAdapter={adapter}
      apiClient={client} debounceMs={10} theme="light" onToggleTheme={vi.fn()} />);
    const draft = await screen.findByRole("textbox", { name: "Reply draft" });
    expect(screen.getByRole("group", { name: "Reply recipient" })).toHaveTextContent("To: maya.chen@example.com");
    expect(screen.queryByRole("group", { name: "Draft view mode" })).toBeNull();
    expect(screen.getByRole("status", { name: "Draft verification status" })).toHaveTextContent("Not verified");
    await user.clear(draft);
    await user.paste("My manually edited reply.");
    await user.click(screen.getByRole("button", { name: "Insert into Outlook" }));
    expect(await adapter.readComposeDraft()).toBe("My manually edited reply.");
    expect(await screen.findByText(/Inserted into Reply composer/)).toBeInTheDocument();
    expect(client.verifyDraft).not.toHaveBeenCalled();
    expect(screen.getByRole("status", { name: "Draft verification status" })).toHaveTextContent("Not verified");
  });

  it("reports a clipboard fallback without claiming the bilingual reply was inserted", async ({ onTestFinished }) => {
    // Motion restores the scroll position after expanding the summary. jsdom has no scrollTo.
    const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    onTestFinished(() => scroll.mockRestore());
    const user = userEvent.setup();
    const adapter = new MockInboxAdapter(CROSS_OFFICE_EMAIL);
    adapter.setComposerState({ open: false });
    const record = {
      ...HUMAN_RECORD, language: "Chinese",
      native_summary: { language: "Chinese", summary: "退课费为20美元。", disclaimer: "English text is binding." },
    };
    render(<CopilotPanel mailAdapter={adapter}
      apiClient={makeClient({ analyzeEmail: vi.fn().mockResolvedValue(record) })}
      debounceMs={10} theme="light" onToggleTheme={vi.fn()} />);
    await user.click(await screen.findByRole("button", { name: "EN + Chinese" }));
    const insert = screen.getByRole("button", { name: "Insert into Outlook" });
    await user.click(insert);
    expect(await screen.findByText(/copied draft to clipboard/i)).toBeInTheDocument();
    expect(insert).not.toHaveTextContent("Inserted");
    expect(await navigator.clipboard.readText()).toBe(
      `Hi,\n\n${HUMAN_RECORD.reply}\n\n---\nChinese Summary (English text is binding.):\n退课费为20美元。\n\nBest wishes,\nHusky Help Desk`,
    );
    const draft = screen.getByRole("textbox", { name: "Reply draft" });
    await user.clear(draft);
    await user.paste("Please confirm the fee with staff.");
    expect(screen.queryByText("退课费为20美元。")).toBeNull();
    expect(screen.getByText(/Only the English draft will be inserted/)).toBeVisible();
    await user.click(insert);
    expect(await navigator.clipboard.readText()).toBe("Please confirm the fee with staff.");
  });

  it("shows the incoming summary and exact request excerpts in the side panel, hiding excerpts in redacted mode", async () => {
    const user = userEvent.setup();
    const ask = "Can I drop below full-time as F-1?";
    const summary = "The student asks about reducing their enrollment.";
    const record = { ...HUMAN_RECORD, intake: { summary, request_highlights: [ask, "Made-up text"] } };
    const adapter = new MockInboxAdapter(CROSS_OFFICE_EMAIL);
    const next = { ...CROSS_OFFICE_EMAIL, subject: "Just an update", body: "The document arrived." };
    const analyzeEmail = vi.fn().mockResolvedValueOnce(record).mockResolvedValueOnce({
      ...HUMAN_RECORD, ...next, intake: null,
    });
    render(
      <CopilotPanel
        mailAdapter={adapter}
        apiClient={makeClient({ analyzeEmail })}
        debounceMs={10}
        theme="light"
        onToggleTheme={vi.fn()}
      />,
    );
    expect(await screen.findByText(summary)).toBeVisible();
    expect(screen.getByRole("mark")).toHaveTextContent(ask);
    expect(screen.queryByText("Made-up text")).toBeNull();
    await user.click(screen.getByRole("button", { name: /Insert into Outlook/i }));
    expect(await adapter.readComposeDraft()).toBe(
      `Hi,\n\n${HUMAN_RECORD.reply}\n\nBest wishes,\nHusky Help Desk`,
    );
    await user.click(screen.getByRole("button", { name: /2 hidden/ }));
    expect(screen.queryByRole("mark")).toBeNull();
    expect(screen.getByText(summary)).toBeVisible();
    act(() => adapter.setActiveEmail(next));
    expect(await screen.findByText("Summary unavailable for this message.")).toBeVisible();
    expect(screen.queryByText(summary)).toBeNull();
    expect(screen.queryByRole("mark")).toBeNull();
  });

  it("shows one human-review line and keeps policy details in the draft drawer (AC-M2-05, AC-M2-06)", async () => {
    const user = userEvent.setup();
    const adapter = new MockInboxAdapter(CROSS_OFFICE_EMAIL);
    const client = makeClient();
    render(
      <CopilotPanel
        mailAdapter={adapter}
        apiClient={client}
        debounceMs={10}
        theme="light"
        onToggleTheme={vi.fn()}
      />,
    );

    const line = await screen.findByRole("status", { name: "Triage" });
    expect(within(line).getByText("Needs Staff")).toBeVisible();
    expect(within(line).getByRole("group", { name: "Offices" })).toBeVisible();
    expect(within(line).getByText("Registrar", { exact: true })).toBeVisible();
    expect(within(line).getByText("ISS (International)", { exact: true })).toBeVisible();
    expect(line).toHaveTextContent("High priority");
    expect(screen.getByText("2 hidden")).toBeInTheDocument();
    expect(screen.getByText("3 prior")).toBeInTheDocument();
    expect(screen.queryByText(/Escalation Brief|Missing info|7-digit ID/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Add to draft" })).toBeNull();
    expect(screen.queryByLabelText("Extracted policy details")).toBeNull();
    await user.click(screen.getByRole("button", { name: /Dates & fees/ }));
    expect(screen.getByLabelText("Extracted policy details")).toHaveTextContent("January 10, 2027 · $20");
  });

  it("keeps the triage line and email summary in the reading pane when the assistant is docked", async () => {
    render(<CopilotPanel hasReadingPane compactHeader mailAdapter={new MockInboxAdapter(CROSS_OFFICE_EMAIL)}
      apiClient={makeClient()} debounceMs={10} theme="light" onToggleTheme={vi.fn()} />);
    expect(await screen.findByRole("textbox", { name: /Reply draft/i })).toBeInTheDocument();
    expect(screen.queryByText("Needs Staff")).toBeNull();
    expect(screen.queryByText("Grounded in UW Policy")).toBeNull();
    expect(screen.queryByRole("region", { name: "Email summary" })).toBeNull();
    expect(screen.getByRole("button", { name: /Official policy sources/ })).toBeInTheDocument();
  });

  it("runs a fresh analysis from Context in Mail and from the header in standalone Outlook", async () => {
    const user = userEvent.setup();
    const client = makeClient();
    const shared = { mailAdapter: new MockInboxAdapter(CROSS_OFFICE_EMAIL), apiClient: client,
      debounceMs: 10, theme: "light" as const, onToggleTheme: vi.fn() };
    const panel = render(<CopilotPanel {...shared} hasReadingPane compactHeader contextPanel={<p>Review history</p>} />);
    const reanalyze = { name: "Re-analyze email" };
    const context = await screen.findByRole("tab", { name: "Context" });
    expect(screen.queryByRole("button", reanalyze)).toBeNull();
    await user.click(context);
    await user.click(screen.getByRole("button", reanalyze));
    const request = expect.objectContaining({ ...CROSS_OFFICE_EMAIL, force_refresh: true });
    await waitFor(() => expect(client.analyzeEmail).toHaveBeenLastCalledWith(request, expect.any(AbortSignal)));

    panel.unmount();
    vi.mocked(client.analyzeEmail).mockClear();
    render(<CopilotPanel {...shared} />);
    await screen.findByRole("tab", { name: "Draft" });
    await user.click(screen.getByRole("button", reanalyze));
    await waitFor(() => expect(client.analyzeEmail).toHaveBeenLastCalledWith(request, expect.any(AbortSignal)));
  });

  it("identifies a blocked private-data request once and offers the refusal controls", async () => {
    const record = {...HUMAN_RECORD, decision: "refused" as const, reply: "I cannot share another student's information."};
    render(<CopilotPanel mailAdapter={new MockInboxAdapter(CROSS_OFFICE_EMAIL)}
      apiClient={makeClient({ analyzeEmail: vi.fn().mockResolvedValue(record) })}
      debounceMs={10} theme="light" onToggleTheme={vi.fn()} />);
    await screen.findByRole("button", { name: "Insert Refusal" });
    expect(await screen.findByRole("status", { name: "Triage" })).toHaveTextContent(/Private-data request blocked/);
    expect(screen.getAllByText(/Private-data request blocked/)).toHaveLength(1);
    expect(screen.queryByText("Registrar")).toBeNull();
    expect(screen.getByRole("button", { name: "Dismiss" })).toBeInTheDocument();
  });

  it("shows the draft when decision is answered (AC-M2-06)", async () => {
    const adapter = new MockInboxAdapter(CROSS_OFFICE_EMAIL);
    const answeredRecord: AnalyzeEmailResponse = {
      ...HUMAN_RECORD,
      decision: "answered",
      escalation_brief: { ...HUMAN_RECORD.escalation_brief, missing_info: [], secondary_offices: [] },
    };
    render(
      <CopilotPanel
        mailAdapter={adapter}
        apiClient={makeClient({ analyzeEmail: vi.fn().mockResolvedValue(answeredRecord) })}
        debounceMs={10}
        theme="light"
        onToggleTheme={vi.fn()}
      />,
    );

    expect(await screen.findByText("Auto-Draft")).toBeInTheDocument();
    expect(screen.queryByText(/Escalation Brief/i)).not.toBeInTheDocument();
  });

  it("runs Pre-Send Check, shows policy links, and flags stale after edit (AC-M2-07)", async () => {
    const user = userEvent.setup();
    const adapter = new MockInboxAdapter(CROSS_OFFICE_EMAIL);
    const client = makeClient();
    render(
      <CopilotPanel
        mailAdapter={adapter}
        apiClient={client}
        debounceMs={10}
        theme="light"
        onToggleTheme={vi.fn()}
      />,
    );

    await screen.findByText("Needs Staff");
    expect(screen.queryByRole("button", { name: "Review results" })).toBeNull();
    const initialDraft = screen.getByRole("textbox", { name: "Reply draft" });
    await user.clear(initialDraft);
    await user.paste("In the Late Course Drop Period, a $20 fee is charged. We waive this fee automatically.");
    await user.click(screen.getByRole("button", { name: /Verify Draft/i }));

    // Single-canvas Proof view renders flagged sentence and policy link without duplicating the textarea.
    expect(await screen.findByText("We waive this fee automatically.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Copy draft" })).toBeNull();
    expect(screen.getByRole("button", { name: "Review results" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "We waive this fee automatically." }));
    await user.click(screen.getByRole("button", { name: "Keep" }));
    expect(screen.getByText("1 sentence needs review")).toBeVisible();
    expect(screen.queryByText("All sentences supported")).toBeNull();
    expect(screen.getByRole("status", { name: "Draft verification status" })).toHaveTextContent("Needs review");
    expect(screen.getByRole("link", { name: /Winter 2027 course drops/i })).toHaveAttribute(
      "href",
      "https://uw.edu/drops",
    );

    // Switch back to Edit mode on the same canvas, edit text, and verify staleness cue.
    await user.click(screen.getByRole("button", { name: /^Edit$/i }));
    const textarea = screen.getByLabelText(/Reply draft/i);
    await user.type(textarea, " Extra unverified line.");
    expect(screen.getByText(/Edited since check/i)).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Draft verification status" })).toHaveTextContent("Verification out of date");
    await user.click(screen.getByRole("button", { name: "Review results" }));
    expect(screen.getByText("Previous check · no longer current")).toBeVisible();
    expect(screen.queryByText("All sentences supported")).toBeNull();
  });

  it("submits policy-grounded follow-up and staff review override (AC-M2-09, AC-M2-10)", async () => {
    const user = userEvent.setup();
    const adapter = new MockInboxAdapter(CROSS_OFFICE_EMAIL);
    const client = makeClient();
    render(
      <CopilotPanel
        mailAdapter={adapter}
        apiClient={client}
        debounceMs={10}
        theme="light"
        onToggleTheme={vi.fn()}
      />,
    );

    await screen.findByText("Needs Staff");

    // Review override popover
    await user.click(screen.getByRole("button", { name: /^Review$/i }));
    await user.selectOptions(screen.getByLabelText(/Review status/i), "flagged");
    await user.type(screen.getByLabelText(/Review note/i), "Route to ISS");
    await user.click(screen.getByRole("button", { name: /Save review/i }));

    await waitFor(() => {
      expect(client.submitReview).toHaveBeenCalledWith(
        42,
        expect.objectContaining({ review_status: "flagged", note: "Route to ISS" }),
      );
    });
    const line = screen.getByRole("status", { name: "Triage" });
    expect(line).toHaveTextContent("ISS (International)");
    expect(line).not.toHaveTextContent(/Registrar|ISS \(International\).*ISS/);

    // Switch to Ask Policy tab
    await user.click(screen.getByRole("tab", { name: /Ask Policy/i }));
    await user.type(screen.getByPlaceholderText(/Ask about UW policy/i), "Does she need ISS approval?{enter}");

    expect(await screen.findByText(/F-1 students must get ISS authorization first/i)).toBeInTheDocument();
  });

  it("shows offline recovery card with Demo Mode CTA when backend is unreachable (AC-M2-11)", async () => {
    const user = userEvent.setup();
    const onSwitchDemo = vi.fn();
    const adapter = new MockInboxAdapter(CROSS_OFFICE_EMAIL);
    const offlineClient = makeClient({
      analyzeEmail: vi
        .fn()
        .mockRejectedValue(new ApiClientError("Cannot reach API", { isNetworkError: true })),
    });
    render(
      <CopilotPanel
        mailAdapter={adapter}
        apiClient={offlineClient}
        debounceMs={10}
        theme="light"
        onToggleTheme={vi.fn()}
        onSwitchToDemo={onSwitchDemo}
      />,
    );

    expect(await screen.findByText(/Local backend offline/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Switch to Demo Mode/i }));
    expect(onSwitchDemo).toHaveBeenCalledTimes(1);
  });

  it("blocks unsafe javascript: policy URLs, closes ReviewPopover on switch, and toggles data-theme (AC-M2-12)", async () => {
    const user = userEvent.setup();
    const adapter = new MockInboxAdapter(CROSS_OFFICE_EMAIL);
    const unsafeRecord: AnalyzeEmailResponse = {
      ...HUMAN_RECORD,
      escalation_brief: {
        ...HUMAN_RECORD.escalation_brief,
        policy_links: [
          { id: "bad", title: "Malicious Policy", url: "javascript:alert(1)", office: "registrar" },
        ],
      },
    };
    const client = makeClient({ analyzeEmail: vi.fn().mockResolvedValue(unsafeRecord) });
    function ThemedHarness() {
      const [theme, setTheme] = useState<"light" | "dark">("light");
      useEffect(() => {
        document.documentElement.dataset.theme = theme;
      }, [theme]);
      return (
        <CopilotPanel
          mailAdapter={adapter}
          apiClient={client}
          debounceMs={10}
          theme={theme}
          onToggleTheme={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
        />
      );
    }

    render(<ThemedHarness />);
    await screen.findByText("Needs Staff");

    // Theme toggles root data-theme cleanly.
    expect(document.documentElement.dataset.theme).toBe("light");
    await user.click(screen.getByRole("button", { name: /Toggle color theme/i }));
    expect(document.documentElement.dataset.theme).toBe("dark");

    // Unsafe policy URL is rendered as plain text, not an anchor tag.
    await user.click(screen.getByRole("button", { name: /Official policy sources/i }));
    expect(await screen.findByText("Malicious Policy")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Malicious Policy" })).not.toBeInTheDocument();

    // Review popover closes automatically when switching emails.
    await user.click(screen.getByRole("button", { name: /^Review$/i }));
    expect(screen.getByRole("dialog", { name: /Flag or override triage/i })).toBeInTheDocument();
    act(() => {
      adapter.setActiveEmail({ ...CROSS_OFFICE_EMAIL, subject: "Next email" });
    });
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: /Flag or override triage/i })).not.toBeInTheDocument();
    });
  });
});
