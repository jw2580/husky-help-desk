import huskyBgSketch from "../../assets/husky/husky-bg-sketch.webp";
import huskySceneEnvelope from "../../assets/husky/husky-scene-envelope.webp";
import huskyScenePolicyDiff from "../../assets/husky/husky-scene-policy-diff.webp";
import huskySceneResting from "../../assets/husky/husky-scene-resting.webp";

interface SceneProps {
  className?: string;
  title?: string;
}

function sceneA11y(title?: string) {
  return title
    ? ({ role: "img" as const, alt: title } as const)
    : ({ alt: "", "aria-hidden": true } as const);
}

/** Husky holding an envelope for the mail reader and incoming-mail form. */
export function HuskySceneSelectEmail({
  className = "h-44 w-auto sm:h-48",
  title,
}: SceneProps) {
  return (
    <img
      src={huskySceneEnvelope}
      className={`object-contain select-none ${className}`}
      draggable={false}
      {...sceneA11y(title)}
    />
  );
}

/** Scene 2: Full-body Husky curled up peacefully resting beside stacked envelopes (queue cleared). */
export function HuskySceneAllCaughtUp({
  className = "h-40 w-auto sm:h-44",
  title,
}: SceneProps) {
  return (
    <img
      src={huskySceneResting}
      className={`object-contain select-none ${className}`}
      draggable={false}
      {...sceneA11y(title)}
    />
  );
}

/** Husky reading two documents in the policy catalog. */
export function HuskyScenePolicies({
  className = "h-40 w-auto sm:h-44",
  title,
}: SceneProps) {
  return (
    <img
      src={huskyScenePolicyDiff}
      className={`object-contain select-none ${className}`}
      draggable={false}
      {...sceneA11y(title)}
    />
  );
}

/** Subtle architectural gray-purple Husky sketch laid softly across the outer web canvas. */
export function HuskyBgSketch({ theme }: { theme: "light" | "dark" }) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
    >
      <img
        src={huskyBgSketch}
        alt=""
        draggable={false}
        className="h-full w-full object-cover object-right-bottom"
        style={{
          opacity: theme === "light" ? 0.24 : 0.12,
          filter: theme === "dark" ? "invert(1) brightness(1.3)" : "none",
        }}
      />
    </div>
  );
}
