import { Color, Vector3 } from "three";
import { AT, LANDS, VEIL_CUT, band, type LandId } from "@/lib/journey";
import { LAND_D } from "./path";

/**
 * Per-frame journey state shared by the camera, the atmosphere, the ronin and
 * the lands. Written once per frame by <JourneyDriver> before anything reads it.
 */
export const journey = {
  /** Smoothed journey time the world shows (lags the scroll slightly). */
  j: 0,
  /** True while the camera is held in fog because the next land isn't ready. */
  holding: false,
  /** The ronin's distance along his path. */
  d: 0,
  /** Signed speed along the path, units per second (smoothed). */
  speed: 0,
};

export type LandStatus = "idle" | "loading" | "ready";
export const lands: Record<LandId, LandStatus> = {
  rain: "idle",
  snow: "idle",
  fire: "idle",
  ash: "idle",
  arrival: "idle",
};

/** Journey time each land spans (the storm is entered through the veil). */
const LAND_SPAN: Record<LandId, [number, number]> = {
  rain: [VEIL_CUT, AT.snow + 0.1],
  snow: [AT.snow, AT.fire + 0.1],
  fire: [AT.fire, AT.ash + 0.1],
  ash: [AT.ash, AT.arrival + 0.1],
  arrival: [AT.arrival, Infinity],
};

/**
 * In the arrival he walks only for the first part of the land (the beach,
 * the shallows, the island) and then stays: kneels, lays down the sword, sits.
 */
export const ARRIVAL_WALK = 0.5;

/** Where the ronin is on his path at journey time `j`. */
export function roninDistanceAt(j: number) {
  if (j < VEIL_CUT) return 0;
  // He's already on his way as the camera comes down through the clouds…
  if (j < AT.rain) return band(j, VEIL_CUT, AT.rain) * 5;
  // …then each land: scroll is his steps.
  const k = Math.min(LANDS.length - 1, Math.floor(j - AT.rain));
  const land = LANDS[k];
  const [from, to] = LAND_D[land];
  let local = Math.min(1, j - AT.rain - k);
  if (land === "arrival") local = band(local, 0, ARRIVAL_WALK) * 0.15 + Math.min(1, local / ARRIVAL_WALK) * 0.85;
  const start = k === 0 ? 5 : from;
  return start + local * (to - start);
}

/**
 * The range of journey time the world may show given which lands are ready.
 * Only the land the camera is about to enter matters: walking forward, the
 * camera waits in the fog just before a land whose scene hasn't loaded;
 * scrolling back into one that was unloaded, it waits just after its end.
 * Lands already left behind (unloaded to free memory) never hold it.
 */
export function journeyBounds(current: number): [number, number] {
  let lo = -Infinity;
  let hi = Infinity;
  for (const id of LANDS) {
    if (lands[id] === "ready") continue;
    const [start, end] = LAND_SPAN[id];
    if (current < start) hi = Math.min(hi, start - (id === "rain" ? 0.01 : 0.14));
    else if (current > end) lo = Math.max(lo, end + 0.02);
  }
  return [lo, hi];
}

/** The moments each land's action set off (scene time in seconds). */
export const landFx = {
  gust: -100,
  flare: -100,
  draw: -100,
};

/** A land's own point light (the nearest fire); off elsewhere. */
export const landLight = {
  position: new Vector3(),
  color: new Color("#FF6A2A"),
  intensity: 0,
  falloff: 0.05,
};
