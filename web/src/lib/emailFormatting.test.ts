import { describe, expect, it } from "vitest";
import { emailBody, formatEmailReply } from "./emailFormatting";
import { formatInsertText } from "../hooks/useCopilot";
import { DemoFixtureClient } from "../adapters/api/demo";
import type { AnalyzeEmailResponse } from "../types/domain";

const body = "An official transcript costs $13 for each copy.\n\nKeep the original conditions.";
const formatted = `Hi,\n\n${body}\n\nBest wishes,\nHusky Help Desk`;

describe("standard email formatting", () => {
  it("preserves body paragraphs, formats once, and keeps empty drafts empty", () => {
    expect(formatEmailReply(body)).toBe(formatted);
    expect(formatEmailReply(formatted)).toBe(formatted);
    expect(formatEmailReply(formatted.replaceAll("\n", "\r\n"))).toBe(formatted);
    expect(emailBody(formatted)).toBe(body);
    expect(formatEmailReply(" ")).toBe("");
    expect(formatInsertText(formatted, null, false)).toBe(formatted);
  });

  it("keeps the signature last when inserting a bilingual reply", () => {
    const record = { native_summary: { language: "Spanish", summary: "Resumen.", disclaimer: "English is binding." } } as AnalyzeEmailResponse;
    expect(formatInsertText(formatted, record, true)).toBe(
      `Hi,\n\n${body}\n\n---\nSpanish Summary (English is binding.):\nResumen.\n\nBest wishes,\nHusky Help Desk`,
    );
  });

  it("Demo verification checks body claims without treating the template as a claim", async () => {
    const client = new DemoFixtureClient();
    const out = await client.verifyDraft({
      draft_text: "Hi,\n\nAn official transcript costs $13 for each copy. Pickup is free.\n\nBest wishes,\nHusky Help Desk",
    });
    expect(out.checks.map(c => c.claim)).toEqual([
      "An official transcript costs $13 for each copy.", "Pickup is free.",
    ]);
    expect(out.status).toBe("needs_review");
    const changed = await client.verifyDraft({ draft_text: "Hi,\n\nBest wishes,\nHusky Help Desk approves your waiver." });
    expect(changed.status).toBe("needs_review");
    expect(changed.checks.some(c => c.claim.includes("approves your waiver"))).toBe(true);
  });
});
