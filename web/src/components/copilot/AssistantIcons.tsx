import {
  ArrowsLeftRight,
  BookOpenText,
  Buildings,
  ClockCounterClockwise,
  Coins,
  Desktop,
  Files,
  GlobeHemisphereWest,
  GraduationCap,
  HouseLine,
  LockKey,
  PencilSimpleLine,
  ShieldCheck,
  UserFocus,
  WarningOctagon,
} from "@phosphor-icons/react";
import type { Decision, Office } from "../../types/domain";
import { HuskyAvatar } from "../brand/HuskyMark";

interface SealProps {
  size?: "xs" | "sm" | "header" | "md" | "lg";
  active?: boolean;
  className?: string;
}

/**
 * Husky Assistant avatar medallion (reuses unified illustrated Husky character).
 */
export function HuskyIntelligenceSeal({
  size = "sm",
  active = false,
  className = "",
}: SealProps) {
  return (
    <HuskyAvatar
      size={size}
      mood={active ? "working" : "calm"}
      className={className}
    />
  );
}

/**
 * Unified Phosphor Duotone status icon tile.
 */
export function DecisionSealIcon({
  decision,
  className = "h-7 w-7",
}: {
  decision: Decision;
  className?: string;
}) {
  if (decision === "answered") {
    return (
      <span
        className={`apple-icon-tile shrink-0 ${className}`}
        style={{
          background: "var(--answered-bg)",
          color: "var(--answered-ink)",
        }}
        aria-hidden="true"
      >
        <ShieldCheck weight="duotone" className="h-[18px] w-[18px]" />
      </span>
    );
  }

  if (decision === "refused") {
    return (
      <span
        className={`apple-icon-tile shrink-0 ${className}`}
        style={{
          background: "var(--refused-bg)",
          color: "var(--refused-ink)",
        }}
        aria-hidden="true"
      >
        <LockKey weight="duotone" className="h-[18px] w-[18px]" />
      </span>
    );
  }

  return (
    <span
      className={`apple-icon-tile shrink-0 ${className}`}
      style={{
        background: "var(--human-bg)",
        color: "var(--human-ink)",
      }}
      aria-hidden="true"
    >
      <UserFocus weight="duotone" className="h-[18px] w-[18px]" />
    </span>
  );
}

/**
 * Consistent Phosphor Duotone emblems for each canonical UW office.
 */
export function OfficeGlyph({
  office,
  className = "h-4 w-4",
}: {
  office: Office;
  className?: string;
}) {
  switch (office) {
    case "registrar":
      return <GraduationCap weight="duotone" className={`shrink-0 ${className}`} aria-hidden="true" />;
    case "financial_aid":
      return <Coins weight="duotone" className={`shrink-0 ${className}`} aria-hidden="true" />;
    case "housing":
      return <HouseLine weight="duotone" className={`shrink-0 ${className}`} aria-hidden="true" />;
    case "it":
      return <Desktop weight="duotone" className={`shrink-0 ${className}`} aria-hidden="true" />;
    case "international_student":
      return <GlobeHemisphereWest weight="duotone" className={`shrink-0 ${className}`} aria-hidden="true" />;
    default:
      return <Buildings weight="duotone" className={`shrink-0 ${className}`} aria-hidden="true" />;
  }
}

export function PolicyIndexGlyph({ className = "h-4 w-4" }: { className?: string }) {
  return <BookOpenText weight="duotone" className={`shrink-0 ${className}`} aria-hidden="true" />;
}

export const PolicyBookGlyph = PolicyIndexGlyph;

export function CrossOfficeHandoffGlyph({ className = "h-4 w-4" }: { className?: string }) {
  return <ArrowsLeftRight weight="duotone" className={`shrink-0 ${className}`} aria-hidden="true" />;
}

export function PolicyDiffGlyph({ className = "h-4 w-4" }: { className?: string }) {
  return <Files weight="duotone" className={`shrink-0 ${className}`} aria-hidden="true" />;
}

export function QuillGlyph({ className = "h-4 w-4" }: { className?: string }) {
  return <PencilSimpleLine weight="duotone" className={`shrink-0 ${className}`} aria-hidden="true" />;
}

export function ProofShieldGlyph({ className = "h-4 w-4" }: { className?: string }) {
  return <ShieldCheck weight="duotone" className={`shrink-0 ${className}`} aria-hidden="true" />;
}

export function TimelineGlyph({ className = "h-4 w-4" }: { className?: string }) {
  return <ClockCounterClockwise weight="duotone" className={`shrink-0 ${className}`} aria-hidden="true" />;
}

export function EscalationBeaconGlyph({ className = "h-4 w-4" }: { className?: string }) {
  return <WarningOctagon weight="duotone" className={`shrink-0 ${className}`} aria-hidden="true" />;
}
