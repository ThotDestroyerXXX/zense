"use client";

import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { atmosphere } from "../../journey/atmosphere";
import { createGroundSlice } from "../../journey/ground";
import { createRealGroundMaterial } from "../../journey/ground-pbr";
import { LandRoot } from "../../journey/land-root";
import { useLandAssets } from "../../journey/use-land-assets";
import { SEAM_Z } from "../../journey/path";
import type { LandProps } from "../../journey/streamer";
import type { QualityTier } from "../../lib/quality";
import { JOURNEY_ORIGIN } from "../../world";
import { createBamboo, bambooUniforms } from "./bamboo";
import { Lightning } from "./lightning";
import { RainSplashes } from "./splashes";

/**
 * 雨 — the storm. A bamboo forest in the foothills, a trodden mud path,
 * driving rain and lightning. Streamed as its own chunk and compiled in the
 * background while the visitor is still on the island; its photo-scanned
 * ground (Poly Haven, CC0) and storm sky stream with it.
 */

const COUNTS: Record<QualityTier["name"], { stalks: number; leaves: number; spacing: number; splashes: number }> = {
  high: { stalks: 2600, leaves: 14, spacing: 0.75, splashes: 700 },
  medium: { stalks: 1700, leaves: 11, spacing: 1, splashes: 420 },
  low: { stalks: 950, leaves: 8, spacing: 1.4, splashes: 200 },
};

export default function StormLand({ tier, capture }: LandProps) {
  const counts = COUNTS[tier.name];
  const ground = useMemo(
    () => ({
      geometry: createGroundSlice(JOURNEY_ORIGIN.z + 60, SEAM_Z.snow, counts.spacing),
      material: createRealGroundMaterial("rain"),
    }),
    [counts.spacing],
  );

  // The streamed assets: the ground's two texture sets and the storm sky.
  const assets = useLandAssets("rain", tier.name, ["floor", "path"]);
  const bamboo = useMemo(() => createBamboo(counts.stalks, counts.leaves), [counts.stalks, counts.leaves]);

  useEffect(
    () => () => {
      ground.geometry.dispose();
      ground.material.dispose();
    },
    [ground],
  );
  useEffect(() => () => bamboo.dispose(), [bamboo]);

  // The storm wind: a steady push with gusts.
  useFrame(() => {
    const g = atmosphere.gust;
    bambooUniforms.uStormWind.value.set(1.1 + g * 1.4, 0.35 + g * 0.5).multiplyScalar(g > 0 ? 1 : 0);
  });

  return (
    <LandRoot id="rain" near={[0, 3.45]} version={tier.name} assets={assets}>
      <mesh geometry={ground.geometry} material={ground.material} receiveShadow />
      <mesh geometry={bamboo.stalks} material={bamboo.stalkMaterial} />
      <mesh geometry={bamboo.leaves} material={bamboo.leafMaterial} />
      <Lightning capture={capture} />
      {capture ? null : <RainSplashes count={counts.splashes} />}
    </LandRoot>
  );
}
