import { ArrowElbowDownLeft, CircleNotch, PaperPlaneTilt, ShieldCheck } from "@phosphor-icons/react";
import type { Decision } from "../../types/domain";

interface ActionBarProps {
  decision: Decision;
  verifying: boolean;
  verificationStatus?: "not_verified" | "stale" | "supported" | "needs_review";
  demoSend?: boolean;
  sent?: boolean;
  canInsert: boolean;
  savingReview?: boolean;
  onInsert: () => void;
  onVerify: () => void;
  onDismissRefused?: () => void;
}

export function ActionBar({ decision, verifying, demoSend = false,
  verificationStatus = "not_verified", sent = false, canInsert, savingReview = false, onInsert, onVerify, onDismissRefused,
}: ActionBarProps) {
  const isRefused = decision === "refused";
  const disabled = !canInsert || verifying || (demoSend && sent);
  const label = demoSend ? "Send" : isRefused ? "Insert Refusal" : "Insert into Outlook";
  const verificationLabel = verifying ? "Checking…" : {
    not_verified: "Not verified",
    stale: "Verification out of date",
    supported: "Verified",
    needs_review: "Needs review",
  }[verificationStatus];
  const isVerified = !verifying && verificationStatus === "supported";
  return (
    <footer translate="no" lang="en" className="notranslate flex flex-col items-stretch gap-2 border-t px-3 py-2.5" style={{ borderColor: "var(--divider)" }}>
      {!isRefused && <p role="status" aria-label="Draft verification status" className="m-0 text-[12px]"
        style={{ color: isVerified ? "var(--answered-ink)" : "var(--ink-muted)" }}>
        {verificationLabel}
      </p>}
      {(demoSend || !isRefused) && (
        <button type="button" disabled={verifying || !canInsert} onClick={onVerify}
          className="apple-btn-secondary inline-flex h-[40px] cursor-pointer items-center justify-center gap-2 rounded-[9px] px-3.5 text-[13.5px] font-semibold disabled:cursor-not-allowed disabled:opacity-45"
          style={{
            minHeight: 40,
            fontSize: 13.5,
            background: isVerified ? "var(--bg-surface)" : "var(--accent-soft)",
            border: isVerified ? "1px solid var(--divider)" : "1px solid var(--accent-border)",
            color: isVerified ? "var(--ink-secondary)" : "var(--uw-purple)",
            boxShadow: isVerified ? "none" : "0 1px 2px rgba(31, 26, 36, 0.05)",
          }}
          title="Optional: check the draft against official UW policies">
          {verifying ? <CircleNotch weight="regular" size={18} className="shrink-0 animate-spin" /> : <ShieldCheck weight="regular" size={18} className="shrink-0" aria-hidden="true" />}
          {verifying ? "Checking…" : "Verify Draft"}
        </button>
      )}
      <button type="button" disabled={disabled} onClick={onInsert} aria-label={label}
        className="apple-btn-primary inline-flex h-[40px] cursor-pointer items-center justify-center gap-2 rounded-[9px] px-3.5 text-[13.5px] font-semibold disabled:cursor-not-allowed"
        style={{
          minHeight: 40,
          fontSize: 13.5,
          background: disabled
            ? "color-mix(in srgb, var(--ink-muted) 20%, var(--bg-control))"
            : "var(--btn-primary-bg)",
          color: disabled ? "var(--ink-muted)" : "#ffffff",
          border: disabled ? "1px solid var(--border-strong)" : "1px solid var(--btn-primary-bg)",
          boxShadow: disabled ? "none" : "var(--btn-primary-shadow)",
        }}
        title={demoSend ? "Send reply" : "Insert draft into Outlook, then send it from Outlook"}>
        {demoSend ? <PaperPlaneTilt weight="regular" size={18} className="shrink-0" /> : <ArrowElbowDownLeft className="h-4 w-4" />}
        {demoSend && sent ? "Sent" : label}
      </button>
      <p className="m-0 text-[11px] leading-snug" style={{ color: "var(--ink-muted)" }}>
        {demoSend ? "Verification is optional. Replies stay in this local mailbox."
          : "Verification is optional. Send the reply from Outlook after inserting it."}
      </p>
      {!demoSend && isRefused && onDismissRefused && (
        <button type="button" disabled={savingReview} onClick={onDismissRefused}
          className="apple-btn-secondary h-[36px] rounded-[9px] text-[12.5px] disabled:opacity-45"
          title="Mark blocked request handled without sending a reply">Dismiss</button>
      )}
    </footer>
  );
}
