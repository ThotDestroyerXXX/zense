import { LANDS, type LandId } from "./journey";

/**
 * Dev-only poster capture mode (see scripts/capture-posters.mjs). `/?capture`
 * renders the hero, `/?capture=<land>` (rain, snow, fire, ash, arrival) a land, each in
 * a settled state with frozen time, no HTML layer and no loader.
 */
export type CaptureTarget = "hero" | LandId;

export function captureTarget(): CaptureTarget | null {
  if (process.env.NODE_ENV === "production") return null;
  if (typeof window === "undefined") return null;
  const value = new URLSearchParams(window.location.search).get("capture");
  if (value === null) return null;
  return (LANDS as readonly string[]).includes(value) ? (value as LandId) : "hero";
}

export function readCapture() {
  return captureTarget() !== null;
}
