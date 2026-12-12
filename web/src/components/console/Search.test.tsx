import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DemoFixtureClient } from "../../adapters/api/demo";
import { AppShell } from "./AppShell";

function searchFor(value: string) {
  fireEvent.change(screen.getByRole("searchbox", { name: "Search workspace" }), { target: { value } });
}

async function openInbox(client = new DemoFixtureClient()) {
  render(<AppShell clientOverride={client} initialView="inbox" />);
  const inbox = within(screen.getByRole("listbox", { name: "Inbox messages" }));
  await inbox.findByRole("option", { name: /Official transcript cost/i });
  return inbox;
}

describe("Workspace search (AC-M3-05, AC-M3-06, AC-M3-07)", () => {
  it.each([
    ["  DUO AUTHENTICATION  ", "Duo authentication on a new phone"],
    ["jason.moore@example.com", "Official transcript cost"],
    ["Jason Moore", "Official transcript cost"],
    ["internship", "Official transcript cost"],
    ["申请截止日期", "FAFSA"],
  ])("finds mail by %s", async (term, subject) => {
    const inbox = await openInbox();
    searchFor(term);
    const rows = inbox.getAllByRole("option");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveAccessibleName(new RegExp(subject, "i"));
    expect(screen.getByText("1 message")).toBeVisible();
  });

  it("handles no matches, special characters and clearing search", async () => {
    const inbox = await openInbox();
    const original = inbox.getAllByRole("option").map((row) => row.dataset.mailId);
    for (const term of ["no-such-student-xyz", ".*", "[abc]"]) {
      searchFor(term);
      expect(inbox.queryAllByRole("option")).toHaveLength(0);
    }
    for (const term of ["", "   "]) {
      searchFor(term);
      expect(inbox.getAllByRole("option").map((row) => row.dataset.mailId)).toEqual(original);
    }
  });

  it("searches mail with office and unread filters", async () => {
    const user = userEvent.setup();
    const inbox = await openInbox();
    searchFor("Registrar");
    expect(inbox.getByRole("option", { name: /Official transcript cost/i })).toBeVisible();
    expect(inbox.queryByRole("option", { name: /Duo authentication/i })).toBeNull();
    searchFor("jason.moore@example.com");
    await user.click(screen.getByRole("button", { name: "Mailbox filters" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Filter by office" }), "financial_aid");
    await waitFor(() => expect(inbox.queryAllByRole("option")).toHaveLength(0));
    await user.selectOptions(screen.getByRole("combobox", { name: "Filter by office" }), "registrar");
    await inbox.findByRole("option", { name: /Official transcript cost/i });
    await user.selectOptions(screen.getByRole("combobox", { name: "Filter messages" }), "unread");
    expect(inbox.getAllByRole("option")).toHaveLength(1);
    expect(inbox.getByRole("option", { name: /Official transcript cost/i })).toHaveAttribute("data-unread", "true");
    await user.keyboard("{Escape}");
    searchFor("emily.chen@example.com");
    expect(inbox.queryAllByRole("option")).toHaveLength(0);
  });

  it.each([
    ["  OFFICIAL TRANSCRIPTS  ", ["Official transcripts"]],
    ["winter_drops", ["Winter 2027 course drops"]],
    ["Parchment", ["Official transcripts"]],
    ["Registrar", ["Official transcripts", "Winter 2027 course drops"]],
  ])("finds policies by %s", async (term, titles) => {
    render(<AppShell clientOverride={new DemoFixtureClient()} initialView="policies" />);
    await screen.findByRole("button", { name: "Official transcripts" });
    searchFor(term);
    const list = within(screen.getByRole("region", { name: "Policy list" }));
    expect(list.getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual(titles);
  });

  it("keeps the office filter when clearing policy search", async () => {
    const user = userEvent.setup();
    render(<AppShell clientOverride={new DemoFixtureClient()} initialView="policies" />);
    await screen.findByRole("button", { name: "Official transcripts" });
    searchFor("Parchment");
    await user.selectOptions(screen.getByRole("combobox", { name: "Filter policies by office" }), "financial_aid");
    expect(screen.getByText("No matching policies")).toBeVisible();
    await user.selectOptions(screen.getByRole("combobox", { name: "Filter policies by office" }), "registrar");
    expect(screen.getByRole("button", { name: "Official transcripts" })).toBeVisible();
    searchFor(".*");
    expect(screen.getByText("No matching policies")).toBeVisible();
    searchFor("   ");
    expect(screen.getByText("2 policies")).toBeVisible();
  });

  it("clears search when switching to Policies", async () => {
    const user = userEvent.setup();
    await openInbox();
    searchFor("jason.moore@example.com");
    await user.click(screen.getByRole("button", { name: /^Policies$/ }));
    expect(screen.getByRole("searchbox", { name: "Search workspace" })).toHaveValue("");
    expect(await screen.findByRole("button", { name: "Official transcripts" })).toBeVisible();
  });

  // AC-M3-13 is pending: the UI currently loads only the first 100 messages.
  // Change to it() once search includes messages beyond the first 100.
  it.fails("finds the oldest of 101 messages (AC-M3-13, known limitation)", async () => {
    const client = new DemoFixtureClient();
    const seed = await client.listEmails();
    const records = Array.from({ length: 101 }, (_, index) => ({
      ...seed.items[0], id: index + 1, fingerprint: `search-${index}`,
      subject: index === 100 ? "Oldest unique search marker" : `Mail ${index}`,
      body: "Synthetic search test message", email_id: "search@example.com",
    }));
    vi.spyOn(client, "listEmails").mockImplementation(async (params = {}) => ({
      counts: { ...seed.counts, all: 101 },
      items: records.slice(params.offset ?? 0, (params.offset ?? 0) + (params.limit ?? 50)),
    }));
    render(<AppShell clientOverride={client} initialView="inbox" />);
    const inbox = within(screen.getByRole("listbox", { name: "Inbox messages" }));
    await inbox.findByRole("option", { name: /Mail 0\b/ });
    searchFor("Oldest unique search marker");
    await waitFor(() => expect(inbox.getAllByRole("option")).toHaveLength(1));
    expect(inbox.getByRole("option", { name: /Oldest unique search marker/ })).toBeVisible();
  });
});
