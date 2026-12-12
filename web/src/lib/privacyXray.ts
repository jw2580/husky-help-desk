import type { DraftCheckItem, PrivateData } from "../types/domain";

export interface PrivacySegment {
  text: string;
  token?: "[NAME]" | "[STUDENT_NUMBER]" | "[PHONE]" | "[EMAIL]";
  label?: string;
}

export interface PrivacyXrayResult {
  segments: PrivacySegment[];
  matchedCount: number;
  unmatchedCount: number;
}

function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Single-pass longest-first scan highlighting/scrubbing verbatim Private Data spans.
 * Reports unmatchedCount so callers can safely fall back to record.redacted_text
 * whenever a backend-detected detail was reformatted or translated.
 */
export function segmentPrivateData(text: string, privateData: PrivateData): PrivacyXrayResult {
  const entries: Array<{
    value: string;
    token: NonNullable<PrivacySegment["token"]>;
    label: string;
  }> = [];

  const pushUnique = (
    items: string[],
    token: NonNullable<PrivacySegment["token"]>,
    label: string,
    minLen = 1,
  ) => {
    for (const raw of items) {
      const value = raw.trim();
      if (value.length < minLen) continue;
      if (!entries.some((e) => e.value.toLowerCase() === value.toLowerCase() && e.token === token)) {
        entries.push({ value, token, label });
      }
    }
  };

  pushUnique(privateData.names, "[NAME]", "Name", 2);
  pushUnique(privateData.student_numbers, "[STUDENT_NUMBER]", "Student ID");
  pushUnique(privateData.phones, "[PHONE]", "Phone");
  pushUnique(privateData.emails, "[EMAIL]", "Email");

  if (!text || entries.length === 0) {
    return {
      segments: text ? [{ text }] : [],
      matchedCount: 0,
      unmatchedCount: entries.length,
    };
  }

  // Sort longest-first so "Maya Chen" beats "Maya".
  entries.sort((a, b) => b.value.length - a.value.length);

  type SpanMatch = {
    start: number;
    end: number;
    entryIndex: number;
    token: NonNullable<PrivacySegment["token"]>;
    label: string;
  };
  const candidates: SpanMatch[] = [];

  entries.forEach((entry, entryIndex) => {
    const escaped = escapeRegExp(entry.value);
    const wordStart = /^\w/.test(entry.value) ? "\\b" : "";
    const wordEnd = /\w$/.test(entry.value) ? "\\b" : "";
    const re = new RegExp(`${wordStart}${escaped}${wordEnd}`, "gi");
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (m[0].length === 0) break;
      candidates.push({
        start: m.index,
        end: m.index + m[0].length,
        entryIndex,
        token: entry.token,
        label: entry.label,
      });
    }
  });

  // Earliest start wins; on tie, longest span wins.
  candidates.sort((a, b) => a.start - b.start || b.end - a.end);

  const chosen: SpanMatch[] = [];
  let cursor = 0;
  const matchedEntries = new Set<number>();
  for (const span of candidates) {
    if (span.start < cursor) continue;
    chosen.push(span);
    matchedEntries.add(span.entryIndex);
    cursor = span.end;
  }

  const segments: PrivacySegment[] = [];
  let pos = 0;
  for (const span of chosen) {
    if (span.start > pos) {
      segments.push({ text: text.slice(pos, span.start) });
    }
    segments.push({
      text: text.slice(span.start, span.end),
      token: span.token,
      label: span.label,
    });
    pos = span.end;
  }
  if (pos < text.length) {
    segments.push({ text: text.slice(pos) });
  }

  return {
    segments,
    matchedCount: matchedEntries.size,
    unmatchedCount: entries.length - matchedEntries.size,
  };
}

export type InlineDraftSegment =
  | { kind: "text"; text: string }
  | {
      kind: "claim";
      text: string;
      check: DraftCheckItem;
      checkIndex: number;
      start: number;
      end: number;
    };

export interface AlignedDraftClaims {
  segments: InlineDraftSegment[];
  unmatched: Array<{ check: DraftCheckItem; checkIndex: number }>;
}

/**
 * Aligns Pre-Send Check claim strings onto the plain reply draft text preserving newlines.
 * Exact match first, then whitespace-normalized regex fallback.
 */
export function alignDraftClaims(
  draftText: string,
  checks: DraftCheckItem[],
): AlignedDraftClaims {
  if (!draftText || checks.length === 0) {
    return {
      segments: draftText ? [{ kind: "text", text: draftText }] : [],
      unmatched: checks.map((check, checkIndex) => ({ check, checkIndex })),
    };
  }

  const matched: Array<{
    start: number;
    end: number;
    check: DraftCheckItem;
    checkIndex: number;
  }> = [];
  const unmatched: Array<{ check: DraftCheckItem; checkIndex: number }> = [];
  let searchFrom = 0;

  checks.forEach((check, checkIndex) => {
    const trimmed = check.claim.trim();
    if (!trimmed) return;

    let start = draftText.indexOf(trimmed, searchFrom);
    let end = start >= 0 ? start + trimmed.length : -1;

    if (start < 0) {
      // Allow finding earlier if claims came back reordered, avoiding overlaps.
      const anyIdx = draftText.indexOf(trimmed);
      if (anyIdx >= 0 && !matched.some((m) => anyIdx < m.end && anyIdx + trimmed.length > m.start)) {
        start = anyIdx;
        end = anyIdx + trimmed.length;
      }
    }

    if (start < 0) {
      // Whitespace-normalized fallback.
      const pattern = trimmed
        .split(/\s+/)
        .map(escapeRegExp)
        .join("\\s+");
      const re = new RegExp(pattern, "g");
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(draftText)) !== null) {
        const s = m.index;
        const e = s + m[0].length;
        if (!matched.some((item) => s < item.end && e > item.start)) {
          start = s;
          end = e;
          break;
        }
      }
    }

    if (start >= 0 && end > start) {
      matched.push({ start, end, check, checkIndex });
      if (end > searchFrom) searchFrom = end;
    } else {
      unmatched.push({ check, checkIndex });
    }
  });

  matched.sort((a, b) => a.start - b.start);

  const segments: InlineDraftSegment[] = [];
  let pos = 0;
  for (const item of matched) {
    if (item.start > pos) {
      segments.push({ kind: "text", text: draftText.slice(pos, item.start) });
    }
    segments.push({
      kind: "claim",
      text: draftText.slice(item.start, item.end),
      check: item.check,
      checkIndex: item.checkIndex,
      start: item.start,
      end: item.end,
    });
    pos = item.end;
  }
  if (pos < draftText.length) {
    segments.push({ kind: "text", text: draftText.slice(pos) });
  }

  return { segments, unmatched };
}

/** Splices a claim span out of draftText cleanly without leaving double spaces. */
export function removeSpanFromDraft(draftText: string, start: number, end: number): string {
  const before = draftText.slice(0, start);
  const after = draftText.slice(end);
  if (before.endsWith(" ") && after.startsWith(" ")) {
    return `${before}${after.slice(1)}`.trim();
  }
  if (before === "" || before.endsWith("\n")) {
    return `${before}${after.replace(/^[ \t]+/, "")}`.trim();
  }
  if (after === "" || after.startsWith("\n")) {
    return `${before.replace(/[ \t]+$/, "")}${after}`.trim();
  }
  return `${before.trimEnd()} ${after.trimStart()}`.trim();
}
