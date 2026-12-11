import { useEffect, useRef, useState } from "react";
import { X } from "@phosphor-icons/react";
import "./history-sheet.css";
import type { CopilotApiClient } from "../../adapters/api/types";
import type { HistoryGroupBy, HistorySummary } from "../../types/domain";

const GROUP_LABELS: Record<HistoryGroupBy, string> = {
  office: "UW office",
  policy: "Cited policy",
  day: "Day",
  month: "Month",
  year: "Year",
  language: "Language",
  decision: "Decision",
  fact_check: "Fact-check result",
};

function HistoryCounts({ apiClient, groupBy, onRetry }: {
  apiClient: CopilotApiClient;
  groupBy: HistoryGroupBy;
  onRetry: () => void;
}) {
  const [report, setReport] = useState<HistorySummary | "error" | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    apiClient.getHistorySummary(groupBy, controller.signal).then(
      (summary) => { if (!controller.signal.aborted) setReport(summary); },
      () => { if (!controller.signal.aborted) setReport("error"); },
    );
    return () => controller.abort();
  }, [apiClient, groupBy]);

  if (report === "error") {
    return (
      <div role="alert" className="flex items-center justify-between gap-3 py-4 text-[13px]">
        Could not load the history summary.
        <button type="button" onClick={onRetry} className="apple-btn-secondary rounded-lg px-3 py-1.5">
          Retry
        </button>
      </div>
    );
  }
  if (!report) return <p role="status" className="my-4 text-[13px]">Loading history summary…</p>;

  return (
    <>
      {report.total === 0 ? (
        <p className="my-4 text-[13px] text-[var(--ink-secondary)]">No batch emails to summarize yet.</p>
      ) : (
        <div className="studio-history-table hhd-scroll max-h-[45dvh] overflow-y-auto">
          <table aria-label="History counts" className="w-full border-collapse text-left text-[13px]">
            <thead className="sticky top-0 bg-[var(--bg-subtle-solid)] text-[12px] text-[var(--ink-secondary)]">
              <tr>
                <th scope="col" className="px-3 py-2 font-semibold">{GROUP_LABELS[groupBy]}</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Emails</th>
              </tr>
            </thead>
            <tbody>
              {report.buckets.map(({ label, count }) => (
                <tr key={label} className="border-t border-[var(--divider)]">
                  <th scope="row" className="px-3 py-2 font-normal">{label}</th>
                  <td className="px-3 py-2 text-right tabular-nums">
                    <span className="studio-count">
                      <span className="studio-count-track" aria-hidden="true">
                        <span style={{ width: `${Math.min(100, 100 * count / report.total)}%` }} />
                      </span>
                      {count}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="studio-history-total m-0 flex justify-between text-[13px] font-semibold">
        Total emails <span className="tabular-nums">{report.total}</span>
      </p>
      {groupBy === "policy" && report.buckets.reduce((sum, bucket) => sum + bucket.count, 0) > report.total && (
        <p className="mt-1 mb-0 text-[12px] text-[var(--ink-muted)]">An email can cite more than one policy.</p>
      )}
    </>
  );
}

export function HistorySummaryDialog({ apiClient, onClose }: { apiClient: CopilotApiClient; onClose: () => void }) {
  const [groupBy, setGroupBy] = useState<HistoryGroupBy>("office");
  const [attempt, setAttempt] = useState(0);
  const selector = useRef<HTMLSelectElement>(null);
  return (
    <div
      className="studio-history-overlay fixed inset-0 z-50 flex items-center justify-center p-4"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="history-summary-title"
        aria-describedby="history-summary-source"
        className="studio-history hhd-scroll max-h-full w-full max-w-md overflow-auto"
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape") {
            event.preventDefault();
            onClose();
          }
          if (event.key === "Tab") {
            const controls = event.currentTarget.querySelectorAll<HTMLElement>("button, select");
            const first = controls[0];
            const last = controls[controls.length - 1];
            if (event.shiftKey && event.target === first) {
              event.preventDefault();
              last.focus();
            } else if (!event.shiftKey && event.target === last) {
              event.preventDefault();
              first.focus();
            }
          }
        }}
      >
        <header className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 id="history-summary-title" className="font-display m-0 text-[18px] font-semibold">History summary</h2>
            <p id="history-summary-source" className="mt-1 mb-0 text-[12px] text-[var(--ink-muted)]">
              {apiClient.mode === "demo" ? "Demo sample emails" : "Local CLI batches · data/history.json"}
            </p>
          </div>
          <button type="button" aria-label="Close history summary" onClick={onClose} className="studio-history-close flex items-center justify-center">
            <X className="h-4 w-4" />
          </button>
        </header>
        <label className="mb-3 flex items-center gap-3 text-[13px] font-medium">
          Group by
          <select autoFocus ref={selector} value={groupBy} onChange={(event) => setGroupBy(event.target.value as HistoryGroupBy)} className="apple-btn-secondary min-w-0 flex-1 rounded-lg px-2 py-1.5">
            {Object.entries(GROUP_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <HistoryCounts
          key={`${apiClient.mode}-${groupBy}-${attempt}`}
          apiClient={apiClient}
          groupBy={groupBy}
          onRetry={() => {
            selector.current?.focus();
            setAttempt((value) => value + 1);
          }}
        />
      </section>
    </div>
  );
}
