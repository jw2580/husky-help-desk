import { useMemo } from "react";
import { motion } from "motion/react";
import { segmentPrivateData } from "../../lib/privacyXray";
import { countPrivateDataItems, type PrivateData } from "../../types/domain";
import { StudentRequests } from "../copilot/EmailIntake";

interface PrivacyXrayBodyProps {
  body: string;
  redactedText: string;
  privateData: PrivateData;
  redacted: boolean;
  requestHighlights?: string[];
  loading?: boolean;
}

/**
 * Clean-paper SF Pro typography by default.
 * Toggling "Redacted view" presents a subtle recessed archival container with
 * tactile charcoal stamps showing exactly what downstream policy lookup receives.
 */
export function PrivacyXrayBody({
  body,
  redactedText,
  privateData,
  redacted,
  requestHighlights,
  loading = false,
}: PrivacyXrayBodyProps) {
  const totalPrivate = countPrivateDataItems(privateData);
  const scan = useMemo(() => segmentPrivateData(body, privateData), [body, privateData]);

  if (!redacted) {
    return (
      <div className="select-text" aria-busy={loading}>
        <p
          className="m-0 text-[15px] leading-[1.72] tracking-[-0.008em] whitespace-pre-wrap"
          style={{ color: "var(--ink-primary)" }}
        >
          <StudentRequests body={body} quotes={requestHighlights} />
        </p>
      </div>
    );
  }

  const maskedBody = scan.segments.map((segment) => segment.token ?? segment.text).join("");
  // The API may include a subject line or translate the message before policy lookup.
  const matchesProcessedBody = redactedText === maskedBody || redactedText.endsWith(`\n${maskedBody}`);

  if (!redactedText.trim() || scan.unmatchedCount > 0 || !matchesProcessedBody) {
    return (
      <div
        aria-label="Redacted email view"
        className="rounded-[12px] p-4 select-text"
        style={{
          background: "var(--bg-subtle)",
          boxShadow: "inset 0 0 0 0.5px var(--border-hairline)",
        }}
      >
        <p
          className="mt-0 mb-2 text-[11.5px] font-medium"
          style={{ color: "var(--ink-muted)" }}
        >
          Redacted view
        </p>
        <p
          className="font-mono-meta m-0 text-[13.5px] leading-[1.72] whitespace-pre-wrap"
          style={{ color: "var(--ink-primary)" }}
        >
          {redactedText.trim() ? redactedText : "Redacted text is unavailable."}
        </p>
      </div>
    );
  }

  return (
    <div
      aria-label="Redacted email view"
      className="rounded-[12px] p-4 select-text"
      style={{
        background: "var(--bg-subtle)",
        boxShadow: "inset 0 0 0 0.5px var(--border-hairline)",
      }}
    >
      <p
        className="mt-0 mb-2.5 text-[11.5px] font-medium"
        style={{ color: "var(--ink-muted)" }}
      >
        {totalPrivate > 0
          ? `Redacted view · ${totalPrivate} detail${totalPrivate === 1 ? "" : "s"} hidden`
          : "Redacted view · no personal details found"}
      </p>
      <p
        className="m-0 text-[15px] leading-[1.72] tracking-[-0.008em] whitespace-pre-wrap"
        style={{ color: "var(--ink-primary)" }}
      >
        {scan.segments.map((seg, idx) => {
          if (!seg.token) {
            return <span key={`p-${idx}`}>{seg.text}</span>;
          }
          return (
            <motion.span
              key={`r-${idx}`}
              initial={{ opacity: 0.35, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.16 }}
              title={`${seg.label} hidden before policy lookup`}
              className="font-mono-meta mx-0.5 inline-block rounded-[5px] px-1.5 py-[1px] align-baseline text-[12px] font-medium"
              style={{
                background: "var(--redact-bg)",
                color: "var(--redact-ink)",
                boxShadow: "inset 0 0.5px 0 rgba(255, 255, 255, 0.16)",
              }}
            >
              {seg.token}
            </motion.span>
          );
        })}
      </p>
    </div>
  );
}
