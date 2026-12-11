import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DemoFixtureClient } from "../../adapters/api/demo";
import { PoliciesView } from "./PoliciesView";

async function openPolicy(title: string, sourceOverride?: string) {
  const client = new DemoFixtureClient();
  if (sourceOverride) {
    const policies = await client.listPolicies();
    vi.spyOn(client, "listPolicies").mockResolvedValue(policies.map((policy) => ({
      ...policy, url: sourceOverride,
    })));
  }
  render(<PoliciesView apiClient={client} />);
  await userEvent.click(await screen.findByRole("button", { name: title }));
}

describe("Policy source reader", () => {
  it("shows UW's Financial Aid page card with direct access when UW restricts framing", async () => {
    await openPolicy("FAFSA and WASFA dates");
    const source = within(screen.getByRole("region", { name: "Official source" }));
    expect(source.getByText("Key dates")).toBeVisible();
    expect(source.getByText("Page snapshot · Dec 10, 2026")).toBeVisible();
    const link = source.getByRole("link", { name: /open official source/i });
    expect(link.querySelector("img")).not.toBeNull();
    expect(source.getByText("www.washington.edu")).toBeVisible();
    expect(source.getByRole("link", { name: /open official source/i })).toHaveAttribute("target", "_blank");
    expect(document.querySelector("iframe")).toBeNull();
  });

  it("embeds the checked Registrar page and retains a direct external link", async () => {
    await openPolicy("Official transcripts");
    const frame = screen.getByTitle("Official website: FAQs for UW Transcripts and Parchment");
    expect(frame).toHaveAttribute("src", "https://registrar.washington.edu/transcripts/pt-faqs/");
    expect(frame).toHaveAttribute("sandbox");
    expect(frame).toHaveAttribute("referrerpolicy", "no-referrer");
    expect(screen.getByRole("link", { name: /open official source/i })).toHaveAttribute("href", frame.getAttribute("src"));
  });

  it("keeps a customized safe URL external without embedding it as a checked page", async () => {
    const href = "https://www.washington.edu/another-policy/";
    await openPolicy("Official transcripts", href);
    expect(screen.getByRole("link", { name: /open official source/i })).toHaveAttribute("href", href);
    expect(document.querySelector("iframe")).toBeNull();
  });

  it("omits the source viewer for a non-web URL", async () => {
    await openPolicy("Official transcripts", "javascript:void(0)");
    expect(screen.queryByRole("region", { name: "Official source" })).toBeNull();
    expect(document.querySelector("iframe")).toBeNull();
  });
});
