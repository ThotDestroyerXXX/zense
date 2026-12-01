"use client";

import { useEffect, useMemo } from "react";
import { useThree } from "@react-three/fiber";
import type { LandId } from "@/lib/journey";
import type { QualityTier } from "../lib/quality";
import { acquireSet, acquireTexture, landAssetUrl, type TextureSet } from "./assets";
import { registerLandSky } from "./environment";
import { bindGroundSet, groundSets } from "./ground-pbr";

type Slot<L extends keyof typeof groundSets> = keyof (typeof groundSets)[L] & string;

/**
 * Streams a land's photo-scanned texture sets and sky with its chunk:
 * binds the sets into the shared ground/prop uniforms and registers the
 * sky for the land's light once they have arrived, and releases all of it
 * when the land unloads. Returns the promise <LandRoot> waits on.
 */
export function useLandAssets<L extends keyof typeof groundSets>(
  land: L & LandId,
  tier: QualityTier["name"],
  slots: Slot<L>[],
) {
  const gl = useThree((s) => s.gl);
  const key = slots.join(",");

  const assets = useMemo(() => {
    const aniso = Math.min(8, gl.capabilities.getMaxAnisotropy());
    const sets = key.split(",").map((slot) => ({ slot, held: acquireSet(land, tier, slot, aniso) }));
    const sky = acquireTexture(landAssetUrl(land, tier, "sky.webp"), "sky");
    const ready = Promise.all([Promise.all(sets.map((s) => s.held.set)), sky.texture]);
    return {
      sets,
      ready,
      release() {
        sets.forEach((s) => s.held.release());
        sky.release();
      },
    };
  }, [gl, land, tier, key]);

  useEffect(() => {
    let cancelled = false;
    let unregister: (() => void) | null = null;
    const bound = groundSets[land] as unknown as Record<string, Parameters<typeof bindGroundSet>[0]>;
    void assets.ready.then(([loaded, sky]: [TextureSet[], Awaited<(typeof assets.ready)>[1]]) => {
      if (cancelled) return;
      loaded.forEach((set, i) => {
        // Upload now, in the background, rather than on the first frame they are seen.
        gl.initTexture(set.alb);
        gl.initTexture(set.nor);
        gl.initTexture(set.arm);
        bindGroundSet(bound[assets.sets[i].slot], set);
      });
      unregister = registerLandSky(land, sky, gl);
    });
    return () => {
      cancelled = true;
      unregister?.();
      for (const s of assets.sets) bindGroundSet(bound[s.slot], null);
      assets.release();
    };
  }, [assets, gl, land]);

  return assets.ready;
}
