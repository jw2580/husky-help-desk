import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { FunnelSimple, X } from "@phosphor-icons/react";
import "./mailbox-filters.css";

export function MailboxFilters({ summary, onClear, children }: {
  summary: string;
  onClear: () => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    container.current?.querySelector<HTMLSelectElement>("select")?.focus();
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", dismissOutside);
    return () => document.removeEventListener("pointerdown", dismissOutside);
  }, [open]);

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  return (
    <div className="mail-filter-wrap" ref={container}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (!open) return;
        if (event.key === "Escape") { event.preventDefault(); close(); }
        if (!event.metaKey && !event.ctrlKey) event.stopPropagation();
      }}>
      <button ref={trigger} type="button" className="mail-filter-trigger"
        aria-label="Mailbox filters" aria-description={summary || undefined} aria-haspopup="dialog"
        aria-expanded={open} aria-controls={open ? id : undefined}
        data-active={Boolean(summary)} onClick={() => setOpen((state) => !state)}>
        <FunnelSimple size={16} aria-hidden="true" />
        <span>{summary || "Filters"}</span>
      </button>
      {open && (
        <div className="mail-filter-popover" role="dialog" aria-label="Mailbox filters" id={id}>
          <div className="mail-filter-heading">
            <strong>Filters</strong>
            <button type="button" onClick={close} aria-label="Close filters"><X size={15} /></button>
          </div>
          {children}
          {summary && <button className="mail-filter-clear" type="button" onClick={() => { onClear(); close(); }}>Clear filters</button>}
        </div>
      )}
    </div>
  );
}
