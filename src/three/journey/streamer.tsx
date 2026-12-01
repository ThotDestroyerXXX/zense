"use client";

import { Suspense, lazy, useEffect, useRef, useState, type ComponentType } from "react";
import { useFrame } from "@react-three/fiber";
import { hasEntered, live, useUi } from "@/lib/experience-store";
import { LANDS, type LandId } from "@/lib/journey";
import type { QualityTier } from "../lib/quality";
import { journey, lands } from "./state";

export type LandProps = { tier: QualityTier; capture: boolean };

const SCENES: Record<LandId, ComponentType<LandProps>> = {
  rain: lazy(() => import("../lands/storm")),
  snow: lazy(() => import("../lands/snow")),
  fire: lazy(() => import("../lands/fire")),
  ash: lazy(() => import("../lands/ash")),
  arrival: lazy(() => import("../lands/arrival")),
};

/**
 * When each land is mounted (and therefore downloaded and compiled), in
 * journey time: from inside the land before it, until well past its end.
 * The storm waits only for the visitor to enter. Outside the window (with a
 * little hysteresis) a land is unmounted and its GPU memory freed.
 */
const WINDOW: Record<LandId, [number, number]> = {
  rain: [-Infinity, 3.7],
  snow: [2.15, 4.7],
  fire: [3.15, 5.7],
  ash: [4.15, 6.7],
  arrival: [5.15, Infinity],
};
const HYSTERESIS = 0.3;

/** How long after entering to start fetching the storm (the intro plays first). */
const IDLE_DELAY_MS = 2600;

/**
 * Streams each land as its own chunk while the visitor is still in the land
 * before it. Until a land reports ready, <JourneyDriver> holds the camera in
 * fog just before it.
 */
export function LandStreamer({ tier, capture }: { tier: QualityTier; capture: LandId | null }) {
  const entered = useUi(hasEntered);
  const [ready, setReady] = useState(capture !== null);
  const [mounted, setMounted] = useState<Record<LandId, boolean>>(() => {
    const m = { rain: false, snow: false, fire: false, ash: false, arrival: false };
    if (capture) m[capture] = true;
    return m;
  });
  const current = useRef(mounted);

  // The storm (and everything after it) waits for the intro to play out.
  useEffect(() => {
    if (!entered || ready) return;
    const id = setTimeout(() => setReady(true), IDLE_DELAY_MS);
    return () => clearTimeout(id);
  }, [entered, ready]);

  useFrame(() => {
    if (capture) return;
    // Both where the scroll is and where the camera actually is (it may be
    // travelling between them, or held in fog before a land).
    const a = Math.min(live.journey, journey.j);
    const b = Math.max(live.journey, journey.j);
    const go = ready || b > 0.45;
    if (!go) return;
    if (!ready) setReady(true);
    let changed = false;
    const next = { ...current.current };
    for (const id of LANDS) {
      const [from, to] = WINDOW[id];
      const on = current.current[id];
      const pad = on ? HYSTERESIS : 0;
      const want = b >= from - pad && a <= to + pad;
      if (want !== on) {
        next[id] = want;
        changed = true;
      }
    }
    if (changed) {
      current.current = next;
      setMounted(next);
    }
  });

  useEffect(() => {
    for (const id of LANDS) if (mounted[id] && lands[id] === "idle") lands[id] = "loading";
  }, [mounted]);

  return (
    <>
      {LANDS.map((id) => {
        if (!mounted[id]) return null;
        const Scene = SCENES[id];
        return (
          <Suspense key={id} fallback={null}>
            <Scene tier={tier} capture={capture === id} />
          </Suspense>
        );
      })}
    </>
  );
}
