"use client";

import { useFrame } from "@react-three/fiber";
import { live } from "@/lib/experience-store";
import { journey, journeyBounds, roninDistanceAt } from "./state";

/**
 * Runs first every frame: eases journey time toward the scroll, holds it in
 * fog while the land ahead is still loading, and works out where the ronin is
 * and how fast he is moving.
 */
export function JourneyDriver({ capture }: { capture: boolean }) {
  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    // (Poster capture loads only its own land and jumps straight to it.)
    const [lo, hi] = capture ? [-Infinity, Infinity] : journeyBounds(journey.j);
    const target = Math.min(hi, Math.max(lo, live.journey));
    journey.holding = target !== live.journey;
    // Lenis already smooths the scroll; this only softens jumps (rail links, scrollbar drags).
    const k = capture ? 1 : 1 - Math.exp(-dt * 7);
    journey.j += (target - journey.j) * k;

    const d = roninDistanceAt(journey.j);
    const v = dt > 0 ? (d - journey.d) / dt : 0;
    journey.speed += (v - journey.speed) * (1 - Math.exp(-dt * 6));
    journey.d = d;
  }, -2);
  return null;
}
