import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { DemoFixtureClient } from "../../adapters/api/demo";
import { AppShell } from "./AppShell";

it("restores both unfinished drafts only to their original email and clears a discarded or sent reply", async () => {
  const user = userEvent.setup();
  render(<AppShell clientOverride={new DemoFixtureClient()} initialView="inbox" />);

  const select = async (name: RegExp) => {
    const list = within(screen.getByRole("listbox", { name: "Inbox messages" }));
    await user.click(await list.findByRole("option", { name }));
    return screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Reply draft" });
  };
  const back = () => user.click(screen.getByRole("button", { name: "Back to inbox" }));
  const maya = /Late drop below full-time/i;
  const sophie = /Photography spots/i;
  let draft = await select(maya);
  expect(draft.value).toMatch(/^Hi,\n\n[\s\S]+\n\nBest wishes,\nHusky Help Desk$/);
  const edited = "Hi,\n\nFirst staff paragraph.\n\nSecond staff paragraph.\n\nBest wishes,\nHusky Help Desk";
  await user.clear(draft);
  await user.paste(edited);
  await user.click(screen.getByRole("button", { name: /^Reply manually$/ }));
  await user.type(screen.getByRole("textbox", { name: "Outlook reply composer" }), "Maya manual edit");
  await back();
  draft = await select(sophie);
  expect(draft).not.toHaveValue(edited);
  expect(screen.queryByRole("textbox", { name: "Outlook reply composer" })).toBeNull();
  await back();
  expect(await select(maya)).toHaveValue(edited);
  expect(screen.getByRole("textbox", { name: "Outlook reply composer" })).toHaveValue("Maya manual edit");

  await user.click(screen.getByRole("button", { name: "Policies" }));
  await user.click(await screen.findByRole("button", { name: /FAFSA and WASFA dates/i }));
  await user.click(screen.getByRole("button", { name: "Mail" }));
  expect(await select(maya)).toHaveValue(edited);
  expect(screen.getByRole("textbox", { name: "Outlook reply composer" })).toHaveValue("Maya manual edit");

  await user.click(screen.getByRole("button", { name: "Discard" }));
  await back();
  await select(sophie);
  await back();
  expect(await select(maya)).toHaveValue(edited);
  expect(screen.queryByRole("textbox", { name: "Outlook reply composer" })).toBeNull();
  await user.click(screen.getByRole("button", { name: /Insert into Outlook/i }));
  expect(screen.getByRole("textbox", { name: "Outlook reply composer" })).toHaveValue(edited);
  await user.click(screen.getByRole("button", { name: "Send (demo)" }));
  await back();
  await select(sophie);
  await back();
  expect(await select(maya)).not.toHaveValue(edited);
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
  await user.type(screen.getByRole("textbox", { name: "Outlook reply composer" }), "Private to first mailbox");

  rerender(<AppShell clientOverride={new DemoFixtureClient()} initialView="inbox" />);
  expect(screen.queryByRole("region", { name: "Reading pane" })).toBeNull();
  await user.click(await maya());
  expect(await screen.findByRole("textbox", { name: "Reply draft" })).not.toHaveValue("First mailbox");
  expect(screen.queryByRole("textbox", { name: "Outlook reply composer" })).toBeNull();
});
