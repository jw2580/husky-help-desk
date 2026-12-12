import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { DemoFixtureClient } from "../../adapters/api/demo";
import type { DraftVerifyResponse } from "../../types/domain";
import { AppShell } from "./AppShell";

function liveMailbox(fixture = new DemoFixtureClient()) {
  // The Live client has no sandbox-send method; its existing API seam is mocked offline.
  return new Proxy(fixture, {
    get(target, key) {
      if (key === "mode") return "http";
      if (key === "recordSandboxReply") return undefined;
      const value = Reflect.get(target, key);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

it.each(["demo", "http"] as const)("%s: offers optional verification and labels simulation without implying approval", async (mode) => {
  const user = userEvent.setup();
  const fixture = new DemoFixtureClient();
  const client = mode === "demo" ? fixture : liveMailbox(fixture);
  const verify = vi.spyOn(fixture, "verifyDraft");
  const sendSpy = vi.spyOn(fixture, "recordSandboxReply");
  const reviewSpy = vi.spyOn(fixture, "submitReview");
  render(<AppShell clientOverride={client} initialView="inbox" />);
  const inbox = within(screen.getByRole("listbox", { name: "Inbox messages" }));
  await user.click(await inbox.findByRole("option", { name: /Official transcript cost/i }));
  let draft = await screen.findByRole("textbox", { name: "Reply draft" });
  const send = screen.getByRole("button", { name: "Send" });
  const status = () => screen.getByRole("status", { name: "Draft verification status" });
  const check = () => user.click(screen.getByRole("button", { name: "Verify Draft" }));
  const edit = async (text: string) => {
    const editButton = screen.queryByRole("button", { name: /^Edit$/ });
    if (editButton) await user.click(editButton);
    draft = screen.getByRole("textbox", { name: "Reply draft" });
    await user.clear(draft);
    await user.paste(text);
  };
  expect(send).toBeEnabled();
  expect(status()).toHaveTextContent("Not verified");
  expect(screen.getByText("Verification is optional. Replies stay in this local mailbox.")).toBeVisible();
  const buttons = within(send.closest("footer")!).getAllByRole("button");
  expect(buttons.map(b => b.textContent)).toEqual(["Verify Draft", "Send"]);
  expect(verify).not.toHaveBeenCalled();
  expect(sendSpy).not.toHaveBeenCalled();
  await edit("We will refund your fee tomorrow.");
  await check();
  await waitFor(() => expect(verify).toHaveBeenCalledTimes(1));
  await screen.findByLabelText("Pre-Send Check results");
  expect(send).toBeEnabled();
  expect(status()).toHaveTextContent("Needs review");
  await edit("An official transcript costs $13 for each copy.");
  await check();
  await waitFor(() => expect(status()).toHaveTextContent("Verified"));
  await edit("An official transcript costs $13 for each copy. Wrong claim.");
  expect(send).toBeEnabled();
  expect(status()).toHaveTextContent("Verification out of date");
  await edit("An official transcript costs $13 for each copy.");
  await check();
  await waitFor(() => expect(status()).toHaveTextContent("Verified"));
  verify.mockRejectedValueOnce(new Error("Verification unavailable"));
  await check();
  await screen.findByText("Verification unavailable");
  expect(send).toBeEnabled();
  expect(status()).toHaveTextContent("Verification out of date");
  let resolve!: (result: DraftVerifyResponse) => void;
  verify.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
  await check();
  expect(send).toBeDisabled();
  expect(status()).toHaveTextContent("Checking");
  await edit("Changed while verifying.");
  await act(async () => resolve({ status: "supported", checks: [] }));
  expect(send).toBeEnabled();
  expect(status()).toHaveTextContent("Verification out of date");
  expect(screen.getByRole("textbox", { name: "Reply draft" })).toHaveValue("Changed while verifying.");
  await edit("");
  expect(send).toBeDisabled();
  await edit("A manually edited reply without another check.");
  expect(send).toBeEnabled();
  expect(sendSpy).not.toHaveBeenCalled();
  await user.click(send);
  expect(sendSpy).toHaveBeenCalledTimes(mode === "demo" ? 1 : 0);
  expect(reviewSpy).not.toHaveBeenCalled();
  expect(screen.queryByText("Reply recorded (sandbox)")).not.toBeInTheDocument();
  expect(screen.getByRole("status", { name: "Send notification" })).toHaveTextContent(/Reply sent/i);
  expect(send).toBeDisabled();
  expect(screen.getByRole("listbox", { name: "Inbox messages" })).toBeVisible();
  expect(screen.queryByRole("region", { name: "Reading pane" })).toBeNull();
  await user.click(inbox.getByRole("option", { name: /Official transcript cost/i }));
  expect(await screen.findByRole("textbox", { name: "Reply draft" }))
    .not.toHaveValue("A manually edited reply without another check.");
  await user.click(screen.getByRole("button", { name: "Back to inbox" }));
  await user.click(inbox.getByRole("option", { name: /Photography spots/i }));
  expect(await screen.findByRole("button", { name: "Send" })).toBeEnabled();
  await user.click(screen.getByRole("button", { name: "Back to inbox" }));
  await user.click(inbox.getByRole("option", { name: /Official transcript cost/i }));
  const reopenedSend = await screen.findByRole("button", { name: "Send" });
  expect(reopenedSend).toBeDisabled();
  await user.click(reopenedSend);
  expect(sendSpy).toHaveBeenCalledTimes(mode === "demo" ? 1 : 0);
});

it("keeps Live reply markers across mailbox reloads only for the current connection", async () => {
  const user = userEvent.setup();
  const { rerender } = render(<AppShell clientOverride={liveMailbox()} initialView="inbox" />);
  const transcript = () => screen.findByRole("option", { name: /Official transcript cost/i });
  await user.click(await transcript());
  await user.click(await screen.findByRole("button", { name: "Send" }));
  await user.click(screen.getByRole("button", { name: "Policies" }));
  await user.click(screen.getByRole("button", { name: "Mail" }));
  expect(await transcript()).toHaveAccessibleName(/Replied/);
  await user.click(await transcript());
  expect(await screen.findByRole("button", { name: "Send" })).toBeDisabled();

  rerender(<AppShell clientOverride={liveMailbox()} initialView="inbox" />);
  expect(await transcript()).not.toHaveAccessibleName(/Replied/);
  await user.click(await transcript());
  expect(await screen.findByRole("button", { name: "Send" })).toBeEnabled();
});
