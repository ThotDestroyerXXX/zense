import type { DepthOfFieldEffect } from "postprocessing";
import type { N8AOPostPass } from "n8ao";
import type { VolumetricFogEffect } from "./volumetric-fog";

/**
 * The lands' cinematic passes, registered by <Post> when they exist on the
 * current quality tier and driven each frame by <LandEnvironment>. All three
 * are off on the island (the hero and the arrival keep their own look).
 */
export const landPost = {
  ao: null as N8AOPostPass | null,
  fog: null as VolumetricFogEffect | null,
  dof: null as DepthOfFieldEffect | null,
  /** 0..1: how much of the lands' fog the volumetric pass carries this frame. */
  volumetric: 0,
};

// Dev only: inspect the passes from the console or tests.
if (process.env.NODE_ENV !== "production" && typeof window !== "undefined") {
  (window as unknown as { __zensePost?: typeof landPost }).__zensePost = landPost;
}
