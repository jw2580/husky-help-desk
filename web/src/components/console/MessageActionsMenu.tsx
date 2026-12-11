import { useLayoutEffect, useRef } from "react";
import { ArrowBendUpLeft, CheckCircle, EnvelopeOpen, EnvelopeSimple } from "@phosphor-icons/react";

export interface MessageMenuTarget {
  id: number;
  trigger: HTMLElement;
  x: number;
  y: number;
  reader: boolean;
}

interface Props {
  target: MessageMenuTarget;
  unread?: boolean;
  onReply: () => void;
  onToggleRead: () => void;
  onReview: () => void;
  reviewDisabled: boolean;
  onClose: (restoreFocus: boolean) => void;
}

export function MessageActionsMenu({ target, unread, onReply, onToggleRead, onReview, reviewDisabled, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const menu = ref.current!;
    const { width, height } = menu.getBoundingClientRect();
    const maxX = document.documentElement.clientWidth - width - 6;
    const maxY = window.innerHeight - height - 6;
    menu.style.left = Math.max(6, Math.min(target.x, maxX)) + "px";
    menu.style.top = Math.max(6, Math.min(target.y, maxY)) + "px";
    menu.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
  }, [target]);

  useLayoutEffect(() => {
    const dismissOutside = (event: Event) => {
      if (event.target instanceof Node && !ref.current?.contains(event.target) && !target.trigger.contains(event.target)) {
        onClose(false);
      }
    };
    const dismissOnResize = () => onClose(true);
    const dismissOnScroll = (event: Event) => {
      if (event.target instanceof Node && !ref.current?.contains(event.target)) onClose(true);
    };
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("focusin", dismissOutside);
    window.addEventListener("resize", dismissOnResize);
    document.addEventListener("scroll", dismissOnScroll, true);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("focusin", dismissOutside);
      window.removeEventListener("resize", dismissOnResize);
      document.removeEventListener("scroll", dismissOnScroll, true);
    };
  }, [target, onClose]);

  return (
    <div ref={ref} role="menu" aria-label="Message actions" className="message-context-menu"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onClose(true);
        } else if (event.key === "Tab") {
          target.trigger.focus({ preventScroll: true });
          onClose(false);
        } else if (["Home", "End", "ArrowDown", "ArrowUp"].includes(event.key)) {
          event.preventDefault();
          const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
          const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
          const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
            : (current + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
          buttons[next]?.focus();
        }
      }}>
      {!target.reader && <button type="button" tabIndex={-1} role="menuitem" onClick={onReply}>
        <ArrowBendUpLeft size={17} />Reply manually
      </button>}
      {unread !== undefined && <button type="button" tabIndex={-1} role="menuitem" onClick={onToggleRead}>
        {unread ? <EnvelopeOpen size={17} /> : <EnvelopeSimple size={17} />}
        {unread ? "Mark as read" : "Mark as unread"}
      </button>}
      {target.reader && <button type="button" tabIndex={-1} role="menuitem" onClick={onReview} disabled={reviewDisabled}>
        <CheckCircle size={17} />Mark reviewed
      </button>}
    </div>
  );
}
