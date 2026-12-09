import { useState, type ChangeEvent, type FormEvent } from "react";
import { CircleNotch, X } from "@phosphor-icons/react";
import { SAMPLE_EMAILS } from "../../data/sampleEmails";
import type { ActiveEmail } from "../../types/domain";

function parseEmailBatch(raw: string): ActiveEmail[] {
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error("Expected a non-empty JSON array of email objects.");
  }
  return parsed.map((item, idx) => {
    if (!item || typeof item !== "object") {
      throw new Error(`Item #${idx + 1} is not an object.`);
    }
    const obj = item as Record<string, unknown>;
    for (const field of ["time", "email_id", "subject", "body"] as const) {
      if (typeof obj[field] !== "string") {
        throw new Error(`Item #${idx + 1} is missing string field "${field}".`);
      }
    }
    return {
      time: obj.time as string,
      email_id: obj.email_id as string,
      subject: obj.subject as string,
      body: obj.body as string,
    };
  });
}

interface BatchImportModalProps {
  open: boolean;
  onClose: () => void;
  onImport: (emails: ActiveEmail[]) => Promise<void>;
}

export function BatchImportModal({ open, onClose, onImport }: BatchImportModalProps) {
  const [rawText, setRawText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRawText(await file.text());
    setError(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    let batch: ActiveEmail[];
    try {
      batch = parseEmailBatch(rawText);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid JSON batch.");
      return;
    }
    setSubmitting(true);
    try {
      await onImport(batch);
      setRawText("");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Batch import failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/22 p-4 backdrop-blur-[4px]"
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-label="Import batch emails"
        onSubmit={(e) => void handleSubmit(e)}
        className="apple-glass-popover w-full max-w-lg rounded-[18px] p-5"
      >
        <div className="mb-4 flex items-start justify-between">
          <div>
            <h2
              className="font-display m-0 text-[16px] font-semibold"
              style={{ color: "var(--ink-primary)" }}
            >
              Batch JSON Import
            </h2>
            <p className="mt-0.5 mb-0 text-[12px]" style={{ color: "var(--ink-muted)" }}>
              Pre-triage a JSON array of incoming student emails.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import modal"
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: "var(--ink-muted)" }}
          >
            <X weight="duotone" className="h-4 w-4" />
          </button>
        </div>

        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[12px]">
          <input
            type="file"
            accept=".json,application/json"
            onChange={(e) => void handleFile(e)}
            className="text-[12px]"
          />
          <button
            type="button"
            onClick={() => {
              const sample = SAMPLE_EMAILS.map(({ time, email_id, subject, body }) => ({
                time,
                email_id,
                subject,
                body,
              }));
              setRawText(JSON.stringify(sample, null, 2));
              setError(null);
            }}
            className="cursor-pointer rounded-full px-3 py-1 text-[12px] font-medium transition-opacity hover:opacity-85"
            style={{ background: "var(--accent-soft)", color: "var(--outlook-brand)" }}
          >
            Load sample testing.json
          </button>
        </div>

        <label className="flex flex-col gap-1.5 text-[12px] font-medium" style={{ color: "var(--ink-secondary)" }}>
          Email batch JSON
          <textarea
            rows={8}
            aria-label="Email batch JSON"
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder='[{"time":"2026-12-08 09:00","email_id":"student@example.com","subject":"...","body":"..."}]'
            className="font-mono-meta apple-recessed-well hhd-scroll rounded-[10px] p-3 text-[11.5px] outline-none"
            style={{ color: "var(--ink-primary)" }}
          />
        </label>

        {error && (
          <p className="mt-2.5 mb-0 text-[12px] font-medium" style={{ color: "var(--refused-ink)" }}>
            {error}
          </p>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="apple-btn-secondary h-8.5 cursor-pointer rounded-[9px] px-3.5 text-[12.5px] font-medium"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || !rawText.trim()}
            className="apple-btn-primary inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-[9px] px-4 text-[12.5px] font-semibold disabled:opacity-50"
          >
            {submitting && <CircleNotch weight="duotone" className="h-3.5 w-3.5 animate-spin" />}
            {submitting ? "Analyzing..." : "Run batch import"}
          </button>
        </div>
      </form>
    </div>
  );
}

interface SimulateEmailModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (email: ActiveEmail) => Promise<void>;
}

export function SimulateEmailModal({ open, onClose, onCreate }: SimulateEmailModalProps) {
  const [sender, setSender] = useState("alex.kim@example.com");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !body.trim()) {
      setError("Subject and message body are required.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onCreate({
        email_id: sender.trim() || "student@example.com",
        time: new Date().toISOString().slice(0, 16).replace("T", " "),
        subject: subject.trim(),
        body: body.trim(),
      });
      setSubject("");
      setBody("");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not analyze incoming email.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/22 p-4 backdrop-blur-[4px]"
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-label="Simulate incoming student email"
        onSubmit={(e) => void handleSubmit(e)}
        className="apple-glass-popover w-full max-w-md rounded-[18px] p-5"
      >
        <div className="mb-4 flex items-start justify-between">
          <div>
            <h2
              className="font-display m-0 text-[16px] font-semibold"
              style={{ color: "var(--ink-primary)" }}
            >
              Simulate incoming email
            </h2>
            <p className="mt-0.5 mb-0 text-[12px]" style={{ color: "var(--ink-muted)" }}>
              Test live local redaction and policy triage on a new message.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close new email modal"
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: "var(--ink-muted)" }}
          >
            <X weight="duotone" className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-[12px] font-medium" style={{ color: "var(--ink-secondary)" }}>
            From (student email)
            <input
              type="email"
              value={sender}
              onChange={(e) => setSender(e.target.value)}
              className="apple-recessed-well h-9 rounded-[9px] px-3 text-[13px] outline-none"
              style={{ color: "var(--ink-primary)" }}
            />
          </label>
          <label className="flex flex-col gap-1 text-[12px] font-medium" style={{ color: "var(--ink-secondary)" }}>
            Subject
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g. Duo new phone setup"
              className="apple-recessed-well h-9 rounded-[9px] px-3 text-[13px] outline-none"
              style={{ color: "var(--ink-primary)" }}
            />
          </label>
          <label className="flex flex-col gap-1 text-[12px] font-medium" style={{ color: "var(--ink-secondary)" }}>
            Message body
            <textarea
              rows={5}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Include a name, phone number (206-555-0199), or 7-digit ID to test Redacted view."
              className="apple-recessed-well rounded-[10px] p-3 text-[13px] leading-relaxed outline-none"
              style={{ color: "var(--ink-primary)" }}
            />
          </label>
        </div>

        {error && (
          <p className="mt-2.5 mb-0 text-[12px] font-medium" style={{ color: "var(--refused-ink)" }}>
            {error}
          </p>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="apple-btn-secondary h-8.5 cursor-pointer rounded-[9px] px-3.5 text-[12.5px] font-medium"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || !subject.trim() || !body.trim()}
            className="apple-btn-primary inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-[9px] px-4 text-[12.5px] font-semibold disabled:opacity-50"
          >
            {submitting && <CircleNotch weight="duotone" className="h-3.5 w-3.5 animate-spin" />}
            {submitting ? "Receiving..." : "Receive & Triage"}
          </button>
        </div>
      </form>
    </div>
  );
}
