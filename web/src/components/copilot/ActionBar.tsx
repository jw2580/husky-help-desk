import { useEffect, useRef, useState } from "react";
import { ArrowElbowDownLeft, Check, CircleNotch, Flag } from "@phosphor-icons/react";
import type { Decision } from "../../types/domain";
import { ProofShieldGlyph } from "./AssistantIcons";

interface ActionBarProps {
  decision: Decision;
  verifying: boolean;
  verified?: boolean;
  canInsert: boolean;
  reviewOpen: boolean;
  savingReview?: boolean;
  onInsert: () => void;
  onVerify: () => void;
  onDismissRefused?: () => void;
  onToggleReview: () => void;
}

export function ActionBar({
  decision,
  verifying,
  verified = false,
  canInsert,
  reviewOpen,
  savingReview = false,
  onInsert,
  onVerify,
  onDismissRefused,
  onToggleReview,
}: ActionBarProps) {
  const [insertedPulse, setInsertedPulse] = useState(false);
  const pulseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
    };
  }, []);

  const isRefused = decision === "refused";
  const insertLabel = isRefused ? "Insert Refusal" : "Insert into Outlook";

  const handleInsertClick = () => {
    onInsert();
    setInsertedPulse(true);
    if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
    pulseTimerRef.current = setTimeout(() => setInsertedPulse(false), 1150);
  };

  return (
    <footer
      className="flex items-center gap-2 border-t px-3 py-2.5"
      style={{ borderColor: "var(--divider)" }}
    >
      <button
        type="button"
        disabled={!canInsert}
        onClick={handleInsertClick}
        aria-label={insertLabel}
        className={`${
          isRefused ? "" : "apple-btn-primary"
        } inline-flex h-[36px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[9px] px-3 text-[12.5px] font-semibold text-white transition-colors disabled:cursor-not-allowed disabled:opacity-45`}
        style={
          isRefused
            ? {
                background: "var(--refused-ink)",
                boxShadow: "0 1px 2px rgba(180, 35, 24, 0.25)",
              }
            : undefined
        }
        title="Inserts draft into Outlook Reply composer — never sends automatically"
      >
        {insertedPulse ? (
          <span className="inline-flex items-center gap-1.5">
            <Check weight="bold" className="h-4 w-4 shrink-0" />
            Inserted
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5">
            <ArrowElbowDownLeft weight="duotone" className="h-4 w-4 shrink-0" />
            {insertLabel}
          </span>
        )}
      </button>

      {isRefused && onDismissRefused && (
        <button
          type="button"
          disabled={savingReview}
          onClick={onDismissRefused}
          className="apple-btn-secondary inline-flex h-[36px] cursor-pointer items-center justify-center rounded-[9px] px-3 text-[12.5px] font-medium disabled:opacity-45"
          title="Mark blocked request handled without sending a reply"
        >
          Dismiss
        </button>
      )}

      {!isRefused && (
        <button
          type="button"
          disabled={verifying || !canInsert}
          onClick={onVerify}
          className="apple-btn-secondary inline-flex h-[36px] cursor-pointer items-center justify-center gap-1.5 rounded-[9px] px-3 text-[12.5px] font-medium disabled:cursor-not-allowed disabled:opacity-45"
          style={
            verified && !verifying
              ? {
                  boxShadow:
                    "inset 0 0 0 1px var(--answered-border), var(--shadow-control)",
                }
              : undefined
          }
          title="Check every sentence against official UW policies"
        >
          {verifying ? (
            <CircleNotch weight="duotone" className="h-4 w-4 animate-spin" style={{ color: "var(--uw-purple)" }} />
          ) : (
            <span className="inline-flex" style={{ color: "var(--answered-ink)" }}>
              <ProofShieldGlyph className="h-4 w-4" />
            </span>
          )}
          <span style={{ color: verified && !verifying ? "var(--answered-ink)" : undefined }}>
            {verifying ? "Checking…" : "Verify Draft"}
          </span>
        </button>
      )}

      <button
        type="button"
        onClick={onToggleReview}
        aria-label="Flag / Override"
        aria-expanded={reviewOpen}
        className="apple-btn-secondary inline-flex h-[36px] w-[36px] shrink-0 cursor-pointer items-center justify-center rounded-[9px]"
        style={
          reviewOpen
            ? {
                background: "var(--bg-selected-tint)",
                color: "var(--uw-purple)",
              }
            : undefined
        }
        title="Approve, flag, or override triage"
      >
        <Flag weight="duotone" className="h-4 w-4" />
      </button>
    </footer>
  );
}
