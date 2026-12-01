/**
 * Journey time. The page is a sequence of scroll segments; `live.journey` is
 * the index of the segment in view plus its local progress (0..1), so the
 * world can be keyframed on one continuous number:
 *
 *   hero 0–1 · passage 1–2 (the pull-back) · rain 2–3 · snow 3–4 ·
 *   fire 4–5 · ash 5–6 · arrival 6–7 (home, at dawn)
 */
export const SEGMENTS = ["hero", "passage", "rain", "snow", "fire", "ash", "arrival"] as const;
export type SegmentId = (typeof SEGMENTS)[number];

/** The lands of the journey (each has a chapter, a scene chunk and an action). */
export const LANDS = ["rain", "snow", "fire", "ash", "arrival"] as const;
export type LandId = (typeof LANDS)[number];

/** Journey time at which each segment starts. */
export const AT = {
  hero: 0,
  passage: 1,
  rain: 2,
  snow: 3,
  fire: 4,
  ash: 5,
  arrival: 6,
  end: 7,
} as const;

/** Inside the cloud veil the camera cuts from the island side to the storm. */
export const VEIL_CUT = 1.47;

/**
 * How many screens of scrolling each land takes (its section is this many
 * svh × 100 tall; keep in step with `[data-land]` in globals.css). Everything
 * in a land is keyed to its own progress, so this one number sets the pace of
 * the walk, the camera shots and the haiku.
 */
export const LAND_SCREENS = 5;

/** Lands blend into one another across this much journey time either side of a seam. */
export const SEAM = 0.13;

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Smoothstep of journey time between two keys. */
export function band(j: number, from: number, to: number) {
  const t = clamp01((j - from) / (to - from));
  return t * t * (3 - 2 * t);
}

/** The land the world is in at journey time `j` (null on the island side). */
export function landAt(j: number): LandId | null {
  if (j < VEIL_CUT) return null;
  if (j < AT.snow) return "rain";
  if (j < AT.fire) return "snow";
  if (j < AT.ash) return "fire";
  if (j < AT.arrival) return "ash";
  return "arrival";
}
