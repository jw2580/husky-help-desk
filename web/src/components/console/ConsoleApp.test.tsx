import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DemoFixtureClient } from "../../adapters/api/demo";
import { AppShell } from "./AppShell";
import { PrivacyXrayBody } from "./PrivacyXrayBody";

describe("M3 Web Console (AC-M3-05..08)", () => {
  it("summarizes the selected email and marks its exact original requests only in the original view", async () => {
    const user = userEvent.setup();
    const client = new DemoFixtureClient();
    const getDetail = client.getEmailDetail.bind(client);
    const questions = ["¿Cuánto cuesta?", "¿Dónde se recoge?"];
    const body = `Hola, soy Alex Rivera.\n${questions[0]}\n${questions[1]}\nGracias <b>🙂</b>.`;
    const summary = "The student asks about the price and pickup location.";
    vi.spyOn(client, "getEmailDetail").mockImplementation(async (id) => ({
      ...await getDetail(id),
      body,
      private_data: { names: ["Alex Rivera"], student_numbers: [], phones: [], emails: [] },
      redacted_text: "How much does it cost? Where do I pick it up?",
      intake: { summary, request_highlights: [...questions, "unsupported text", questions[0]] },
    }));
    render(<AppShell clientOverride={client} initialView="inbox" />);

    expect(await screen.findByText(summary)).toBeVisible();
    const marks = screen.getAllByRole("mark");
    expect(marks.map((mark) => mark.textContent)).toEqual(questions);
    expect(marks[0].parentElement?.textContent).toBe(body);
    expect(screen.queryByText("unsupported text")).toBeNull();
    await user.click(screen.getByRole("button", { name: /Redacted view/i }));
    expect(screen.queryByRole("mark")).toBeNull();
    expect(screen.getByLabelText("Redacted email view")).not.toHaveTextContent(/Alex Rivera|¿Cuánto/);
    expect(screen.getByText(summary)).toBeVisible();
  });

  it("keeps informational and legacy emails readable after switching messages", async () => {
    const user = userEvent.setup();
    const client = new DemoFixtureClient();
    const getDetail = client.getEmailDetail.bind(client);
    const update = "I received my transcript this morning.";
    const summary = "The student confirms receiving their transcript.";
    vi.spyOn(client, "getEmailDetail").mockImplementation(async (id) => {
      const record = await getDetail(id);
      return record.subject.startsWith("Late drop")
        ? { ...record, body: update, intake: { summary, request_highlights: [] } }
        : { ...record, body: "Thank you for your help.", intake: null };
    });
    render(<AppShell clientOverride={client} initialView="inbox" />);
    expect(await screen.findByText(summary)).toBeVisible();
    expect(screen.getByText(update)).toBeVisible();
    expect(screen.queryByRole("mark")).toBeNull();
    const rows = within(screen.getByRole("listbox", { name: /Inbox messages/i })).getAllByRole("option");
    await user.click(rows[1]);
    expect(await screen.findByText("Thank you for your help.")).toBeVisible();
    expect(screen.getByText("Summary unavailable for this message.")).toBeVisible();
    expect(screen.queryByText(summary)).toBeNull();
    expect(screen.queryByRole("mark")).toBeNull();
  });

  it("shows only the processed text in Redacted view when translation drops an identifier or analysis fails", () => {
    const props = {
      body: "Me llamo Alex Rivera. Mi número de estudiante es 7654321. ¿Cuánto cuesta?",
      privateData: { names: [], student_numbers: [], phones: [], emails: [] },
      redacted: true,
    };
    const { rerender } = render(<PrivacyXrayBody {...props} redactedText="How much does it cost?" />);
    const pane = screen.getByLabelText("Redacted email view");
    expect(pane).toHaveTextContent("How much does it cost?");
    expect(pane).not.toHaveTextContent(/Alex Rivera|7654321/);

    rerender(<PrivacyXrayBody {...props} redactedText="" />);
    expect(pane).toHaveTextContent(/unavailable/i);
    expect(pane).not.toHaveTextContent(/Alex Rivera|7654321/);
  });

  it("renders SplitInboxView counts, filters queues, handles J/K/E shortcuts, shows timeline & review log, and imports batch JSON (AC-M3-05)", async () => {
    const user = userEvent.setup();
    const client = new DemoFixtureClient();
    const submitSpy = vi.spyOn(client, "submitReview");
    const batchSpy = vi.spyOn(client, "analyzeBatch");

    render(<AppShell clientOverride={client} initialView="inbox" />);

    // Split queue tabs render live counts once loaded.
    const needsActionTab = await screen.findByRole("tab", { name: /Needs Action/i });
    expect(needsActionTab.textContent).toMatch(/\d+/);
    expect(screen.getByRole("tab", { name: /Security Refused/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Auto-Handled/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Cross-Office/i })).toBeInTheDocument();

    const listbox = screen.getByRole("listbox", { name: /Inbox messages/i });
    const rows = await within(listbox).findAllByRole("option");
    expect(rows.length).toBeGreaterThanOrEqual(3);
    expect(rows[0]).toHaveAttribute("aria-selected", "true");

    // Keyboard J selects second email, K returns to first, E approves selected email.
    await user.keyboard("j");
    await waitFor(() => {
      expect(within(listbox).getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true");
    });
    await user.keyboard("k");
    await waitFor(() => {
      expect(within(listbox).getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");
    });
    await user.keyboard("e");
    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith(
        expect.any(Number),
        expect.objectContaining({ review_status: "approved" }),
      );
    });

    // Open Context tab (sole home of Review History & Sender Timeline) to verify immutable review action.
    await user.click(screen.getByRole("tab", { name: /Context/i }));
    await waitFor(() => {
      expect(screen.getByText(/Approved via keyboard shortcut/i)).toBeInTheDocument();
    });

    // Batch JSON import via More menu adds another email from Maya Chen, populating Sender Timeline.
    await user.click(screen.getByRole("button", { name: /More mail actions/i }));
    await user.click(screen.getByRole("menuitem", { name: /Import JSON batch/i }));
    const dialog = screen.getByRole("dialog", { name: /Import batch emails/i });
    const textarea = within(dialog).getByLabelText(/Email batch JSON/i);
    const payload = JSON.stringify([
      {
        time: "2026-12-08 14:15",
        email_id: "maya.chen@example.com",
        subject: "Second F-1 enrollment question",
        body: "Following up on my Winter 2027 course load.",
      },
    ]);
    await user.click(textarea);
    await user.paste(payload);
    await user.click(within(dialog).getByRole("button", { name: /Run batch import/i }));

    await waitFor(() => {
      expect(batchSpy).toHaveBeenCalledTimes(1);
    });
    const timeline = await screen.findByLabelText(/Sender Timeline/i);
    await waitFor(() => {
      expect(timeline.textContent).toContain("Late drop below full-time");
    });

    // Switching queue tab to Security Refused filters list.
    await user.click(screen.getByRole("tab", { name: /Security Refused/i }));
    await waitFor(() => {
      const filteredRows = within(listbox).getAllByRole("option");
      expect(filteredRows.length).toBeGreaterThanOrEqual(1);
      expect(filteredRows.length).toBeLessThan(rows.length);
    });
  });

  it("flows from Policy Gap card -> Shadow Replay lift & regressions -> Publish Policy (AC-M3-06)", async () => {
    const user = userEvent.setup();
    const client = new DemoFixtureClient();
    // Add an IT Duo gap email so clustering & live replay lift are guaranteed.
    await client.analyzeEmail({
      time: "2026-12-08 10:00",
      email_id: "pat@example.com",
      subject: "Duo new phone setup",
      body: "How do I activate Duo Mobile on my new phone?",
    });
    const createSpy = vi.spyOn(client, "createPolicy");
    const updateSpy = vi.spyOn(client, "updatePolicy");

    render(<AppShell clientOverride={client} initialView="gaps" />);

    const gapBtn = await screen.findByRole("button", { name: /duo/i });
    await user.click(gapBtn);

    const idInput = screen.getByLabelText(/Policy ID/i) as HTMLInputElement;
    expect(idInput.value).toMatch(/it_duo/i);

    const textArea = screen.getByLabelText(/Policy text/i);
    await user.clear(textArea);
    await user.type(
      textArea,
      "Students with a new phone can activate Duo Mobile setup through Identity.UW device enrollment.",
    );

    await user.click(screen.getByRole("button", { name: /Run Shadow Replay/i }));

    const report = await screen.findByLabelText(/Shadow Replay results/i);
    expect(report.textContent).toMatch(/Before/i);
    expect(report.textContent).toMatch(/\+1/);

    // Publish creates the new policy.
    await user.click(screen.getByRole("button", { name: /Publish Policy/i }));
    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(1);
    });

    // Publishing again with same existing ID switches to updatePolicy.
    await user.click(screen.getByRole("button", { name: /Update Policy/i }));
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(idInput.value, expect.any(Object));
    });

    // Regression banner renders when shadow replay returns regression_ids.
    vi.spyOn(client, "runShadowReplay").mockResolvedValueOnce({
      proposed_policy_id: idInput.value,
      replayed_count: 2,
      before_answered: 1,
      after_answered: 0,
      net_lift: -1,
      before_rate: 0.5,
      after_rate: 0,
      newly_answered_ids: [],
      regression_ids: [1],
      results: [
        {
          id: 1,
          subject: "Transcript fee",
          email_id: "a@example.com",
          before_decision: "answered",
          after_decision: "human",
          before_office: "registrar",
          after_office: "registrar",
          change: "regressed",
          before_reply: "Costs $13.",
          after_reply: "Staff will help.",
          error: null,
        },
      ],
    });
    await user.click(screen.getByRole("button", { name: /Run Shadow Replay/i }));
    expect(await screen.findByText(/1 regression detected/i)).toBeInTheDocument();
  });

  it("opens CommandPalette with Ctrl+K, filters commands, navigates with arrows, executes on Enter, and closes on Escape (AC-M3-07)", async () => {
    const user = userEvent.setup();
    const client = new DemoFixtureClient();
    render(<AppShell clientOverride={client} initialView="inbox" />);

    await user.keyboard("{Control>}k{/Control}");
    const palette = await screen.findByRole("dialog", { name: /Command palette/i });
    const search = within(palette).getByPlaceholderText(/Type a command/i);

    await user.type(search, "Policies");
    await user.keyboard("{ArrowDown}{ArrowUp}{Enter}");

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: /Command palette/i })).not.toBeInTheDocument();
    });
    expect(await screen.findByRole("heading", { name: /Policy Catalog/i })).toBeInTheDocument();

    // Escape closes without executing.
    await user.keyboard("{Control>}k{/Control}");
    expect(await screen.findByRole("dialog", { name: /Command palette/i })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: /Command palette/i })).not.toBeInTheDocument();
    });
  });

  it("switches across unified Outlook AppShell views, toggles Privacy X-Ray, and persists theme (AC-M3-08)", async () => {
    const user = userEvent.setup();
    const client = new DemoFixtureClient();
    document.documentElement.dataset.theme = "light";
    window.localStorage.removeItem("hhd_theme");

    render(<AppShell clientOverride={client} initialView="policies" />);

    expect(await screen.findByRole("heading", { name: /Policy Catalog/i })).toBeInTheDocument();
    const testButton = await screen.findByRole("button", { name: /Test in Shadow Replay/i });
    await user.click(testButton);
    expect(await screen.findByRole("heading", { name: /Policy Gaps & Shadow Replay/i })).toBeInTheDocument();

    // Toggle theme dark -> persisted.
    await user.click(screen.getByRole("button", { name: /Switch to dark theme/i }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(window.localStorage.getItem("hhd_theme")).toBe("dark");

    // Switch back to unified Outlook Mail workspace with docked Assistant + archival Redacted view.
    await user.click(screen.getByRole("button", { name: /^Mail$/i }));
    expect(await screen.findByLabelText(/Husky Help Desk Copilot/i)).toBeInTheDocument();
    const redactBtn = await screen.findByRole("button", { name: /Redacted view/i });
    await user.click(redactBtn);
    expect(await screen.findByText("[PHONE]")).toBeInTheDocument();
  });

  it("completes core flow: select email -> inspect sources -> edit draft -> verify -> insert into Outlook", async () => {
    const user = userEvent.setup();
    const client = new DemoFixtureClient();
    const verifySpy = vi.spyOn(client, "verifyDraft");

    render(<AppShell clientOverride={client} initialView="inbox" />);

    const listbox = screen.getByRole("listbox", { name: /Inbox messages/i });
    const rows = await within(listbox).findAllByRole("option");
    expect(rows.length).toBeGreaterThanOrEqual(2);

    // Select an email (second item in queue) and expand official policy sources.
    await user.click(rows[1]);
    const sourcesBtn = await screen.findByRole("button", { name: /Official policy sources/i });
    await user.click(sourcesBtn);

    // Edit draft textarea in Husky Assistant.
    const draftBox = await screen.findByLabelText(/Reply draft/i);
    await user.type(draftBox, " Staff will review this shortly.");
    const editedValue = (draftBox as HTMLTextAreaElement).value;
    expect(editedValue).toContain("Staff will review this shortly.");

    // Verify Draft runs pre-send check.
    await user.click(screen.getByRole("button", { name: /Verify Draft/i }));
    await waitFor(() => {
      expect(verifySpy).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByLabelText(/Pre-Send Check results/i)).toBeInTheDocument();

    // Open Reply composer in Outlook, then insert verified draft without auto-sending.
    await user.click(screen.getByRole("button", { name: /^Reply$/i }));
    await user.click(screen.getByRole("button", { name: /Insert into Outlook/i }));
    const composer = await screen.findByLabelText(/Outlook reply composer/i);
    expect((composer as HTMLTextAreaElement).value).toBe(editedValue);
    expect(screen.getByText(/Replies are never sent automatically/i)).toBeInTheDocument();
  });

  it("shows explicit error + Retry instead of resting Husky on load failure, and shows caught-up state only on empty triage queue", async () => {
    const user = userEvent.setup();
    const client = new DemoFixtureClient();
    const listSpy = vi
      .spyOn(client, "listEmails")
      .mockRejectedValueOnce(new Error("API unavailable"));

    render(<AppShell clientOverride={client} initialView="inbox" />);

    expect(await screen.findByText(/Unable to load queue/i)).toBeInTheDocument();
    expect(screen.queryByText(/All caught up/i)).not.toBeInTheDocument();

    // Retry recovers cleanly.
    const retryButtons = screen.getAllByRole("button", { name: /^Retry$/i });
    await user.click(retryButtons[0]);
    await waitFor(() => {
      expect(listSpy).toHaveBeenCalledTimes(2);
    });
    expect(await screen.findByRole("option", { name: /Late drop below full-time/i })).toBeInTheDocument();

    // Empty triage queue (when mailbox has records) shows caught-up message.
    vi.spyOn(client, "listEmails").mockResolvedValueOnce({
      counts: { all: 6, needs_action: 0, refused: 1, answered: 5, cross_office: 0 },
      items: [],
    });
    await user.click(screen.getByRole("tab", { name: /Needs Action/i }));
    expect(await screen.findByText(/All caught up/i)).toBeInTheDocument();
  });

  it("shows explicit error + Retry in Policy Impact when gaps request fails", async () => {
    const user = userEvent.setup();
    const client = new DemoFixtureClient();
    const gapsSpy = vi
      .spyOn(client, "getPolicyGaps")
      .mockRejectedValueOnce(new Error("Insights offline"));

    render(<AppShell clientOverride={client} initialView="gaps" />);

    expect(await screen.findByText(/Failed to load policy gaps/i)).toBeInTheDocument();
    expect(screen.queryByText(/No open Policy Gaps/i)).not.toBeInTheDocument();

    const retryButtons = screen.getAllByRole("button", { name: /^Retry$/i });
    await user.click(retryButtons[0]);
    await waitFor(() => {
      expect(gapsSpy).toHaveBeenCalledTimes(2);
    });
  });

  it("preserves selected email and unsaved draft when switching responsive panes", async () => {
    const user = userEvent.setup();
    const client = new DemoFixtureClient();

    render(<AppShell clientOverride={client} initialView="inbox" />);

    const listbox = screen.getByRole("listbox", { name: /Inbox messages/i });
    const rows = await within(listbox).findAllByRole("option");
    await user.click(rows[1]);
    expect(rows[1]).toHaveAttribute("aria-selected", "true");

    const draftBox = await screen.findByLabelText(/Reply draft/i);
    await user.type(draftBox, " Preserved across pane switch.");

    const switcher = screen.getByRole("group", { name: /Workspace pane switcher/i });
    await user.click(within(switcher).getByRole("button", { name: /^Assistant$/i }));
    await user.click(within(switcher).getByRole("button", { name: /^Queue/i }));
    await user.click(within(switcher).getByRole("button", { name: /^Message$/i }));
    await user.click(within(switcher).getByRole("button", { name: /^Assistant$/i }));

    expect(rows[1]).toHaveAttribute("aria-selected", "true");
    expect((screen.getByLabelText(/Reply draft/i) as HTMLTextAreaElement).value).toContain(
      "Preserved across pane switch.",
    );
  });
});
