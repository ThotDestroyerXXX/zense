import { BufferAttribute, IcosahedronGeometry, Vector3, type BufferGeometry } from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Rng } from "../lib/random";

const v = new Vector3();
const planeN = new Vector3();

/**
 * A weathered boulder: a dense sphere broken along a few fracture planes
 * (flat faces, sharp edges), roughened with noise, its base flattened where
 * it sits. Smooth normals, returned non-indexed (ready to merge).
 */
export function buildBoulder(
  n3: (x: number, y: number, z: number) => number,
  rng: Rng,
  opts: { detail?: number; squash?: number; fractures?: number } = {},
): BufferGeometry {
  const base = new IcosahedronGeometry(1, opts.detail ?? 3);
  base.deleteAttribute("normal");
  base.deleteAttribute("uv");
  const g = mergeVertices(base);
  base.dispose();
  const seed = rng.next() * 100;
  const planes: { n: Vector3; d: number }[] = [];
  for (let i = 0; i < (opts.fractures ?? 3); i++) {
    const n = new Vector3(rng.range(-1, 1), rng.range(-0.3, 1), rng.range(-1, 1)).normalize();
    planes.push({ n, d: rng.range(0.55, 0.85) });
  }
  const squash = opts.squash ?? 0.75;
  const p = g.attributes.position as BufferAttribute;
  for (let k = 0; k < p.count; k++) {
    v.fromBufferAttribute(p, k);
    // Lumpy mass, then fine roughness.
    const big = n3(v.x * 1.1 + seed, v.y * 1.1, v.z * 1.1) * 0.22;
    const fine = n3(v.x * 4.2 + seed, v.y * 4.2, v.z * 4.2) * 0.05;
    v.multiplyScalar(1 + big + fine);
    // Fracture planes: everything beyond a plane is cut back onto it.
    for (const pl of planes) {
      planeN.copy(pl.n);
      const dist = v.dot(planeN) - pl.d;
      if (dist > 0) v.addScaledVector(planeN, -dist * 0.92);
    }
    v.y *= squash;
    // Flat where it rests on the ground.
    if (v.y < -0.35 * squash) v.y = -0.35 * squash + (v.y + 0.35 * squash) * 0.25;
    p.setXYZ(k, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  const out = g.toNonIndexed();
  g.dispose();
  return out;
}
