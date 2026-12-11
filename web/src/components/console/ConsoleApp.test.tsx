import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DemoFixtureClient } from "../../adapters/api/demo";
import type { HistoryGroupBy, HistorySummary } from "../../types/domain";
import { AppShell } from "./AppShell";
import { PrivacyXrayBody } from "./PrivacyXrayBody";

async function openMail(user: ReturnType<typeof userEvent.setup>, index = 0) {
  const inbox = within(screen.getByRole("listbox", { name: "Inbox messages" }));
  const rows = await inbox.findAllByRole("option");
  await user.click(rows[index]);
  await screen.findByRole("region", { name: "Reading pane" });
}

async function filterMail(user: ReturnType<typeof userEvent.setup>, name: string, value: string) {
  await user.click(screen.getByRole("button", { name: "Mailbox filters" }));
  const dialog = within(screen.getByRole("dialog", { name: "Mailbox filters" }));
  await user.selectOptions(dialog.getByRole("combobox", { name }), value);
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Mailbox filters" })).toBeNull());
}

describe("M3 Web Console (AC-M3-05..08)", () => {
  it("opens History summary from More actions and returns to the selected email (AC-M3-15)", async () => {
    const user = userEvent.setup();
    const client = new DemoFixtureClient();
    const exportHistory = vi.spyOn(client, "exportHistory");
    render(<AppShell clientOverride={client} initialView="inbox" />);
    const inbox = screen.getByRole("listbox", { name: "Inbox messages" });
    const message = await within(inbox).findByRole("option", { name: /Official transcript cost/i });
    await user.click(message);
    const more = screen.getByRole("button", { name: "More mail actions" });
    await user.click(more);
    expect(within(screen.getByRole("menu")).queryByText(/J\s*\/\s*K move/i)).toBeNull();
    await user.click(screen.getByRole("menuitem", { name: "History summary" }));

    const dialog = within(screen.getByRole("dialog", { name: "History summary" }));
    const group = dialog.getByRole("combobox", { name: "Group by" });
    expect(group).toHaveFocus();
    expect(group).toHaveValue("office");
    expect(within(group).getAllByRole("option")).toHaveLength(8);
    expect(dialog.getByText(/demo sample/i)).toBeVisible();
    expect(await dialog.findByRole("rowheader", { name: "Registrar" })).toBeVisible();
    await user.selectOptions(group, "language");
    expect(await dialog.findByRole("rowheader", { name: "English" })).toBeVisible();
    expect(dialog.queryByRole("rowheader", { name: "Registrar" })).toBeNull();
    expect(exportHistory).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "History summary" })).toBeNull();
    expect(more).toHaveFocus();
    expect(screen.getByRole("region", { name: "Reading pane" })).toHaveTextContent("Official transcript cost");
    await user.click(screen.getByRole("button", { name: "Back to inbox" }));
    await waitFor(() => expect(message).toHaveFocus());
  });

  it("keeps read but unreplied mail in received-time order and records only an explicit demo send", async () => {
    const user = userEvent.setup();
    render(<AppShell clientOverride={new DemoFixtureClient()} initialView="inbox" />);
    const list = within(screen.getByRole("listbox", { name: "Inbox messages" }));
    const original = await list.findAllByRole("option");
    expect(screen.getByText(`${original.length} messages`)).toBeVisible();
    expect(screen.queryByText("Newest first")).not.toBeInTheDocument();
    const originalIds = original.map((row) => row.dataset.mailId);
    const subject = /Late drop below full-time/i;
    const message = list.getByRole("option", { name: subject });
    expect(message).toHaveAttribute("data-unread", "true");
    await user.click(message);
    await user.click(await screen.findByRole("button", { name: /Insert into Outlook/i }));
    await user.click(screen.getByRole("button", { name: "Back to inbox" }));

    await filterMail(user, "Filter messages", "unreplied");
    expect(list.getByRole("option", { name: subject })).toHaveAttribute("data-unread", "false");
    expect(list.getAllByRole("option").map((row) => row.dataset.mailId)).toEqual(originalIds);

    await user.click(list.getByRole("option", { name: subject }));
    await user.click(await screen.findByRole("button", { name: /Insert into Outlook/i }));
    await user.click(screen.getByRole("button", { name: "Send (demo)" }));
    await user.click(screen.getByRole("button", { name: "Back to inbox" }));
    expect(list.queryByRole("option", { name: subject })).toBeNull();
    await filterMail(user, "Filter messages", "all");
    expect(list.getAllByRole("option").map((row) => row.dataset.mailId)).toEqual(originalIds);
    expect(list.getByRole("option", { name: subject })).toHaveAccessibleName(/replied/i);
  });

  it("right-clicks an unread row without opening it and marks only that message as read", async () => {
    const user = userEvent.setup();
    const client = new DemoFixtureClient();
    const detail = vi.spyOn(client, "getEmailDetail");
    const setUnread = vi.spyOn(client, "setEmailUnread");
    render(<AppShell clientOverride={client} initialView="inbox" />);

    const inbox = within(screen.getByRole("listbox", { name: "Inbox messages" }));
    const other = await inbox.findByRole("option", { name: /Late drop below full-time/i });
    await filterMail(user, "Filter messages", "unread");
    const target = inbox.getByRole("option", { name: /Official transcript cost/i });
    const targetId = Number(target.dataset.mailId);
    const initialCount = inbox.getAllByRole("option").length;
    act(() => other.focus());
    await user.pointer({ target, keys: "[MouseRight]" });
    const menu = within(screen.getByRole("menu", { name: "Message actions" }));

    expect(detail).not.toHaveBeenCalled();
    expect(setUnread).not.toHaveBeenCalled();
    expect(screen.queryByRole("region", { name: "Reading pane" })).toBeNull();
    await user.click(menu.getByRole("menuitem", { name: "Mark as read" }));
    expect(setUnread.mock.calls).toEqual([[targetId, false]]);
    expect(inbox.queryByRole("option", { name: /Official transcript cost/i })).toBeNull();
    expect(other).toHaveAttribute("data-unread", "true");
    expect(inbox.getAllByRole("option")).toHaveLength(initialCount - 1);
    await waitFor(() => expect(inbox.getAllByRole("option")).toContain(document.activeElement));
    await filterMail(user, "Filter messages", "all");
    expect(inbox.getByRole("option", { name: /Official transcript cost/i })).toHaveAttribute("data-unread", "false");
  });

  it("opens one message menu from the keyboard and row ellipsis, then replies to that message", async () => {
    const user = userEvent.setup();
    render(<AppShell clientOverride={new DemoFixtureClient()} initialView="inbox" />);

    await openMail(user);
    await user.click(screen.getByRole("button", { name: "Back to inbox" }));
    await waitFor(() => expect(screen.getByRole("option", { name: /Late drop below full-time/i })).toHaveFocus());

    const target = screen.getByRole("option", { name: /Official transcript cost/i });
    act(() => target.focus());
    await user.keyboard("{Shift>}{F10}{/Shift}");
    const menu = within(screen.getByRole("menu", { name: "Message actions" }));
    await waitFor(() => expect(menu.getByRole("menuitem", { name: "Reply manually" })).toHaveFocus());
    await user.keyboard("{ArrowDown}");
    expect(menu.getByRole("menuitem", { name: "Mark as read" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu", { name: "Message actions" })).toBeNull();
    await waitFor(() => expect(target).toHaveFocus());
    expect(target).toHaveAttribute("data-unread", "true");

    await user.click(screen.getByRole("button", { name: "More actions for Official transcript cost" }));
    await user.click(screen.getByRole("menuitem", { name: "Reply manually" }));
    expect(await screen.findByRole("region", { name: "Reading pane" })).toHaveTextContent("Official transcript cost");
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Outlook reply composer" })).toHaveFocus());
  });

  it("keeps message actions with the email and preserves drafts when the Assistant is collapsed (AC-M3-17)", async () => {
    const user = userEvent.setup();
    const client = new DemoFixtureClient();
    const review = vi.spyOn(client, "submitReview");
    render(<AppShell clientOverride={client} initialView="inbox" />);
    const target = await screen.findByRole("option", { name: /Official transcript cost/i });
    await user.click(target);

    const letter = within(screen.getByRole("article"));
    const toolbar = within(letter.getByRole("toolbar", { name: "Mail actions" }));
    expect(toolbar.getByRole("button", { name: "Reply manually" })).toBeVisible();
    expect(toolbar.queryByRole("button", { name: /mark as unread|approve|mark reviewed/i })).toBeNull();
    const assistant = within(screen.getByRole("complementary", { name: "Husky Help Desk Copilot" }));
    const draft = await assistant.findByRole("textbox", { name: "Reply draft" });
    await user.clear(draft);
    await user.type(draft, "Keep this staff draft.");
    await user.click(assistant.getByRole("button", { name: "Hide AI Assistant" }));
    const reopen = screen.getByRole("button", { name: "Draft with AI" });
    await waitFor(() => expect(reopen).toHaveFocus());
    await user.click(reopen);
    expect(screen.queryByRole("button", { name: "Show AI Assistant" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    await waitFor(() => expect(screen.getByRole("tab", { name: "Draft" })).toHaveFocus());
    expect(assistant.getByRole("textbox", { name: "Reply draft" })).toHaveValue("Keep this staff draft.");
    expect(letter.getByRole("heading", { name: "Official transcript cost" })).toBeVisible();
    const more = toolbar.getByRole("button", { name: "More message actions" });
    await user.click(more);
    await user.click(screen.getByRole("menuitem", { name: "Mark reviewed" }));
    await waitFor(() => expect(review).toHaveBeenCalledWith(Number(target.dataset.mailId), expect.objectContaining({ review_status: "approved" })));
    expect(screen.getByText("Review marked approved.")).toBeVisible();
    await user.click(more);
    await user.click(screen.getByRole("menuitem", { name: "Mark as unread" }));
    const restored = await screen.findByRole("option", { name: /Official transcript cost/i });
    expect(restored).toHaveAttribute("data-unread", "true");
    await waitFor(() => expect(restored).toHaveFocus());
  });

  it("ignores superseded history counts and offers a safe retry for unreadable history", async () => {
    const user = userEvent.setup();
    let resolveOffice!: (summary: HistorySummary) => void;
    const getHistorySummary = vi.fn<(group: HistoryGroupBy, signal?: AbortSignal) => Promise<HistorySummary>>()
      .mockImplementationOnce(() => new Promise((resolve) => { resolveOffice = resolve; }))
      .mockRejectedValueOnce(new Error("student@example.invalid"))
      .mockResolvedValueOnce({ group_by: "decision", total: 0, buckets: [] });
    const client = Object.assign(new DemoFixtureClient(), { getHistorySummary });
    render(<AppShell clientOverride={client} initialView="inbox" />);
    await user.click(screen.getByRole("button", { name: "More mail actions" }));
    await user.click(screen.getByRole("menuitem", { name: "History summary" }));
    const dialog = within(screen.getByRole("dialog", { name: "History summary" }));
    expect(dialog.getByRole("status")).toHaveTextContent(/loading/i);
    await user.selectOptions(dialog.getByRole("combobox", { name: "Group by" }), "decision");
    expect(await dialog.findByRole("alert")).not.toHaveTextContent("student@example.invalid");
    expect(getHistorySummary.mock.calls[0][1]?.aborted).toBe(true);
    await act(async () => resolveOffice({ group_by: "office", total: 8, buckets: [{ label: "Registrar", count: 8 }] }));
    expect(dialog.queryByRole("rowheader", { name: "Registrar" })).toBeNull();
    await user.click(dialog.getByRole("button", { name: "Retry" }));
    expect(await dialog.findByText(/no batch emails/i)).toBeVisible();
    expect(dialog.getByRole("combobox", { name: "Group by" })).toHaveFocus();
    expect(dialog.getByText("0")).toBeVisible();
    expect(getHistorySummary).toHaveBeenLastCalledWith("decision", expect.any(AbortSignal));
  });

  it("shows one catalog error and recovers both the list and the reader with one retry", async () => {
    const user = userEvent.setup();
    const client = new DemoFixtureClient();
    vi.spyOn(client, "listPolicies").mockRejectedValueOnce(new Error("Catalog unavailable."));
    render(<AppShell clientOverride={client} initialView="policies" />);

    await waitFor(() => expect(screen.getAllByRole("alert")).toHaveLength(1));
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Catalog unavailable.");
    expect(screen.getAllByRole("button", { name: "Retry" })).toHaveLength(1);
    await user.click(within(alert).getByRole("button", { name: "Retry" }));
    const card = await screen.findByRole("button", { name: "FAFSA and WASFA dates" });
    expect(screen.queryByRole("article")).toBeNull();
    await user.click(card);
    expect(await screen.findByRole("article")).toHaveTextContent("FAFSA and WASFA dates");
    expect(screen.queryByRole("alert")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Back to policies" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "FAFSA and WASFA dates" })).toHaveFocus());
  });

  it("opens the AI draft directly and preserves both drafts across repeated requests (AC-M3-21)", async () => {
    const user = userEvent.setup();
    render(<AppShell clientOverride={new DemoFixtureClient()} initialView="inbox" />);
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    await openMail(user);
    const draft = await screen.findByRole("textbox", { name: "Reply draft" });
    await user.clear(draft);
    await user.type(draft, "Keep the edited AI draft.");
    await user.click(screen.getByRole("tab", { name: /Context/i }));
    await user.click(screen.getByRole("button", { name: "Hide AI Assistant" }));

    const actions = within(screen.getByRole("toolbar", { name: "Mail actions" }));
    const header = within(screen.getByRole("group", { name: "Mailbox actions" }));
    const aiDraft = header.getByRole("button", { name: "Draft with AI" });
    expect(header.getByRole("searchbox", { name: "Search workspace" })).toBeVisible();
    expect(actions.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Draft with AI" })).toHaveLength(1);
    await user.click(aiDraft);
    expect(screen.queryByRole("button", { name: "Show AI Assistant" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    const switcher = within(screen.getByRole("group", { name: "Workspace pane switcher" }));
    expect(switcher.getByRole("button", { name: "AI Assistant" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("tab", { name: "Draft" })).toHaveAttribute("aria-selected", "true");
    await waitFor(() => expect(screen.getByRole("tab", { name: "Draft" })).toHaveFocus());
    expect(screen.getByRole("textbox", { name: "Reply draft" })).toHaveValue("Keep the edited AI draft.");
    expect(screen.queryByRole("textbox", { name: "Outlook reply composer" })).toBeNull();

    await user.click(screen.getByRole("tab", { name: /Context/i }));
    await user.click(switcher.getByRole("button", { name: "Email" }));
    await user.click(actions.getByRole("button", { name: "Reply manually" }));
    await user.type(screen.getByRole("textbox", { name: "Outlook reply composer" }), "Keep the manual reply.");
    expect(screen.getByRole("tab", { name: /Context/i })).toHaveAttribute("aria-selected", "true");
    await user.click(screen.getByRole("button", { name: "Hide AI Assistant" }));
    await waitFor(() => expect(header.getByRole("button", { name: "Draft with AI" })).toHaveFocus());
    await user.click(header.getByRole("button", { name: "Draft with AI" }));
    expect(screen.getByRole("tab", { name: "Draft" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("textbox", { name: "Reply draft" })).toHaveValue("Keep the edited AI draft.");
    await user.click(switcher.getByRole("button", { name: "Email" }));
    expect(screen.getByRole("textbox", { name: "Outlook reply composer" })).toHaveValue("Keep the manual reply.");
  });

  it("restores the primary AI entry when returning to Email on compact screens (AC-M3-21)", async () => {
    const user = userEvent.setup();
    const previousMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(),
      addListener: vi.fn(), removeListener: vi.fn(),
    });
    const { unmount } = render(<AppShell clientOverride={new DemoFixtureClient()} initialView="inbox" />);
    try {
      await openMail(user);
      const header = within(screen.getByRole("group", { name: "Mailbox actions" }));
      await user.click(header.getByRole("button", { name: "Draft with AI" }));
      expect(header.queryByRole("button", { name: "Draft with AI" })).toBeNull();
      const switcher = within(screen.getByRole("group", { name: "Workspace pane switcher" }));
      await user.click(switcher.getByRole("button", { name: "Email" }));
      expect(header.getByRole("button", { name: "Draft with AI" })).toBeVisible();
      await user.click(switcher.getByRole("button", { name: "AI Assistant" }));
      expect(header.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    } finally {
      unmount();
      window.matchMedia = previousMatchMedia;
    }
  });

  it("opens the sandbox reply composer only for Reply manually or draft insertion", async () => {
    const user = userEvent.setup();
    render(<AppShell clientOverride={new DemoFixtureClient()} initialView="inbox" />);

    await openMail(user);
    const draft = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: /Reply draft/i });
    const composerName = { name: "Outlook reply composer" };
    expect(screen.queryByRole("textbox", composerName)).toBeNull();

    const reply = screen.getByRole("button", { name: "Reply manually" });
    await user.click(reply);
    const blankReply = await screen.findByRole("textbox", composerName);
    await waitFor(() => expect(blankReply).toHaveFocus());
    expect(blankReply).toHaveValue("");
    await user.type(blankReply, "Manual reply");
    await user.click(screen.getByRole("button", { name: "Discard" }));
    expect(screen.queryByRole("textbox", composerName)).toBeNull();
    expect(reply).toHaveFocus();

    await user.click(screen.getByRole("button", { name: /Insert into Outlook/i }));
    const inserted = await screen.findByRole("textbox", composerName);
    expect(inserted).toHaveValue(draft.value);
    await waitFor(() => expect(inserted).toHaveFocus());
    await user.click(screen.getByRole("button", { name: "Back to inbox" }));
    await openMail(user, 1);
    expect(screen.queryByRole("textbox", composerName)).toBeNull();
  });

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

    await openMail(user);
    expect(await screen.findByText(summary)).toBeVisible();
    const marks = screen.getAllByRole("mark");
    expect(marks.map((mark) => mark.textContent)).toEqual(questions);
    expect(marks[0].parentElement?.textContent).toBe(body);
    expect(screen.queryByText("unsupported text")).toBeNull();
    expect(screen.queryByRole("button", { name: /redacted/i })).toBeNull();
    const switcher = within(screen.getByRole("group", { name: "Workspace pane switcher" }));
    await user.click(switcher.getByRole("button", { name: "AI Assistant" }));
    await user.click(await screen.findByRole("tab", { name: /Context/i }));
    await user.click(screen.getByRole("button", { name: "View redacted email" }));
    expect(switcher.getByRole("button", { name: "Email" })).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(screen.getByRole("region", { name: "Redacted message content" })).toHaveFocus());
    expect(screen.queryByRole("mark")).toBeNull();
    expect(screen.getByLabelText("Redacted email view")).not.toHaveTextContent(/Alex Rivera|¿Cuánto/);
    expect(screen.getByText(summary)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Show original" }));
    await waitFor(() => expect(screen.getByRole("region", { name: "Original message content" })).toHaveFocus());
    expect(screen.getAllByRole("mark").map((mark) => mark.textContent)).toEqual(questions);
    expect(screen.queryByRole("button", { name: "Show original" })).toBeNull();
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
    await openMail(user);
    expect(await screen.findByText(summary)).toBeVisible();
    expect(screen.getByText(update)).toBeVisible();
    expect(screen.queryByRole("mark")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Back to inbox" }));
    await openMail(user, 1);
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

    expect(screen.queryByRole("combobox", { name: "Filter messages" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Mailbox filters" }));
    const filters = within(screen.getByRole("combobox", { name: "Filter by queue" }));
    expect(filters.getByRole("option", { name: /Needs action/i })).toBeInTheDocument();
    expect(filters.getByRole("option", { name: /Security refused/i })).toBeInTheDocument();
    expect(filters.getByRole("option", { name: /Draft ready/i })).toBeInTheDocument();
    expect(filters.getByRole("option", { name: /Cross-office/i })).toBeInTheDocument();
    await user.keyboard("{Escape}");

    const listbox = screen.getByRole("listbox", { name: /Inbox messages/i });
    const rows = await within(listbox).findAllByRole("option");
    expect(rows.length).toBeGreaterThanOrEqual(3);
    expect(screen.getByText(`${rows.length} messages`)).toBeVisible();
    expect(screen.queryByRole("region", { name: "Reading pane" })).toBeNull();
    expect(screen.queryByRole("complementary", { name: "Husky Help Desk Copilot" })).toBeNull();

    await user.keyboard("j");
    expect(rows[0]).toHaveFocus();
    await user.keyboard("j");
    expect(rows[1]).toHaveFocus();
    await user.keyboard("k");
    expect(rows[0]).toHaveFocus();
    expect(screen.queryByRole("region", { name: "Reading pane" })).toBeNull();
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("region", { name: "Reading pane" })).toHaveTextContent("Late drop below full-time");
    await user.keyboard("e");
    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith(
        expect.any(Number),
        expect.objectContaining({ review_status: "approved" }),
      );
    });

    // Open Context tab (sole home of Review History & Sender Timeline) to verify immutable review action.
    await user.click(await screen.findByRole("tab", { name: /Context/i }));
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
    const followup = await within(listbox).findByRole("option", { name: /Second F-1 enrollment question/i });
    expect(followup).toHaveAttribute("data-unread", "true");
    await user.click(followup);
    await user.click(await screen.findByRole("tab", { name: /Context/i }));
    const timeline = await screen.findByLabelText(/Sender Timeline/i);
    await waitFor(() => {
      expect(timeline.textContent).toContain("Late drop below full-time");
    });

    // Switching queue tab to Security Refused filters list.
    await user.click(screen.getByRole("button", { name: "Back to inbox" }));
    await filterMail(user, "Filter by queue", "refused");
    await waitFor(() => {
      const filteredRows = within(listbox).getAllByRole("option");
      expect(filteredRows.length).toBeGreaterThanOrEqual(1);
      expect(filteredRows.length).toBeLessThan(rows.length);
      const count = filteredRows.length;
      expect(screen.getByText(`${count} ${count === 1 ? "message" : "messages"}`)).toBeVisible();
    });
  });

  it("opens legacy Policy Impact links in Mail and offers only Mail and Policies navigation", async () => {
    const user = userEvent.setup();
    const client = new DemoFixtureClient();
    const gapRequests = vi.spyOn(client, "getPolicyGaps");
    const previousUrl = window.location.href;
    window.history.replaceState(null, "", "?view=gaps");
    try {
      render(<AppShell clientOverride={client} />);
      expect(await screen.findByRole("listbox", { name: /Inbox messages/i })).toBeVisible();
      const nav = screen.getByRole("navigation", { name: "Primary navigation" });
      expect(within(nav).getAllByRole("button").map((item) => item.textContent)).toEqual(["Mail", "Policies"]);
      await openMail(user);
      const triage = await screen.findByRole("status", { name: "Triage" });
      expect(triage).toHaveTextContent(/Needs Staff.*Registrar.*ISS/);
      expect(within(screen.getByRole("region", { name: "Reading pane" })).getByRole("status", { name: "Triage" })).toBe(triage);
      await user.click(await screen.findByRole("tab", { name: /Context/i }));
      expect(screen.queryByRole("button", { name: /policy impact|replay/i })).toBeNull();
      expect(gapRequests).not.toHaveBeenCalled();
      await user.keyboard("{Control>}k{/Control}");
      const palette = screen.getByRole("dialog", { name: /Command palette/i });
      expect(within(palette).queryByRole("option", { name: /policy impact|replay/i })).toBeNull();
    } finally {
      window.history.replaceState(null, "", previousUrl);
    }
  });

  it("creates and edits catalog entries directly in Policies", async () => {
    const user = userEvent.setup();
    const client = new DemoFixtureClient();
    const create = vi.spyOn(client, "createPolicy");
    const update = vi.spyOn(client, "updatePolicy");
    render(<AppShell clientOverride={client} initialView="policies" />);
    await screen.findByRole("heading", { name: "Policies" });
    expect(screen.queryByRole("button", { name: /replay|preview impact/i })).toBeNull();
    await user.click(screen.getByRole("button", { name: /New Policy/i }));
    expect(screen.queryByRole("button", { name: /replay|preview impact/i })).toBeNull();
    await user.type(screen.getByLabelText("Policy ID"), "forms_test");
    await user.type(screen.getByLabelText("Title"), "Student forms");
    await user.type(screen.getByLabelText("Official policy text"), "Sample catalog wording.");
    await user.click(screen.getByRole("button", { name: "Create Policy" }));
    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ id: "forms_test" })));
    await user.click(await screen.findByRole("button", { name: /^Edit$/ }));
    await user.type(screen.getByLabelText("Title"), " updated");
    await user.click(screen.getByRole("button", { name: "Save Changes" }));
    await waitFor(() => expect(update).toHaveBeenCalledWith("forms_test", expect.objectContaining({
      title: "Student forms updated",
    })));
  });

  it("opens the command palette with keyboard shortcuts without a sidebar Commands button (AC-M3-07)", async () => {
    const user = userEvent.setup();
    const client = new DemoFixtureClient();
    render(<AppShell clientOverride={client} initialView="inbox" />);

    const workspaceSearch = screen.getByRole("searchbox", { name: "Search workspace" });
    await user.type(workspaceSearch, "transcript");
    expect(workspaceSearch).toHaveValue("transcript");
    expect(screen.queryByText("⌘K")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open command palette" })).not.toBeInTheDocument();
    expect(screen.queryByText("Commands")).not.toBeInTheDocument();
    await user.keyboard("{Meta>}k{/Meta}");
    const palette = await screen.findByRole("dialog", { name: /Command palette/i });
    const search = within(palette).getByPlaceholderText(/Type a command/i);

    await user.type(search, "Policies");
    await user.keyboard("{ArrowDown}{ArrowUp}{Enter}");

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: /Command palette/i })).not.toBeInTheDocument();
    });
    expect(await screen.findByRole("heading", { name: /^Policies$/ })).toBeInTheDocument();

    // Escape closes without executing.
    await user.keyboard("{Control>}k{/Control}");
    expect(await screen.findByRole("dialog", { name: /Command palette/i })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: /Command palette/i })).not.toBeInTheDocument();
    });
  });

  it("switches directly between Demo and Live and restores the selected mode (AC-M3-20)", async () => {
    const user = userEvent.setup();
    const previousUrl = window.location.href;
    const previousMode = window.localStorage.getItem("hhd_api_mode");
    const previousApiUrl = window.localStorage.getItem("hhd_api_url");
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(JSON.stringify([]), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));
    window.history.replaceState(null, "", "/");
    window.localStorage.setItem("hhd_api_mode", "demo");
    window.localStorage.setItem("hhd_api_url", "http://127.0.0.1:9000");

    try {
      const { unmount } = render(<AppShell initialView="policies" />);
      const mode = screen.getByRole("button", { name: "Demo mode: switch to Live" });
      expect(mode).toHaveTextContent("Demo");
      expect(fetchMock).not.toHaveBeenCalled();

      await user.click(mode);
      expect(screen.getByRole("button", { name: "Live mode: switch to Demo" })).toHaveTextContent("Live");
      expect(screen.queryByRole("dialog", { name: "Connection settings" })).not.toBeInTheDocument();
      await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
        "http://127.0.0.1:9000/api/policies", expect.any(Object),
      ));
      expect(await screen.findByText("No policies yet")).toBeVisible();
      expect(window.localStorage.getItem("hhd_api_mode")).toBe("http");

      unmount();
      render(<AppShell initialView="policies" />);
      const restoredMode = screen.getByRole("button", { name: "Live mode: switch to Demo" });
      await user.click(restoredMode);
      expect(screen.getByRole("button", { name: "Demo mode: switch to Live" })).toHaveTextContent("Demo");
      expect(window.localStorage.getItem("hhd_api_mode")).toBe("demo");
      expect(await screen.findByRole("button", { name: /Official Transcript/i })).toBeVisible();
    } finally {
      fetchMock.mockRestore();
      window.history.replaceState(null, "", previousUrl);
      if (previousMode === null) window.localStorage.removeItem("hhd_api_mode");
      else window.localStorage.setItem("hhd_api_mode", previousMode);
      if (previousApiUrl === null) window.localStorage.removeItem("hhd_api_url");
      else window.localStorage.setItem("hhd_api_url", previousApiUrl);
    }
  });

  it("switches across unified Outlook AppShell views, toggles Privacy X-Ray, and persists theme (AC-M3-08)", async () => {
    const user = userEvent.setup();
    const client = new DemoFixtureClient();
    document.documentElement.dataset.theme = "light";
    window.localStorage.removeItem("hhd_theme");

    render(<AppShell clientOverride={client} initialView="policies" />);

    expect(await screen.findByRole("heading", { name: /^Policies$/ })).toBeInTheDocument();
    // Toggle theme dark -> persisted.
    await user.click(screen.getByRole("button", { name: /Switch to dark theme/i }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(window.localStorage.getItem("hhd_theme")).toBe("dark");

    // Switch back to unified Outlook Mail workspace with docked Assistant + archival Redacted view.
    await user.click(screen.getByRole("button", { name: /^Mail$/i }));
    await openMail(user);
    expect(await screen.findByLabelText(/Husky Help Desk Copilot/i)).toBeInTheDocument();
    await user.click(await screen.findByRole("tab", { name: /Context/i }));
    await user.click(screen.getByRole("button", { name: "View redacted email" }));
    expect(await screen.findByText("[PHONE]")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Back to inbox" }));
    await openMail(user, 1);
    expect(screen.queryByLabelText("Redacted email view")).toBeNull();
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
    await user.click(screen.getByRole("button", { name: /^Reply manually$/i }));
    await user.click(screen.getByRole("button", { name: /Insert into Outlook/i }));
    const composer = await screen.findByLabelText(/Outlook reply composer/i);
    expect((composer as HTMLTextAreaElement).value).toBe(editedValue);
    expect(screen.queryByText(/Replies are never sent automatically/i)).not.toBeInTheDocument();
    expect(screen.queryByText("Reply recorded (sandbox)")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Send (demo)" }));
    expect(await screen.findByText("Reply recorded (sandbox)")).toBeVisible();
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
    expect(screen.getAllByText("API unavailable")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: /^Retry$/i }));
    await waitFor(() => {
      expect(listSpy).toHaveBeenCalledTimes(2);
    });
    expect(await screen.findByRole("option", { name: /Late drop below full-time/i })).toBeInTheDocument();

    // Empty triage queue (when mailbox has records) shows caught-up message.
    vi.spyOn(client, "listEmails").mockResolvedValueOnce({
      counts: { all: 6, needs_action: 0, refused: 1, answered: 5, cross_office: 0 },
      items: [],
    });
    await filterMail(user, "Filter by queue", "needs_action");
    expect(await screen.findByText(/All caught up/i)).toBeInTheDocument();
    expect(screen.queryByText("No emails remaining in this queue.")).not.toBeInTheDocument();
  });

  it("preserves selected email and unsaved draft when switching responsive panes", async () => {
    const user = userEvent.setup();
    const client = new DemoFixtureClient();

    render(<AppShell clientOverride={client} initialView="inbox" />);

    const listbox = screen.getByRole("listbox", { name: /Inbox messages/i });
    const message = await within(listbox).findByRole("option", { name: /Official transcript cost/i });
    await user.click(message);
    expect(message).toHaveAttribute("aria-selected", "true");

    const draftBox = await screen.findByLabelText(/Reply draft/i);
    await user.type(draftBox, " Preserved across pane switch.");

    const switcher = screen.getByRole("group", { name: /Workspace pane switcher/i });
    await user.click(within(switcher).getByRole("button", { name: /^AI Assistant$/i }));
    await user.click(within(switcher).getByRole("button", { name: /^Email$/i }));
    expect(await screen.findByRole("region", { name: "Reading pane" })).toHaveTextContent("Official transcript cost");
    await user.click(within(switcher).getByRole("button", { name: /^AI Assistant$/i }));

    expect(message).toHaveAttribute("aria-selected", "true");
    expect((screen.getByLabelText(/Reply draft/i) as HTMLTextAreaElement).value).toContain(
      "Preserved across pane switch.",
    );
  });
});
