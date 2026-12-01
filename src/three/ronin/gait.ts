/**
 * Procedural gait for the ronin. The walk phase comes from the distance he
 * has walked, so scrolling back walks him backward; standing still blends
 * into a braced stance (feet apart, leaning into the weather, breathing).
 */

export type Pose = {
  hipsY: number;
  hipsTwist: number;
  lean: number;
  thighL: number;
  thighR: number;
  kneeL: number;
  kneeR: number;
  /** Ankles: positive lifts the toes. */
  ankleL: number;
  ankleR: number;
  armR: number;
  elbowR: number;
  head: number;
  breathe: number;
};

/** Distance covered by one full cycle (two steps). */
export const CYCLE_LENGTH = 1.5;
/** Fastest the legs may turn over, in cycles per second (beyond, the feet slide). */
export const MAX_CADENCE = 1.8;

const TAU = Math.PI * 2;

export function walkPose(phase: number): Pose {
  const w = phase * TAU;
  const s = Math.sin(w);
  const c = Math.cos(w);
  return {
    hipsY: -0.03 * Math.abs(s),
    hipsTwist: 0.07 * s,
    lean: -0.08,
    thighL: 0.44 * s,
    thighR: -0.44 * s,
    // The knee folds while the leg swings forward.
    kneeL: -(0.1 + 0.62 * Math.max(0, c)),
    kneeR: -(0.1 + 0.62 * Math.max(0, -c)),
    // Heel strike with the toes up, push off from the toes, toes clear in the swing.
    ankleL: 0.15 * Math.max(0, s) + 0.38 * Math.min(0, s) + 0.15 * Math.max(0, c),
    ankleR: 0.15 * Math.max(0, -s) + 0.38 * Math.min(0, -s) + 0.15 * Math.max(0, -c),
    armR: 0.32 * s,
    elbowR: 0.25 + 0.12 * Math.max(0, s),
    head: 0,
    breathe: 0,
  };
}

export function bracePose(time: number): Pose {
  const b = Math.sin(time * 1.55);
  return {
    hipsY: -0.035,
    hipsTwist: 0.05,
    lean: -0.16,
    thighL: 0.2,
    thighR: -0.24,
    kneeL: -0.16,
    kneeR: -0.1,
    ankleL: 0.1,
    ankleR: -0.06,
    armR: 0.06,
    elbowR: 0.32,
    head: 0,
    breathe: b,
  };
}

export function mixPose(a: Pose, b: Pose, t: number, out: Pose): Pose {
  for (const key of Object.keys(out) as (keyof Pose)[]) {
    out[key] = a[key] + (b[key] - a[key]) * t;
  }
  return out;
}

export function emptyPose(): Pose {
  return {
    hipsY: 0,
    hipsTwist: 0,
    lean: 0,
    thighL: 0,
    thighR: 0,
    kneeL: 0,
    kneeR: 0,
    ankleL: 0,
    ankleR: 0,
    armR: 0,
    elbowR: 0,
    head: 0,
    breathe: 0,
  };
}
