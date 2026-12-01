"use client";

import { useEffect, useMemo } from "react";
import { BufferAttribute, BufferGeometry, CylinderGeometry, IcosahedronGeometry, Matrix4, Quaternion, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { createNoise3D } from "simplex-noise";
import { burst, onFootfall, onLandAction } from "@/lib/experience-store";
import { Footprints } from "../../journey/footprints";
import { createGroundMaterial, createGroundSlice } from "../../journey/ground";
import { LandRoot } from "../../journey/land-root";
import { ISLAND_CLIMB, LAND_D, SEAM_Z, groundHeight, pathFrame, pathOffset, walkHeight } from "../../journey/path";
import { journey } from "../../journey/state";
import type { LandProps } from "../../journey/streamer";
import type { QualityTier } from "../../lib/quality";
import { createRng } from "../../lib/random";
import { ripples } from "../../ripples";
import { shared } from "../../world";
import { createCappedMaterial } from "../snow/materials";

/**
 * 島 — home. The ash thins over a beach at dawn; he walks down the sand,
 * wades the shallows (rings spreading from every step), climbs the stepping
 * stones onto the island, and kneels beneath the sakura to lay down his
 * sword. The island itself (water, tree, lantern, petals, wordmark) is the
 * hero's, which returns here; this land adds the coast and the way across.
 */

const COUNTS: Record<QualityTier["name"], { spacing: number; rocks: number; logs: number }> = {
  high: { spacing: 0.75, rocks: 46, logs: 7 },
  medium: { spacing: 1, rocks: 32, logs: 5 },
  low: { spacing: 1.4, rocks: 20, logs: 3 },
};

/** Where the beach slice ends, under the shallows (the water hides the rest). */
const SEABED_Z = 10;

const v = new Vector3();
const dir = new Vector3();
const at = new Vector3();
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

/** A weathered stone: a squashed, noise-displaced icosahedron. */
function stone(n3: (x: number, y: number, z: number) => number, seed: number, r: number, flat: number) {
  const g = new IcosahedronGeometry(1, 1);
  const p = g.attributes.position as BufferAttribute;
  for (let k = 0; k < p.count; k++) {
    v.fromBufferAttribute(p, k);
    const n = 1 + n3(v.x * 1.3 + seed, v.y * 1.3, v.z * 1.3) * 0.22;
    p.setXYZ(k, v.x * n * r, v.y * n * r * flat, v.z * n * r);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * Rocks along the beach and out in the shallows, and the stepping stones he
 * climbs onto the island: their tops sit exactly where his feet land.
 */
function buildRocks(count: number) {
  const rng = createRng(3301);
  const n3 = createNoise3D(createRng(3302).next);
  const parts: BufferGeometry[] = [];
  const [from, to] = LAND_D.arrival;
  for (let i = 0; i < count; i++) {
    const d = rng.range(from - 2, to - 8);
    const side = rng.next() < 0.5 ? -1 : 1;
    const off = side * rng.range(2.4, i % 3 === 0 ? 34 : 14);
    besidePath(d, off, at);
    if (pathOffset(at.x, at.z) < 2) continue;
    if (Math.hypot(at.x, at.z) < ISLAND_CLIMB + 1) continue;
    const r = rng.range(0.18, i % 7 === 0 ? 1.1 : 0.55);
    const g = stone(n3, i * 3.1, r, rng.range(0.45, 0.8));
    g.applyMatrix4(m4.compose(at.clone().setY(at.y - r * 0.25), q.setFromAxisAngle(UP, rng.range(0, 6.28)), s.set(1, 1, 1)));
    parts.push(g);
  }
  // The stepping stones, flat-topped, up the island's flank.
  for (const [i, r] of [5.1, 4.35, 3.6].entries()) {
    // Find where the path crosses radius r.
    let d = to - 1;
    for (let k = to - 12; k < to; k += 0.05) {
      pathFrame(k, v, dir);
      if (Math.hypot(v.x, v.z) <= r) {
        d = k;
        break;
      }
    }
    pathFrame(d, v, dir);
    const top = walkHeight(v.x, v.z);
    const size = 0.48 - i * 0.04;
    const g = stone(n3, 40 + i, size, 1);
    // Flatten the upper half into a tread.
    const p = g.attributes.position as BufferAttribute;
    for (let k = 0; k < p.count; k++) p.setY(k, Math.min(p.getY(k), size * 0.18));
    g.computeVertexNormals();
    // Deep enough to stand on the sea floor.
    g.applyMatrix4(m4.makeScale(1, 1 + (top + 0.5) / size, 1));
    g.applyMatrix4(
      m4.compose(
        new Vector3(v.x, top - size * 0.18 * (1 + (top + 0.5) / size), v.z),
        q.setFromAxisAngle(UP, i * 1.3),
        s.set(1, 1, 1),
      ),
    );
    parts.push(g);
  }
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/** Driftwood washed up along the tide line. */
function buildLogs(count: number) {
  const rng = createRng(3401);
  const parts: BufferGeometry[] = [];
  const [from] = LAND_D.arrival;
  for (let i = 0; i < count; i++) {
    const d = rng.range(from + 4, from + 22);
    const side = i % 2 === 0 ? 1 : -1;
    besidePath(d, side * rng.range(3, 16), at);
    const len = rng.range(1.4, 3.4);
    const g = new CylinderGeometry(0.07, 0.11, len, 7).rotateZ(Math.PI / 2);
    g.applyMatrix4(m4.compose(at.clone().setY(at.y + 0.05), q.setFromAxisAngle(UP, rng.range(0, 6.28)), s.set(1, 1, 1)));
    parts.push(g.toNonIndexed());
    g.dispose();
  }
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/** Path distance where he steps into the sea (prints end there). */
function waterlineD() {
  const [from, to] = LAND_D.arrival;
  for (let d = from; d < to; d += 0.25) {
    pathFrame(d, v, dir);
    if (v.y < 0.02) return d;
  }
  return to;
}

export default function ArrivalLand({ tier }: LandProps) {
  const counts = COUNTS[tier.name];
  const world = useMemo(
    () => ({
      ground: createGroundSlice(SEAM_Z.arrival, SEABED_Z, counts.spacing),
      groundMaterial: createGroundMaterial(),
      rocks: buildRocks(counts.rocks),
      rockMaterial: createCappedMaterial("#2A2330", { cap: 0.35, grain: 0.7, capColor: "#8A7480", name: "ZenShoreRock" }),
      logs: buildLogs(counts.logs),
      logMaterial: createCappedMaterial("#4A3E40", { cap: 0.5, grain: 0.9, capColor: "#A8988F", name: "ZenDriftwood" }),
    }),
    [counts.spacing, counts.rocks, counts.logs],
  );
  const shoreline = useMemo(() => waterlineD(), []);

  useEffect(
    () => () => {
      for (const value of Object.values(world)) value.dispose();
    },
    [world],
  );

  // Home: the blossoms let go, as they did at the start.
  useEffect(
    () =>
      onLandAction((land) => {
        if (land === "arrival") burst("button");
      }),
    [],
  );

  // Wading: rings spread from every step in the shallows.
  useEffect(() => {
    let side = 1;
    return onFootfall((strength, depth) => {
      if (depth < 0.04) return;
      pathFrame(journey.d, v, dir);
      side = -side;
      ripples.tryAdd(v.x - dir.z * 0.13 * side, v.z + dir.x * 0.13 * side, shared.uTime.value, 0.4 + 0.5 * strength, 0);
    });
  }, []);

  return (
    <LandRoot id="arrival" near={[5.6, 8]} version={tier.name}>
      <mesh geometry={world.ground} material={world.groundMaterial} />
      <mesh geometry={world.rocks} material={world.rockMaterial} />
      <mesh geometry={world.logs} material={world.logMaterial} />
      <Footprints from={LAND_D.ash[1] + 4} to={shoreline} step={0.65} hollow={0.7} rim={1.06} />
    </LandRoot>
  );
}
