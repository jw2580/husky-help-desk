/**
 * Resizable split divider adapted from shadcn/ui v3 ResizableHandle (MIT License).
 */
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { DotsSixVertical } from "@phosphor-icons/react";

interface SplitHandleProps {
  label: string;
  onDelta: (deltaPx: number) => void;
}

export function SplitHandle({ label, onDelta }: SplitHandleProps) {
  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    let lastX = e.clientX;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - lastX;
      lastX = ev.clientX;
      if (dx !== 0) onDelta(dx);
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      document.body.style.cursor = "";
    };

    document.body.style.cursor = "col-resize";
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      onDelta(-16);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      onDelta(16);
    }
  };

  return (
    <div
      role="separator"
      aria-label={label}
      aria-orientation="vertical"
      tabIndex={0}
      onPointerDown={handlePointerDown}
      onKeyDown={handleKeyDown}
      className="group relative hidden w-[1px] shrink-0 cursor-col-resize items-center justify-center transition-colors hover:bg-[var(--uw-purple)] focus-visible:bg-[var(--uw-purple)] xl:flex"
      style={{ background: "var(--divider)" }}
    >
      {/* Expanded invisible hit strip for comfortable pointer dragging */}
      <span className="absolute inset-y-0 -inset-x-1.5 z-10" aria-hidden="true" />
      <span
        className="relative z-20 flex h-6 w-3.5 items-center justify-center rounded-[4px] border opacity-0 shadow-xs transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
        style={{
          background: "var(--bg-control)",
          borderColor: "var(--border-strong)",
          color: "var(--ink-muted)",
        }}
      >
        <DotsSixVertical weight="bold" className="h-3.5 w-3.5" aria-hidden="true" />
      </span>
    </div>
  );
}
