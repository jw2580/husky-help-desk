import { useEffect, useRef, useState } from "react";
import { ArrowElbowDownLeft, Check, CircleNotch, PaperPlaneTilt, ShieldCheck } from "@phosphor-icons/react";
import type { Decision } from "../../types/domain";

interface ActionBarProps {
  decision: Decision;
  verifying: boolean;
  verified?: boolean;
  demoSend?: boolean;
  sent?: boolean;
  canInsert: boolean;
  savingReview?: boolean;
  onInsert: () => void;
  onVerify: () => void;
  onDismissRefused?: () => void;
}

export function ActionBar({ decision, verifying, verified = false, demoSend = false,
  sent = false, canInsert, savingReview = false, onInsert, onVerify, onDismissRefused,
}: ActionBarProps) {
  const [insertedPulse, setInsertedPulse] = useState(false);
  const pulseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
  }, []);
  const isRefused = decision === "refused";
  const disabled = !canInsert || (demoSend && (!verified || verifying || sent));
  const label = demoSend ? "Send" : isRefused ? "Insert Refusal" : "Insert into Outlook";
  const handleClick = () => {
    if (disabled) return;
    onInsert();
    if (demoSend) return;
    setInsertedPulse(true);
    if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
    pulseTimerRef.current = setTimeout(() => setInsertedPulse(false), 1150);
  };
  return (
    <footer translate="no" lang="en" className="notranslate flex flex-col items-stretch gap-3 border-t px-3 py-3" style={{ borderColor: "var(--divider)" }}>
      {(demoSend || !isRefused) && (
        <button type="button" disabled={verifying || !canInsert} onClick={onVerify}
          className="apple-btn-secondary inline-flex h-[48px] cursor-pointer items-center justify-center gap-2 rounded-[10px] px-4 text-[15px] font-semibold disabled:cursor-not-allowed disabled:opacity-45"
          style={{
            minHeight: 48,
            fontSize: 15,
            background: "var(--accent-soft)",
            border: "1px solid var(--accent-border)",
            color: "var(--uw-purple)",
            boxShadow: "0 1px 2px rgba(31, 26, 36, 0.06)",
          }}
          title="Check every sentence against official UW policies">
          {verifying ? <CircleNotch weight="regular" size={22} className="shrink-0 animate-spin" /> : <ShieldCheck weight="regular" size={22} className="shrink-0" aria-hidden="true" />}
          {verifying ? "Checking…" : "Verify Draft"}
        </button>
      )}
      <button type="button" disabled={disabled} onClick={handleClick} aria-label={label}
        className="apple-btn-primary inline-flex h-[48px] cursor-pointer items-center justify-center gap-2 rounded-[10px] px-4 text-[15px] font-semibold disabled:cursor-not-allowed"
        style={{
          minHeight: 48,
          fontSize: 15,
          background: disabled
            ? "color-mix(in srgb, var(--ink-muted) 20%, var(--bg-control))"
            : "var(--btn-primary-bg)",
          color: disabled ? "var(--ink-muted)" : "#ffffff",
          border: disabled ? "1px solid var(--border-strong)" : "1px solid var(--btn-primary-bg)",
          boxShadow: disabled ? "none" : "var(--btn-primary-shadow)",
        }}
        title={demoSend ? "Record reply in the demo mailbox; no email is sent" : "Insert draft into Outlook Reply composer"}>
        {demoSend ? <PaperPlaneTilt weight="regular" size={22} className="shrink-0" /> : insertedPulse ? <Check className="h-4 w-4" /> : <ArrowElbowDownLeft className="h-4 w-4" />}
        {demoSend ? (sent ? "Sent" : "Send") : insertedPulse ? "Inserted" : label}
      </button>
      {!demoSend && isRefused && onDismissRefused && (
        <button type="button" disabled={savingReview} onClick={onDismissRefused}
          className="apple-btn-secondary h-[36px] rounded-[9px] text-[12.5px] disabled:opacity-45"
          title="Mark blocked request handled without sending a reply">Dismiss</button>
      )}
    </footer>
  );
}
