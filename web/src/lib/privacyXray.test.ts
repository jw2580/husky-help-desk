import { describe, expect, it } from "vitest";
import { alignDraftClaims, removeSpanFromDraft, segmentPrivateData } from "./privacyXray";

describe("privacyXray helpers", () => {
  it("scrubs longest Private Data span first and avoids partial word matches", () => {
    const res = segmentPrivateData(
      "Hi, I am Maya Chen (phone 206-555-0148). Read online forms for Lin.",
      {
        names: ["Maya", "Maya Chen", "Lin"],
        student_numbers: [],
        phones: ["206-555-0148"],
        emails: [],
      },
    );
    const tokens = res.segments.filter((s) => s.token);
    expect(tokens.map((t) => [t.text, t.token])).toEqual([
      ["Maya Chen", "[NAME]"],
      ["206-555-0148", "[PHONE]"],
      ["Lin", "[NAME]"],
    ]);
    // "Maya" was subsumed inside "Maya Chen" (so unmatchedCount reports entry 2 wasn't standalone).
    expect(res.segments.some((s) => s.text.includes("online") && !s.token)).toBe(true);
  });

  it("reports unmatched entries when text lacks a verbatim match", () => {
    const res = segmentPrivateData("Hi, please check my account.", {
      names: ["Sam Lee"],
      student_numbers: ["1234567"],
      phones: [],
      emails: [],
    });
    expect(res.matchedCount).toBe(0);
    expect(res.unmatchedCount).toBe(2);
  });

  it("aligns inline Pre-Send Check claims and splices removed sentences cleanly", () => {
    const draft = "Transcripts cost $13. We refund fees instantly. Thank you.";
    const aligned = alignDraftClaims(draft, [
      { claim: "Transcripts cost $13.", status: "supported", matched_policies: [] },
      { claim: "We refund fees instantly.", status: "unsupported", matched_policies: [] },
    ]);
    const claims = aligned.segments.filter((s) => s.kind === "claim");
    expect(claims).toHaveLength(2);
    expect(aligned.unmatched).toHaveLength(0);

    const bad = claims[1];
    expect(bad.kind).toBe("claim");
    if (bad.kind === "claim") {
      expect(removeSpanFromDraft(draft, bad.start, bad.end)).toBe(
        "Transcripts cost $13. Thank you.",
      );
    }
  });
});
