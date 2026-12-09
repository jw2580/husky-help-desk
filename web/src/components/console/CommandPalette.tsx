import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowElbowDownLeft, MagnifyingGlass } from "@phosphor-icons/react";

export interface PaletteCommand {
  id: string;
  label: string;
  group: string;
  hint?: string;
  keywords?: string;
  onSelect: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  commands: PaletteCommand[];
  onClose: () => void;
}

export function CommandPalette({ open, commands, onClose }: CommandPaletteProps) {
  const [filter, setFilter] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const visible = useMemo(() => {
    const term = filter.trim().toLowerCase();
    if (!term) return commands;
    return commands.filter((cmd) => {
      const hay = `${cmd.label} ${cmd.group} ${cmd.keywords ?? ""}`.toLowerCase();
      return term.split(/\s+/).every((part) => hay.includes(part));
    });
  }, [commands, filter]);

  useEffect(() => {
    if (!open) return;
    setFilter("");
    setActiveIndex(0);
    inputRef.current?.focus();
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [open, onClose]);

  useEffect(() => {
    setActiveIndex((idx) => (visible.length === 0 ? 0 : Math.min(idx, visible.length - 1)));
  }, [visible.length]);

  const runCommand = (cmd: PaletteCommand | undefined) => {
    if (!cmd) return;
    onClose();
    cmd.onSelect();
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/22 px-4 pt-[14vh] backdrop-blur-[4px]"
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Command palette"
            initial={{ opacity: 0, scale: 0.96, y: -10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -6 }}
            transition={{ type: "spring", stiffness: 460, damping: 36 }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                if (visible.length > 0) setActiveIndex((i) => (i + 1) % visible.length);
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                if (visible.length > 0) setActiveIndex((i) => (i - 1 + visible.length) % visible.length);
              } else if (e.key === "Enter") {
                e.preventDefault();
                runCommand(visible[activeIndex]);
              }
            }}
            className="apple-glass-popover w-full max-w-[540px] overflow-hidden rounded-[18px]"
          >
            <div
              className="flex items-center gap-3 border-b px-4 py-3.5"
              style={{ borderColor: "var(--border-hairline)" }}
            >
              <MagnifyingGlass weight="duotone" className="h-[18px] w-[18px] shrink-0" style={{ color: "var(--ink-muted)" }} />
              <input
                ref={inputRef}
                autoFocus
                type="text"
                aria-label="Filter commands"
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value);
                  setActiveIndex(0);
                }}
                placeholder="Type a command or jump to a view..."
                className="font-display w-full border-0 bg-transparent text-[15px] outline-none"
                style={{ color: "var(--ink-primary)" }}
              />
              <kbd
                className="font-mono-meta shrink-0 rounded-[6px] px-1.5 py-0.5 text-[10px]"
                style={{
                  background: "var(--bg-subtle)",
                  color: "var(--ink-muted)",
                  boxShadow: "0 0 0 0.5px var(--border-hairline)",
                }}
              >
                ESC
              </kbd>
            </div>

            <div
              role="listbox"
              aria-label="Available commands"
              className="hhd-scroll max-h-80 overflow-y-auto p-2"
            >
              {visible.length === 0 ? (
                <div
                  className="px-3 py-8 text-center text-[13px]"
                  style={{ color: "var(--ink-muted)" }}
                >
                  No matching commands.
                </div>
              ) : (
                visible.map((cmd, idx) => {
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={cmd.id}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => runCommand(cmd)}
                      className="flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-[10px] px-3 py-2 text-left text-[13px] transition-colors"
                      style={{
                        background: isActive ? "var(--btn-primary-bg)" : undefined,
                        color: isActive ? "#ffffff" : "var(--ink-primary)",
                      }}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span
                          className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                          style={{
                            background: isActive ? "rgba(255, 255, 255, 0.22)" : "var(--bg-subtle)",
                            color: isActive ? "#ffffff" : "var(--ink-muted)",
                          }}
                        >
                          {cmd.group}
                        </span>
                        <span className="truncate font-medium">{cmd.label}</span>
                      </span>
                      <span
                        className="font-mono-meta inline-flex shrink-0 items-center gap-1.5 text-[11px]"
                        style={{ color: isActive ? "rgba(255,255,255,0.85)" : "var(--ink-muted)" }}
                      >
                        {cmd.hint}
                        {isActive && <ArrowElbowDownLeft weight="duotone" className="h-3.5 w-3.5" />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
