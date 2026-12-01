/**
 * Responsive framing: wider lens and a longer dolly on portrait screens.
 * Pure math with no three.js import, so the HTML loader can find the scene's
 * horizon without pulling the 3D bundle into the main chunk.
 */

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const toRad = (deg: number) => (deg * Math.PI) / 180;

export function framing(aspect: number) {
  const t = clamp((1.25 - aspect) / 0.8, 0, 1);
  const fov = lerp(34, 52, t);
  const tanH = Math.tan(toRad(fov / 2)) * aspect;
  const dist = Math.max(17.5, 5.4 / tanH);
  // On tall screens the camera rises above the treetop so the wordmark on the
  // horizon stays legible above the canopy instead of hiding behind it.
  const height = lerp(3.0, 6.7, t);
  /** Where the horizon sits on screen, in NDC (0 = centre, 1 = top edge). */
  const horizonNdc = lerp(0.05, 0.44, t);
  const pitch = -Math.atan(horizonNdc * Math.tan(toRad(fov / 2)));
  return { fov, dist, tanH, portrait: t, height, pitch, horizonNdc };
}

/** The horizon's distance from the top of the viewport, as a fraction 0..1. */
export function horizonFromTop(aspect: number) {
  return (1 - framing(aspect).horizonNdc) / 2;
}
