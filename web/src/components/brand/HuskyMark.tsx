import huskyAvatarImg from "../../assets/husky/husky-avatar.webp";

const AVATAR_SIZES = {
  xs: "h-6 w-6 rounded-[7px]",
  sm: "h-9 w-9 rounded-[10px]",
  header: "h-11 w-11 rounded-[12px]",
  md: "h-12 w-12 rounded-[13px]",
  lg: "h-14 w-14 rounded-[16px]",
} as const;

export type HuskyAvatarSize = keyof typeof AVATAR_SIZES;

/**
 * Illustrated half-body Siberian Husky character medallion derived from the unified
 * Koto x Yazio-inspired model sheet (slate gray-blue coat, cream mask, UW purple scarf).
 * Safe for both Web Console and Chrome MV3 extension bundle (~10 KB).
 */
export function HuskyAvatar({
  size = "sm",
  mood = "calm",
  className = "",
}: {
  size?: HuskyAvatarSize;
  mood?: "calm" | "working" | "nod";
  className?: string;
}) {
  const stateClass =
    mood === "working" ? "husky-working-ring" : mood === "nod" ? "husky-nod-once" : "";

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden ${AVATAR_SIZES[size]} ${stateClass} ${className}`}
      style={{
        background: "var(--avatar-well, #F3EEE3)",
        boxShadow: "inset 0 0 0 1px var(--border-strong)",
      }}
      aria-hidden="true"
    >
      <img
        src={huskyAvatarImg}
        alt=""
        className="h-full w-full object-contain object-bottom pt-0.5 select-none"
        draggable={false}
      />
    </span>
  );
}

/** Framed brand badge for the global shell bar matching the exact Husky character. */
export function HuskyAppIcon({
  className = "h-8 w-8",
  title = "Husky Mail — UW Policy Copilot",
}: {
  className?: string;
  title?: string;
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[9px] ${className}`}
      style={{
        background: "var(--avatar-well, #F3EEE3)",
        boxShadow:
          "inset 0 0 0 1.5px rgba(75, 46, 131, 0.35), 0 1px 2px rgba(42, 24, 78, 0.14)",
      }}
      title={title}
    >
      <img
        src={huskyAvatarImg}
        alt=""
        className="h-full w-full object-contain object-bottom pt-0.5 select-none"
        draggable={false}
      />
    </span>
  );
}
