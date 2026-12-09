import { useState, type FormEvent } from "react";
import { motion } from "motion/react";
import { X } from "@phosphor-icons/react";
import {
  OFFICE_LABELS,
  type Decision,
  type EmailRecord,
  type Office,
  type ReviewStatus,
  type ReviewUpdateRequest,
} from "../../types/domain";

interface ReviewPopoverProps {
  record: EmailRecord;
  draftText: string;
  saving: boolean;
  onClose: () => void;
  onSubmit: (req: ReviewUpdateRequest) => Promise<unknown>;
}

const OFFICES = Object.keys(OFFICE_LABELS) as Office[];
const DECISION_LABELS: Record<Decision, string> = {
  answered: "Auto-Draft",
  human: "Needs Staff",
  refused: "Refused",
};

export function ReviewPopover({
  record,
  draftText,
  saving,
  onClose,
  onSubmit,
}: ReviewPopoverProps) {
  const [status, setStatus] = useState<ReviewStatus>(
    record.review_status === "pending" ? "approved" : record.review_status,
  );
  const [overrideDecision, setOverrideDecision] = useState<Decision | "">(
    record.override_decision ?? "",
  );
  const [overrideOffice, setOverrideOffice] = useState<Office | "">(
    record.override_office ?? "",
  );
  const [note, setNote] = useState("");

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const payload: ReviewUpdateRequest = {
      review_status: status,
      override_decision: overrideDecision || null,
      override_office: overrideOffice || null,
      note: note.trim(),
    };
    if (status === "edited") {
      payload.final_reply = draftText;
    }
    const res = await onSubmit(payload);
    if (res) onClose();
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 6, scale: 0.98 }}
      transition={{ type: "spring", stiffness: 480, damping: 36 }}
      role="dialog"
      aria-label="Flag or override triage"
      className="apple-glass-popover absolute right-3 bottom-16 left-3 z-30 rounded-[16px] p-4"
    >
      <div className="mb-3 flex items-center justify-between">
        <span
          className="font-display text-[13px] font-semibold"
          style={{ color: "var(--ink-primary)" }}
        >
          Review &amp; Override
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close review panel"
          className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-[var(--bg-hover)]"
          style={{ color: "var(--ink-muted)" }}
        >
          <X weight="duotone" className="h-4 w-4" />
        </button>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-[11.5px] font-medium" style={{ color: "var(--ink-muted)" }}>
          Review status
          <select
            aria-label="Review status"
            value={status}
            onChange={(e) => setStatus(e.target.value as ReviewStatus)}
            className="apple-recessed-well h-8.5 rounded-[8px] px-2.5 text-[12.5px] outline-none"
            style={{ color: "var(--ink-primary)" }}
          >
            <option value="approved">Approved</option>
            <option value="edited">Edited (save draft)</option>
            <option value="flagged">Flagged (needs lead review)</option>
            <option value="pending">Pending</option>
          </select>
          <span className="text-[10.5px] font-normal" style={{ color: "var(--ink-muted)" }}>
            Records staff triage review only — does not approve policy exceptions or send email.
          </span>
        </label>

        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-[11.5px] font-medium" style={{ color: "var(--ink-muted)" }}>
            Override decision
            <select
              aria-label="Override decision"
              value={overrideDecision}
              onChange={(e) => setOverrideDecision(e.target.value as Decision | "")}
              className="apple-recessed-well h-8.5 rounded-[8px] px-2 text-[12px] outline-none"
              style={{ color: "var(--ink-primary)" }}
            >
              <option value="">Keep ({DECISION_LABELS[record.decision]})</option>
              <option value="answered">Auto-Draft</option>
              <option value="human">Needs Staff</option>
              <option value="refused">Refused</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 text-[11.5px] font-medium" style={{ color: "var(--ink-muted)" }}>
            Override office
            <select
              aria-label="Override office"
              value={overrideOffice}
              onChange={(e) => setOverrideOffice(e.target.value as Office | "")}
              className="apple-recessed-well h-8.5 rounded-[8px] px-2 text-[12px] outline-none"
              style={{ color: "var(--ink-primary)" }}
            >
              <option value="">Keep ({OFFICE_LABELS[record.office]})</option>
              {OFFICES.map((office) => (
                <option key={office} value={office}>
                  {OFFICE_LABELS[office]}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="flex flex-col gap-1 text-[11.5px] font-medium" style={{ color: "var(--ink-muted)" }}>
          Review note
          <input
            type="text"
            aria-label="Review note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Why are you overriding or approving?"
            className="apple-recessed-well h-8.5 rounded-[8px] px-2.5 text-[12.5px] outline-none"
            style={{ color: "var(--ink-primary)" }}
          />
        </label>

        <div className="mt-1 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="apple-btn-secondary h-8 cursor-pointer rounded-[8px] px-3 text-[12px] font-medium"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="apple-btn-primary h-8 cursor-pointer rounded-[8px] px-3.5 text-[12px] font-semibold disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save review"}
          </button>
        </div>
      </form>
    </motion.div>
  );
}
