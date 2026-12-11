import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { DemoFixtureClient } from "../../adapters/api/demo";
import type { DraftVerifyResponse } from "../../types/domain";
import { AppShell } from "./AppShell";

it.each(["demo", "http"] as const)("%s: requires current verification and returns to Inbox after simulated send", async (mode) => {
  const user = userEvent.setup();
  const fixture = new DemoFixtureClient();
  // The Live client has no sandbox-send method; its existing API seam is mocked offline.
  const client = mode === "demo" ? fixture : new Proxy(fixture, {
    get(target, key) {
      if (key === "mode") return "http";
      if (key === "recordSandboxReply") return undefined;
      const value = Reflect.get(target, key);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const verify = vi.spyOn(fixture, "verifyDraft");
  const sendSpy = vi.spyOn(fixture, "recordSandboxReply");
  render(<AppShell clientOverride={client} initialView="inbox" />);
  const inbox = within(screen.getByRole("listbox", { name: "Inbox messages" }));
  await user.click(await inbox.findByRole("option", { name: /Official transcript cost/i }));
  let draft = await screen.findByRole("textbox", { name: "Reply draft" });
  const send = screen.getByRole("button", { name: "Send" });
  const check = () => user.click(screen.getByRole("button", { name: "Verify Draft" }));
  const edit = async (text: string) => {
    const editButton = screen.queryByRole("button", { name: /^Edit$/ });
    if (editButton) await user.click(editButton);
    draft = screen.getByRole("textbox", { name: "Reply draft" });
    await user.clear(draft);
    await user.paste(text);
  };
  expect(send).toBeDisabled();
  const buttons = within(send.closest("footer")!).getAllByRole("button");
  expect(buttons.map(b => b.textContent)).toEqual(["Verify Draft", "Send"]);
  await user.click(send);
  expect(sendSpy).not.toHaveBeenCalled();
  await edit("We will refund your fee tomorrow.");
  await check();
  await waitFor(() => expect(verify).toHaveBeenCalledTimes(1));
  await screen.findByLabelText("Pre-Send Check results");
  expect(send).toBeDisabled();
  await edit("An official transcript costs $13 for each copy.");
  await check();
  await waitFor(() => expect(send).toBeEnabled());
  await edit("An official transcript costs $13 for each copy. Wrong claim.");
  expect(send).toBeDisabled();
  await edit("An official transcript costs $13 for each copy.");
  await check();
  await waitFor(() => expect(send).toBeEnabled());
  verify.mockRejectedValueOnce(new Error("Verification unavailable"));
  await check();
  await screen.findByText("Verification unavailable");
  expect(send).toBeDisabled();
  let resolve!: (result: DraftVerifyResponse) => void;
  verify.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
  await check();
  expect(send).toBeDisabled();
  await edit("Changed while verifying.");
  await act(async () => resolve({ status: "supported", checks: [] }));
  expect(send).toBeDisabled();
  await edit("An official transcript costs $13 for each copy.");
  await check();
  await waitFor(() => expect(send).toBeEnabled());
  expect(sendSpy).not.toHaveBeenCalled();
  await user.click(send);
  expect(sendSpy).toHaveBeenCalledTimes(mode === "demo" ? 1 : 0);
  expect(screen.queryByText("Reply recorded (sandbox)")).not.toBeInTheDocument();
  expect(send).toBeDisabled();
  expect(screen.getByRole("listbox", { name: "Inbox messages" })).toBeVisible();
  expect(screen.queryByRole("region", { name: "Reading pane" })).toBeNull();
  await user.click(send);
  expect(sendSpy).toHaveBeenCalledTimes(mode === "demo" ? 1 : 0);
});
