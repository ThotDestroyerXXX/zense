import { BufferAttribute, BufferGeometry, CatmullRomCurve3, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { createRng, type Rng } from "../lib/random";

/**
 * Dead trees for the ash plain, grown from seeded rules. Each kind has its
 * own habit; within a kind every tree differs (height, lean, how it forks,
 * which limbs snapped):
 *
 *   oak      a stout trunk that splits into a few heavy limbs climbing at an
 *            angle, each forking again, the crown ragged with broken tips
 *   fork     a slender trunk dividing low into two or three leaders that
 *            rise in a V, with thin twigs reaching up
 *   snag     a tall dead trunk snapped off near the top, a few short stubs
 *   pine     a straight trunk with whorls of short, dead, drooping branches
 *            up its length and a broken top
 *   sapling  a thin young tree, its fine twigs all reaching up
 *
 * Branches grow toward the light (an upward pull at every segment), so
 * limbs climb diagonally rather than spreading flat.
 */

export type DeadTreeKind = "oak" | "fork" | "snag" | "pine" | "sapling";

type Habit = {
  height: [number, number];
  radius: [number, number];
  lean: number;
  /** Levels of branching below the trunk. */
  levels: number;
  /** Children per branch, by level (trunk first). */
  children: [number, number][];
  /** Where children start along their parent (0..1). */
  from: number[];
  /** Angle of a child away from its parent, by level (radians). */
  angle: [number, number][];
  /** Upward pull per segment (0 none, ~0.3 strong). */
  up: number;
  gnarl: number;
  /** Child length relative to its parent, by level. */
  decay: [number, number][];
  /** Chance a tip is snapped off (blunt and short). */
  broken: number;
  /** Whether the parent carries on as a leader beyond its children. */
  leader: boolean;
};

const HABITS: Record<DeadTreeKind, Habit> = {
  oak: {
    height: [3.4, 4.6],
    radius: [0.2, 0.28],
    lean: 0.08,
    levels: 3,
    children: [[3, 4], [2, 3], [2, 3], [1, 2]],
    from: [0.55, 0.35, 0.3, 0.3],
    angle: [[0.5, 0.85], [0.35, 0.7], [0.35, 0.75], [0.3, 0.7]],
    up: 0.12,
    gnarl: 0.2,
    decay: [[0.62, 0.78], [0.58, 0.72], [0.55, 0.7], [0.5, 0.65]],
    broken: 0.35,
    leader: false,
  },
  fork: {
    height: [3.6, 5.0],
    radius: [0.13, 0.18],
    lean: 0.1,
    levels: 3,
    children: [[2, 3], [2, 3], [1, 3], [1, 2]],
    from: [0.35, 0.45, 0.4, 0.4],
    angle: [[0.25, 0.45], [0.3, 0.55], [0.3, 0.6], [0.3, 0.6]],
    up: 0.22,
    gnarl: 0.16,
    decay: [[0.75, 0.9], [0.55, 0.7], [0.5, 0.65], [0.45, 0.6]],
    broken: 0.25,
    leader: false,
  },
  snag: {
    height: [3.0, 5.2],
    radius: [0.16, 0.24],
    lean: 0.12,
    levels: 1,
    children: [[2, 5], [0, 1]],
    from: [0.35, 0.5],
    angle: [[0.6, 1.0], [0.4, 0.7]],
    up: 0.1,
    gnarl: 0.12,
    decay: [[0.12, 0.25], [0.4, 0.6]],
    broken: 0.9,
    leader: true,
  },
  pine: {
    height: [4.4, 6.2],
    radius: [0.15, 0.21],
    lean: 0.05,
    levels: 1,
    children: [[14, 22], [0, 1]],
    from: [0.3, 0.5],
    angle: [[1.25, 1.55], [0.4, 0.7]],
    up: -0.04,
    gnarl: 0.1,
    decay: [[0.12, 0.26], [0.4, 0.6]],
    broken: 0.6,
    leader: true,
  },
  sapling: {
    height: [1.8, 2.8],
    radius: [0.05, 0.075],
    lean: 0.12,
    levels: 3,
    children: [[3, 5], [2, 3], [1, 3], [1, 2]],
    from: [0.35, 0.4, 0.4, 0.4],
    angle: [[0.35, 0.6], [0.3, 0.6], [0.3, 0.6], [0.3, 0.6]],
    up: 0.26,
    gnarl: 0.14,
    decay: [[0.45, 0.65], [0.5, 0.65], [0.5, 0.6], [0.45, 0.6]],
    broken: 0.2,
    leader: true,
  },
};

const UP = new Vector3(0, 1, 0);

function perpendicular(dir: Vector3, rng: Rng) {
  const helper = Math.abs(dir.y) < 0.9 ? UP : new Vector3(1, 0, 0);
  const a = new Vector3().crossVectors(dir, helper).normalize();
  const b = new Vector3().crossVectors(dir, a).normalize();
  const t = rng.range(0, Math.PI * 2);
  return a.multiplyScalar(Math.cos(t)).add(b.multiplyScalar(Math.sin(t))).normalize();
}

/** A tapered, slightly ridged tube along a curve (position and normal only). */
function tube(curve: CatmullRomCurve3, r0: number, r1: number, tubular: number, radial: number, flare: boolean, rng: Rng) {
  const frames = curve.computeFrenetFrames(tubular, false);
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  const p = new Vector3();
  const phase = rng.range(0, 10);
  for (let i = 0; i <= tubular; i++) {
    const t = i / tubular;
    curve.getPointAt(t, p);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    let r = r0 + (r1 - r0) * t;
    if (flare) r *= 1 + 0.9 * Math.pow(1 - t, 7);
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const cx = Math.cos(a);
      const cy = Math.sin(a);
      const nx = cx * N.x + cy * B.x;
      const ny = cx * N.y + cy * B.y;
      const nz = cx * N.z + cy * B.z;
      // Split, weathered bark: ridges and cracks along the grain.
      const rr = r * (1 + 0.08 * Math.sin(a * 5 + t * 9 + phase) + 0.04 * Math.sin(a * 11 - t * 17));
      pos.push(p.x + nx * rr, p.y + ny * rr, p.z + nz * rr);
      nor.push(nx, ny, nz);
    }
  }
  const stride = radial + 1;
  for (let i = 0; i < tubular; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3));
  g.setIndex(idx);
  return g;
}

/** One dead tree of the given kind, rooted at the origin, growing up +y. */
export function buildDeadTree(kind: DeadTreeKind, seed: number) {
  const h = HABITS[kind];
  const rng = createRng(seed);
  const parts: BufferGeometry[] = [];

  const grow = (start: Vector3, dir: Vector3, length: number, radius: number, level: number) => {
    const segments = level === 0 ? 5 : 3;
    const pts = [start.clone()];
    const d = dir.clone().normalize();
    const p = start.clone();
    for (let i = 1; i <= segments; i++) {
      const g = h.gnarl * (level === 0 ? 0.6 : 1);
      d.add(new Vector3(rng.gauss() * g, rng.gauss() * g * 0.4, rng.gauss() * g));
      // Toward the light: every segment turns a little more upward.
      d.y += h.up;
      d.normalize();
      p.addScaledVector(d, length / segments);
      pts.push(p.clone());
    }
    const curve = new CatmullRomCurve3(pts, false, "catmullrom", 0.5);
    const terminal = level >= h.levels;
    const snapped = (terminal || level > 0) && rng.next() < h.broken;
    // A snapped tip stays thick: the break, not a taper.
    const r1 = snapped ? radius * rng.range(0.55, 0.75) : radius * (terminal ? 0.18 : 0.45);
    const radial = level === 0 ? 11 : level === 1 ? 8 : level === 2 ? 6 : 5;
    const tubular = level === 0 ? 12 : Math.max(4, 8 - level);
    parts.push(tube(curve, radius, Math.max(0.006, r1), tubular, radial, level === 0, rng));
    if (terminal) return;

    const [cMin, cMax] = h.children[level];
    const count = Math.round(rng.range(cMin, cMax + 0.99));
    const [aMin, aMax] = h.angle[level];
    const [dMin, dMax] = h.decay[level];
    const azBase = rng.range(0, Math.PI * 2);
    for (let i = 0; i < count; i++) {
      // Children along the upper part of the parent (whorls for the pine).
      const t = level === 0 && kind === "pine" ? h.from[0] + (i / count) * (1 - h.from[0]) * 0.95 : rng.range(h.from[level], 1);
      const at = curve.getPointAt(Math.min(0.98, t));
      const tangent = curve.getTangentAt(Math.min(0.98, t)).normalize();
      let childDir: Vector3;
      if (level === 0) {
        // Round the trunk, evenly but not exactly.
        const az = azBase + i * 2.4 + rng.range(-0.35, 0.35);
        const side = new Vector3(Math.cos(az), 0, Math.sin(az));
        const elev = Math.PI / 2 - rng.range(aMin, aMax);
        childDir = side.multiplyScalar(Math.cos(elev)).addScaledVector(UP, Math.sin(elev)).normalize();
      } else {
        childDir = tangent.clone().applyAxisAngle(perpendicular(tangent, rng), rng.range(aMin, aMax));
        // Still reaching upward, never down.
        if (childDir.y < 0.25) childDir.y = 0.25 + rng.range(0, 0.2);
        childDir.normalize();
      }
      // Higher children are shorter (a tapering crown).
      const taper = kind === "pine" ? 1.15 - t * 0.85 : 1 - (t - h.from[level]) * 0.35;
      const len = length * rng.range(dMin, dMax) * taper;
      const rad = radius * (level === 0 ? rng.range(0.45, 0.62) : rng.range(0.5, 0.68)) * (kind === "pine" ? 0.5 : 1);
      grow(at, childDir, len, rad, level + 1);
    }
    // Some kinds carry their trunk on above the branches (and snap it off).
    if (h.leader && level === 0) {
      const top = pts[pts.length - 1];
      const tangent = curve.getTangentAt(1).normalize();
      const len = length * rng.range(0.18, 0.32);
      const tipPts = [top.clone(), top.clone().addScaledVector(tangent, len * 0.5), top.clone().addScaledVector(tangent, len)];
      parts.push(tube(new CatmullRomCurve3(tipPts), r1, r1 * rng.range(0.4, 0.7), 4, radial, false, rng));
    }
  };

  const height = rng.range(...h.height);
  const lean = rng.range(-h.lean, h.lean);
  const leanAz = rng.range(0, Math.PI * 2);
  const trunkDir = new Vector3(Math.cos(leanAz) * lean, 1, Math.sin(leanAz) * lean).normalize();
  // The trunk carries its children from partway up; its own length is the tree's height.
  grow(new Vector3(0, -0.15, 0), trunkDir, height, rng.range(...h.radius), 0);

  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/** A seeded mix for a stand of dead trees: mostly oaks and forks, a few snags, pines and saplings. */
export function pickDeadTreeKind(rng: Rng): DeadTreeKind {
  const r = rng.next();
  if (r < 0.3) return "oak";
  if (r < 0.55) return "fork";
  if (r < 0.72) return "snag";
  if (r < 0.87) return "pine";
  return "sapling";
}
