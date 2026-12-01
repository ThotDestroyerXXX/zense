import {
  BufferAttribute,
  CircleGeometry,
  Color,
  IcosahedronGeometry,
  LatheGeometry,
  SplineCurve,
  Vector2,
} from "three";
import { createNoise2D, createNoise3D } from "simplex-noise";
import { createRng } from "../lib/random";
import { ISLAND, STONES } from "../world";

/**
 * Procedural island: a lathed rock mass with an irregular coastline and
 * faceted cliffs, a raked-sand disc on top, and a few flat-shaded stones.
 */

function smoothstep(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export function buildIsland(seed = 5) {
  const rng = createRng(seed);
  const noise2 = createNoise2D(rng.next);
  const noise3 = createNoise3D(rng.next);

  /** Irregular coastline: radial scale by angle, shared by rock and sand so they meet. */
  const coast = (angle: number) =>
    1 + noise2(Math.cos(angle) * 0.9, Math.sin(angle) * 0.9) * 0.11 + noise2(Math.cos(angle) * 2.3 + 4, Math.sin(angle) * 2.3) * 0.04;

  // Rock profile, bottom to top (x = radius, y = height).
  const profile = new SplineCurve(
    [
      [3.0, -1.9],
      [3.62, -0.6],
      [3.44, -0.06],
      [3.3, 0.24],
      [3.12, 0.52],
      [2.98, 0.8],
      [2.84, 1.0],
      [2.72, 1.11],
      [ISLAND.sandRadius + 0.02, 1.15],
      [ISLAND.sandRadius - 0.25, 1.05],
    ].map(([x, y]) => new Vector2(x, y)),
  );
  const lathe = new LatheGeometry(profile.getPoints(26), 72);
  const pos = lathe.attributes.position as BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const angle = Math.atan2(z, x);
    const r = Math.hypot(x, z);
    const w = smoothstep(1.14, 0.92, y);
    const n =
      noise3(x * 0.55, y * 0.8, z * 0.55) * 0.3 +
      noise3(x * 1.7, y * 2.3, z * 1.7) * 0.1 +
      noise3(x * 4.0, y * 5.0, z * 4.0) * 0.03;
    const rr = r * coast(angle) + n * w;
    const yy = y + noise3(x * 0.9 + 9, y, z * 0.9) * 0.07 * w;
    pos.setXYZ(i, Math.cos(angle) * rr, yy, Math.sin(angle) * rr);
  }

  // Faceted cliffs need unshared vertices.
  const rock = lathe.index ? lathe.toNonIndexed() : lathe;
  if (rock !== lathe) lathe.dispose();
  rock.computeVertexNormals();

  // Vertex colours: wet waterline, plum-grey cliffs, a hint of moss at the rim.
  const wet = new Color("#1B0D1D");
  const cliffA = new Color("#3A2136");
  const cliffB = new Color("#5B3A50");
  const moss = new Color("#4B4A3B");
  const rp = rock.attributes.position as BufferAttribute;
  const colors = new Float32Array(rp.count * 3);
  const c = new Color();
  for (let i = 0; i < rp.count; i++) {
    const x = rp.getX(i);
    const y = rp.getY(i);
    const z = rp.getZ(i);
    const n = noise3(x * 1.2, y * 1.5, z * 1.2) * 0.5 + 0.5;
    c.copy(cliffA).lerp(cliffB, n * 0.8);
    const mossAmt = smoothstep(0.78, 1.05, y) * smoothstep(0.35, 0.7, noise3(x * 2.1 + 3, y * 2, z * 2.1));
    c.lerp(moss, mossAmt * 0.75);
    c.lerp(wet, smoothstep(0.28, -0.05, y));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  rock.setAttribute("color", new BufferAttribute(colors, 3));

  // Sand disc on top, following the same coastline.
  const sand = new CircleGeometry(1, 120);
  sand.rotateX(-Math.PI / 2);
  const sp = sand.attributes.position as BufferAttribute;
  for (let i = 0; i < sp.count; i++) {
    const x = sp.getX(i);
    const z = sp.getZ(i);
    const r = Math.hypot(x, z);
    if (r < 1e-5) {
      sp.setXYZ(i, 0, ISLAND.topY, 0);
      continue;
    }
    const angle = Math.atan2(z, x);
    const rr = r * ISLAND.sandRadius * coast(angle) * 0.995;
    sp.setXYZ(i, Math.cos(angle) * rr, ISLAND.topY, Math.sin(angle) * rr);
  }
  sand.computeVertexNormals();

  // Stones: displaced icosahedra, flattened and half-buried in the sand.
  const stones = STONES.map(([sx, sz, sr], k) => {
    const g = new IcosahedronGeometry(1, 2);
    const p = g.attributes.position as BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      const z = p.getZ(i);
      const d = 1 + noise3(x * 1.3 + k * 7, y * 1.3, z * 1.3) * 0.22;
      p.setXYZ(i, x * d * sr, Math.max(y * d * sr * 0.72, -sr * 0.2), z * d * sr * 0.92);
    }
    g.rotateY(rng.range(0, Math.PI));
    g.translate(sx, ISLAND.topY + sr * 0.12, sz);
    // Polyhedra are already non-indexed; only convert when needed.
    const flat = g.index ? g.toNonIndexed() : g;
    if (flat !== g) g.dispose();
    flat.computeVertexNormals();
    return flat;
  });

  return { rock, sand, stones };
}

export type IslandGeometry = ReturnType<typeof buildIsland>;
