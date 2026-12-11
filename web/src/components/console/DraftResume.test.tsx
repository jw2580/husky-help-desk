import { render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { DemoFixtureClient } from "../../adapters/api/demo";
import { AppShell } from "./AppShell";

it("restores unfinished right-side drafts only to their original email and clears sent drafts", async () => {
  const user = userEvent.setup();
  const client = new DemoFixtureClient();
  render(<AppShell clientOverride={client} initialView="inbox" />);
  const select = async (name: RegExp) => {
    const list = within(screen.getByRole("listbox", { name: "Inbox messages" }));
    await user.click(await list.findByRole("option", { name }));
    return screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Reply draft" });
  };
  const back = () => user.click(screen.getByRole("button", { name: "Back to inbox" }));
  const transcript = /Official transcript cost/i;
  const sophie = /Photography spots/i;
  const edited = "Hi,\n\nAn official transcript costs $13 for each copy.\n\nBest wishes,\nHusky Help Desk";
  const draft = await select(transcript);
  await user.clear(draft);
  await user.paste(edited);
  await back();
  expect(await select(sophie)).not.toHaveValue(edited);
  await back();
  expect(await select(transcript)).toHaveValue(edited);
  await user.click(screen.getByRole("button", { name: "Policies" }));
  await user.click(await screen.findByRole("button", { name: /FAFSA and WASFA dates/i }));
  await user.click(screen.getByRole("button", { name: "Mail" }));
  expect(await select(transcript)).toHaveValue(edited);
  await user.click(screen.getByRole("button", { name: "Verify Draft" }));
  const send = screen.getByRole("button", { name: "Send" });
  await waitFor(() => expect(send).toBeEnabled());
  await user.click(send);
  expect(screen.queryByRole("region", { name: "Reading pane" })).toBeNull();
  await select(sophie);
  await back();
  expect(await select(transcript)).not.toHaveValue(edited);
  expect(screen.queryByRole("textbox", { name: "Outlook reply composer" })).toBeNull();
});

it("keeps drafts and the selected reader isolated when the mailbox connection changes", async () => {
  const user = userEvent.setup();
  const { rerender } = render(<AppShell clientOverride={new DemoFixtureClient()} initialView="inbox" />);
  const maya = () => within(screen.getByRole("listbox", { name: "Inbox messages" }))
    .findByRole("option", { name: /Late drop below full-time/i });
  await user.click(await maya());
  const draft = await screen.findByRole("textbox", { name: "Reply draft" });
  await user.clear(draft);
  await user.type(draft, "First mailbox");
  await user.click(screen.getByRole("button", { name: /^Reply manually$/ }));
  expect(screen.getByRole("textbox", { name: "Reply draft" })).toHaveValue("First mailbox");

  rerender(<AppShell clientOverride={new DemoFixtureClient()} initialView="inbox" />);
  expect(screen.queryByRole("region", { name: "Reading pane" })).toBeNull();
  await user.click(await maya());
  expect(await screen.findByRole("textbox", { name: "Reply draft" })).not.toHaveValue("First mailbox");
  expect(screen.queryByRole("textbox", { name: "Outlook reply composer" })).toBeNull();
});
