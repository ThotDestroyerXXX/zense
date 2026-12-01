"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { useUi } from "@/lib/experience-store";

const noop = () => () => {};
function useMounted() {
  return useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
}

/**
 * The hero's static first frame. The live world renders in the fixed
 * WorldStage canvas above it; this poster stands in whenever that scene isn't
 * showing yet (normally only behind the loader), and permanently under reduced
 * motion, without WebGL, or after context loss.
 */
export function HeroStage({ poster }: { poster: ReactNode }) {
  const mounted = useMounted();
  const plan = useUi((s) => s.scenePlan);
  const ready = useUi((s) => s.sceneStatus === "ready");
  const live3d = plan === "live";
  const posterVisible = !live3d || !ready;

  return (
    <div className="absolute inset-0">
      {/* Before hydration CSS decides: poster without JS or with reduced motion. */}
      <div
        data-poster
        className="absolute inset-0 transition-opacity duration-1000 ease-out"
        style={
          mounted
            ? { opacity: posterVisible ? 1 : 0, transitionDelay: posterVisible ? "0ms" : "900ms" }
            : undefined
        }
      >
        {poster}
      </div>
    </div>
  );
}
