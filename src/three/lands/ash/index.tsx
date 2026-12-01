"use client";

import { useEffect, useMemo } from "react";
import {
  BufferGeometry,
  CylinderGeometry,
  Matrix4,
  Quaternion,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { createNoise3D } from "simplex-noise";
import { emitCue, onLandAction } from "@/lib/experience-store";
import { buildDeadTree, pickDeadTreeKind } from "../../geometry/dead-tree";
import { Footprints } from "../../journey/footprints";
import { createGroundSlice } from "../../journey/ground";
import { createRealGroundMaterial, groundSets } from "../../journey/ground-pbr";
import { createRealPropMaterial } from "../../journey/prop-pbr";
import { useLandAssets } from "../../journey/use-land-assets";
import { LandRoot } from "../../journey/land-root";
import { LAND_D, SEAM_Z, groundHeight, pathFrame, pathOffset } from "../../journey/path";
import { landFx } from "../../journey/state";
import type { LandProps } from "../../journey/streamer";
import type { QualityTier } from "../../lib/quality";
import { buildBoulder } from "../../geometry/boulder";
import { createRng } from "../../lib/random";
import { shared } from "../../world";

/**
 * 灰 — the dead plain. Cracked earth under a pale haze, ash falling like
 * snow, charred trees (the same generator as the island's sakura, burnt
 * bare, in scanned sakura bark), and a smothered sun low ahead, over the
 * island he can't yet see. Ground, bark and sky are CC0 photo-scans (Poly
 * Haven), streamed with the land.
 */

const COUNTS: Record<QualityTier["name"], { spacing: number; trees: number; stones: number }> = {
  high: { spacing: 0.75, trees: 36, stones: 70 },
  medium: { spacing: 1, trees: 26, stones: 50 },
  low: { spacing: 1.4, trees: 15, stones: 30 },
};
const DRAW_COOLDOWN = 1.7;

const v = new Vector3();
const dir = new Vector3();
const m4 = new Matrix4();
const q = new Quaternion();
const s = new Vector3();
const UP = new Vector3(0, 1, 0);

function besidePath(d: number, off: number, out: Vector3) {
  pathFrame(d, v, dir);
  out.set(v.x - dir.z * off, 0, v.z + dir.x * off);
  out.y = groundHeight(out.x, out.z);
  return out;
}

/**
 * A stand of charred, dead trees of several kinds (oaks, forked trees,
 * snags, dead pines, saplings), each grown from its own seed: no two alike.
 */
function buildDeadTrees(count: number) {
  const rng = createRng(2601);
  const parts: BufferGeometry[] = [];
  const at = new Vector3();
  const [from, to] = LAND_D.ash;
  for (let i = 0; i < count; i++) {
    const d = from + ((i + rng.next()) / count) * (to - from + 10) - 4;
    const side = i % 2 === 0 ? 1 : -1;
    // Most stand near the path; every third is further out, a silhouette in the haze.
    const off = side * (i % 3 === 0 ? rng.range(17, 42) : rng.range(4, 15));
    besidePath(d, off, at);
    if (pathOffset(at.x, at.z) < 3) continue;
    // The plain opens onto the coast: no trees near the path at its end
    // (the camera rises over it there) and none on the beach.
    if (d > to - 12 && (Math.abs(off) < 14 || d > to - 2)) continue;
    const kind = pickDeadTreeKind(rng);
    const tree = buildDeadTree(kind, 4000 + i * 17);
    // Further out they may stand taller; a few lean, as if half-felled.
    const scale = rng.range(0.85, 1.15) * (Math.abs(off) > 16 ? 1.25 : 1);
    const lean = rng.next() < 0.2 ? rng.range(0.12, 0.3) : 0;
    const rot = new Quaternion()
      .setFromAxisAngle(UP, rng.range(0, Math.PI * 2))
      .multiply(q.setFromAxisAngle(new Vector3(1, 0, 0), lean));
    tree.applyMatrix4(m4.compose(at.clone().setY(at.y - 0.05), rot, s.setScalar(scale)));
    parts.push(tree);
  }
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/** Stones and a few fallen trunks scattered over the plain. */
function buildRubble(count: number) {
  const rng = createRng(2707);
  const n3 = createNoise3D(createRng(2708).next);
  const parts: BufferGeometry[] = [];
  const at = new Vector3();
  const [from, to] = LAND_D.ash;
  for (let i = 0; i < count; i++) {
    const d = rng.range(from - 4, to + 6);
    const side = rng.next() < 0.5 ? -1 : 1;
    const off = side * rng.range(2.2, 30);
    besidePath(d, off, at);
    if (pathOffset(at.x, at.z) < 1.8) continue;
    if (i % 9 === 0) {
      // A fallen, burnt trunk.
      const len = rng.range(2.5, 5);
      const g = new CylinderGeometry(0.16, 0.24, len, 7).rotateZ(Math.PI / 2);
      // Projected triplanar, like the boulders it merges with: no UVs needed.
      g.deleteAttribute("uv");
      g.applyMatrix4(m4.compose(at.clone().setY(at.y + 0.12), q.setFromAxisAngle(UP, rng.range(0, 6.28)), s.set(1, 1, 1)));
      parts.push(g.toNonIndexed());
      g.dispose();
      continue;
    }
    const r = rng.range(0.15, 0.55);
    const g = buildBoulder(n3, rng, { detail: 2, squash: 0.6, fractures: 2 });
    g.applyMatrix4(m4.compose(at.clone().setY(at.y - r * 0.2), q.setFromAxisAngle(UP, rng.range(0, 6.28)), s.setScalar(r)));
    parts.push(g);
  }
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

export default function AshLand({ tier }: LandProps) {
  const counts = COUNTS[tier.name];
  const assets = useLandAssets("ash", tier.name, ["floor", "path", "bark"]);
  const world = useMemo(
    () => ({
      ground: createGroundSlice(SEAM_Z.ash, SEAM_Z.arrival, counts.spacing),
      groundMaterial: createRealGroundMaterial("ash"),
      trees: buildDeadTrees(counts.trees),
      // Burnt sakura: the scanned bark, charred black in patches, ash on every upturned face.
      treeMaterial: createRealPropMaterial({
        name: "ZenCharredTree",
        color: "#8A8480",
        roughness: 0.9,
        set: groundSets.ash.bark,
        scale: 1.4,
        char: 0.8,
        cap: { color: "#7A7672", amount: 0.4, roughness: 0.95 },
      }),
      rubble: buildRubble(counts.stones),
      // Clods of the same cracked earth, ash settled on top.
      rubbleMaterial: createRealPropMaterial({
        name: "ZenAshRubble",
        color: "#9A9590",
        roughness: 0.92,
        set: groundSets.ash.floor,
        scale: 2.2,
        cap: { color: "#A29E99", amount: 0.8, roughness: 0.95 },
      }),
    }),
    [counts.spacing, counts.trees, counts.stones],
  );

  useEffect(
    () => () => {
      for (const value of Object.values(world)) value.dispose();
    },
    [world],
  );

  // The katana: drawn once, cutting a clean arc through the falling ash.
  useEffect(
    () =>
      onLandAction((land) => {
        if (land !== "ash") return;
        const now = shared.uTime.value;
        if (now - landFx.draw < DRAW_COOLDOWN) return;
        landFx.draw = now;
        emitCue("draw", 1);
      }),
    [],
  );

  return (
    <LandRoot id="ash" near={[4.55, 7]} version={tier.name} assets={assets}>
      <mesh geometry={world.ground} material={world.groundMaterial} receiveShadow />
      <mesh geometry={world.trees} material={world.treeMaterial} castShadow receiveShadow />
      <mesh geometry={world.rubble} material={world.rubbleMaterial} castShadow receiveShadow />
      <Footprints from={LAND_D.ash[0] - 2} to={LAND_D.ash[1] + 4} step={0.65} hollow={0.62} rim={1.1} />
    </LandRoot>
  );
}
