// Builds the ronin's body: sculpted in code as signed distance fields,
// meshed, simplified and skinned to the skeleton his animation drives.
//
//   node scripts/build-ronin.mjs
//
// Writes public/models/ronin.bin: a small JSON header (skeleton, layout)
// followed by the vertex and index arrays. Everything here is original and
// deterministic (seeded noise): run it again and you get the same ronin.
//
// The sculpt, in his rest pose (standing, arms hanging, facing −z, his right
// is +x, metres from the ground between his feet):
//   head   skull, jaw, brow, nose, ears, eyes, hair and a topknot
//   kimono the upper garment, collar and lapels, the red obi around the waist
//   hakama wide pleated trousers, divided below the knee, the back plate
//   arms   wide hanging sleeves, forearms, relaxed hands
//   feet   tabi socks on straw sandals
// The kasa, the travelling cape, the sash's tails and the katana are made at
// runtime (src/three/ronin), where they sway, swap and catch the light.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createNoise3D } from "simplex-noise";
import { MeshoptSimplifier } from "three/examples/jsm/libs/meshopt_simplifier.module.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(root, "public/models/ronin.bin");

/* ----------------------------------------------------------- skeleton */

// Bones as the runtime rig uses them (positions relative to the parent).
const BONES = [
  { name: "hips", parent: -1, pos: [0, 0.92, 0] },
  { name: "torso", parent: 0, pos: [0, 0, 0] },
  { name: "head", parent: 1, pos: [0, 0.55, 0] },
  { name: "shoulderR", parent: 1, pos: [0.235, 0.44, 0] },
  { name: "elbowR", parent: 3, pos: [0, -0.3, 0] },
  { name: "shoulderL", parent: 1, pos: [-0.235, 0.44, 0] },
  { name: "elbowL", parent: 5, pos: [0, -0.3, 0] },
  { name: "thighL", parent: 0, pos: [-0.105, 0, 0] },
  { name: "kneeL", parent: 7, pos: [0, -0.46, 0] },
  { name: "thighR", parent: 0, pos: [0.105, 0, 0] },
  { name: "kneeR", parent: 9, pos: [0, -0.46, 0] },
  // Ankles: the feet roll through each step and lie flat in seiza.
  { name: "footL", parent: 8, pos: [0, -0.4, 0] },
  { name: "footR", parent: 10, pos: [0, -0.4, 0] },
];
const B = Object.fromEntries(BONES.map((b, i) => [b.name, i]));

/** Materials, by id (src/three/ronin/body.ts draws them per pixel within each part). */
const MAT = { skin: 0, kimono: 1, hakama: 2, sash: 3, collar: 4, tabi: 5, straw: 6, hair: 7 };
/** Parts, by id: stored per vertex, so no triangle ever spans two of them. */
const PART = { head: 0, kimono: 1, hakama: 2, arm: 3, foot: 4 };

/* ----------------------------------------------------------- noise, SDF */

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const n3 = createNoise3D(rng(1987));
const fbm = (x, y, z) => n3(x, y, z) * 0.6 + n3(x * 2.03, y * 2.03, z * 2.03) * 0.3 + n3(x * 4.1, y * 4.1, z * 4.1) * 0.1;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const sstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
function smin(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
const smax = (a, b, k) => -smin(-a, -b, k);

function sphere(x, y, z, cx, cy, cz, r) {
  return Math.hypot(x - cx, y - cy, z - cz) - r;
}
function ellipsoid(x, y, z, cx, cy, cz, rx, ry, rz) {
  const px = (x - cx) / rx;
  const py = (y - cy) / ry;
  const pz = (z - cz) / rz;
  const k0 = Math.hypot(px, py, pz);
  const k1 = Math.hypot(px / rx, py / ry, pz / rz);
  return k1 === 0 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
}
function capsule(x, y, z, a, b, r) {
  const pax = x - a[0];
  const pay = y - a[1];
  const paz = z - a[2];
  const bax = b[0] - a[0];
  const bay = b[1] - a[1];
  const baz = b[2] - a[2];
  const h = clamp((pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz), 0, 1);
  return Math.hypot(pax - bax * h, pay - bay * h, paz - baz * h) - r;
}
/** A cone with rounded ends between a (radius r1) and b (radius r2), after Inigo Quilez. */
function roundCone(x, y, z, a, b, r1, r2) {
  const bax = b[0] - a[0];
  const bay = b[1] - a[1];
  const baz = b[2] - a[2];
  const l2 = bax * bax + bay * bay + baz * baz;
  const rr = r1 - r2;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  const pax = x - a[0];
  const pay = y - a[1];
  const paz = z - a[2];
  const yy = pax * bax + pay * bay + paz * baz;
  const zz = yy - l2;
  const xx = Math.hypot(pax * l2 - bax * yy, pay * l2 - bay * yy, paz * l2 - baz * yy);
  const x2 = xx * xx;
  const y2 = yy * yy * l2;
  const z2 = zz * zz * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(zz) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
  if (Math.sign(yy) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
  return (xx * Math.sqrt(a2 * il2) + yy * rr) * il2 - r1;
}
function roundBox(x, y, z, cx, cy, cz, hx, hy, hz, r) {
  const qx = Math.abs(x - cx) - hx + r;
  const qy = Math.abs(y - cy) - hy + r;
  const qz = Math.abs(z - cz) - hz + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r;
}

/* ----------------------------------------------------------- the parts */

// Each part: a distance field, its bounds, the meshing step, a triangle
// budget, and functions for the material and the bone weights of a point.

const head = {
  name: "head",
  id: PART.head,
  bounds: [[-0.12, 1.37, -0.14], [0.12, 1.79, 0.13]],
  step: 0.0035,
  budget: 3200,
  sdf(x, y, z) {
    let d = ellipsoid(x, y, z, 0, 1.646, 0.008, 0.082, 0.104, 0.097);
    d = smin(d, ellipsoid(x, y, z, 0, 1.574, -0.026, 0.06, 0.05, 0.066), 0.04);
    d = smin(d, capsule(x, y, z, [0, 1.39, 0.008], [0, 1.53, 0.0], 0.05), 0.03);
    // Cheekbones, brow, nose, ears.
    for (const s of [-1, 1]) {
      d = smin(d, ellipsoid(x, y, z, s * 0.044, 1.604, -0.06, 0.028, 0.022, 0.03), 0.02);
      d = smin(d, ellipsoid(x, y, z, s * 0.085, 1.626, 0.006, 0.011, 0.027, 0.019), 0.008);
    }
    d = smin(d, capsule(x, y, z, [-0.04, 1.659, -0.085], [0.04, 1.659, -0.085], 0.013), 0.015);
    d = smin(d, capsule(x, y, z, [0, 1.63, -0.093], [0, 1.594, -0.11], 0.012), 0.012);
    // Eye sockets, and the eyes in them.
    for (const s of [-1, 1]) {
      d = smax(d, -sphere(x, y, z, s * 0.034, 1.637, -0.094, 0.017), 0.01);
      d = Math.min(d, sphere(x, y, z, s * 0.034, 1.637, -0.087, 0.0122));
    }
    // A mouth, set firm.
    d = smax(d, -capsule(x, y, z, [-0.021, 1.568, -0.092], [0.021, 1.568, -0.092], 0.0035), 0.004);
    // Hair, bound back, and the topknot.
    const hair = this.hairMask(x, y, z);
    d -= hair * 0.006;
    d = smin(d, capsule(x, y, z, [0, 1.748, 0.045], [0, 1.756, -0.035], 0.016), 0.015);
    return d;
  },
  hairMask(x, y, z) {
    // The hairline: high on the forehead, low at the nape, round the ears.
    const line = 1.672 - Math.max(0, z) * 0.9 + Math.max(0, Math.abs(x) - 0.06) * 0.6;
    return sstep(line - 0.004, line + 0.006, y);
  },
  mat(x, y, z) {
    if (y > 1.735) return MAT.hair;
    if (this.hairMask(x, y, z) > 0.5) return MAT.hair;
    // Pupils/eyes read dark.
    for (const s of [-1, 1]) if (Math.hypot(x - s * 0.034, y - 1.637, z + 0.087) < 0.0132 && z < -0.08) return MAT.hair;
    return MAT.skin;
  },
  weights(x, y) {
    const t = sstep(1.42, 1.5, y);
    return [[B.head, t], [B.torso, 1 - t]];
  },
};

/** The kimono's lapels cross his chest, left over right, to the obi. */
function lapel(x, y) {
  // The visible edge: from the right of his neck down to his left side.
  const t = clamp((1.44 - y) / 0.44, 0, 1);
  return 0.05 - t * 0.17 - x;
}

const kimono = {
  name: "kimono",
  id: PART.kimono,
  bounds: [[-0.28, 0.86, -0.2], [0.28, 1.5, 0.19]],
  step: 0.005,
  budget: 6500,
  sdf(x, y, z) {
    let d = ellipsoid(x, y, z, 0, 1.03, 0.006, 0.168, 0.17, 0.122);
    d = smin(d, ellipsoid(x, y, z, 0, 1.25, 0.002, 0.186, 0.21, 0.12), 0.08);
    // Sloping shoulders, lower at the arm than at the neck.
    d = smin(d, capsule(x, y, z, [-0.19, 1.366, 0.012], [0, 1.408, 0.012], 0.062), 0.06);
    d = smin(d, capsule(x, y, z, [0, 1.408, 0.012], [0.19, 1.366, 0.012], 0.062), 0.06);
    // The collar standing round the base of the neck.
    const ring = Math.hypot(Math.hypot(x, (z - 0.01) * 1.1) - 0.072, y - 1.43) - 0.019;
    d = smin(d, ring, 0.03);
    // Loose cloth, a little away from the body.
    d -= 0.012;
    // Folds: hanging from the shoulders, gathered into the obi.
    const ang = Math.atan2(x, z + 0.02);
    const hang = sstep(1.42, 1.12, y);
    d += Math.sin(ang * 9 + fbm(x * 4, y * 2, z * 4) * 2.2) * 0.0045 * hang;
    d += fbm(x * 9, y * 5, z * 9) * 0.003;
    // The lapel's edge stands a little proud of the chest.
    if (z < 0) {
      const e = lapel(x, y);
      d -= Math.exp(-((e / 0.012) ** 2)) * 0.004 * sstep(0.98, 1.05, y);
      // Inside the V the under-kimono and the throat lie deeper.
      const inV = y > 1.24 && Math.abs(x) < (y - 1.24) * 0.32 + 0.01;
      if (inV) d += 0.008 * sstep(1.24, 1.32, y);
    }
    // The obi: a firm band round the waist.
    const band = Math.max(ellipsoid(x, y, z, 0, 0.968, 0.006, 0.188, 1, 0.142), Math.abs(y - 0.968) - 0.058);
    d = smin(d, band, 0.012);
    // Cut off inside the hakama and at the neck.
    d = smax(d, 0.9 - y, 0.01);
    return d;
  },
  mat(x, y, z) {
    if (y < 1.03 && y > 0.903) return MAT.sash;
    if (z < 0 && y > 1.24 && Math.abs(x) < (y - 1.24) * 0.32 + 0.01) {
      // The white collar of the under-kimono, the throat between.
      return Math.abs(x) > (y - 1.24) * 0.32 - 0.012 ? MAT.collar : MAT.skin;
    }
    return MAT.kimono;
  },
  weights(x, y) {
    // Toward the shoulders the arms take some of it; low down, the hips.
    const side = x > 0 ? B.shoulderR : B.shoulderL;
    const s = sstep(0.17, 0.25, Math.abs(x)) * sstep(1.3, 1.4, y) * 0.5;
    const h = sstep(1.0, 0.9, y) * 0.5;
    return [[B.torso, 1 - s - h], [side, s], [B.hips, h]];
  },
};

const hakama = {
  name: "hakama",
  id: PART.hakama,
  bounds: [[-0.36, 0.08, -0.26], [0.36, 1.04, 0.26]],
  step: 0.0055,
  budget: 7000,
  legX(y) {
    return 0.095 + (0.84 - y) * 0.045;
  },
  sdf(x, y, z) {
    let d = ellipsoid(x, y, z, 0, 0.87, 0.012, 0.19, 0.14, 0.135);
    let legs = 1e9;
    for (const s of [-1, 1]) legs = Math.min(legs, roundCone(x, y, z, [s * 0.095, 0.84, 0], [s * 0.13, 0.13, 0.004], 0.15, 0.205));
    d = smin(d, legs, 0.07);
    // Divided only low down: the legs part below the knee.
    const slit = roundBox(x, y, z, 0, 0.3, 0, 0.012, 0.25, 0.4, 0.01);
    d = smax(d, -slit, 0.03);
    // Pleats: five deep folds in front, two behind, fanning down each leg.
    const s = x >= 0 ? 1 : -1;
    const lx = x - s * this.legX(y);
    const th = Math.atan2(lx, z);
    const depth = 0.012 + (0.98 - y) * 0.01;
    // (The phase turns smoothly from front to back: a jump would tear the cloth.)
    const pleat = Math.pow(0.5 + 0.5 * Math.cos(th * 7 + 1.2 * sstep(-0.06, 0.06, z)), 3);
    d += pleat * depth;
    d += fbm(x * 7, y * 3, z * 7) * 0.004;
    // The back plate (koshi-ita).
    d = smin(d, roundBox(x, y, z, 0, 0.985, 0.137, 0.105, 0.055, 0.012, 0.01), 0.012);
    // Waist (higher behind) and hem.
    const top = 0.965 + (z > 0 ? 0.04 * sstep(0, 0.12, z) : 0);
    d = smax(d, y - top, 0.008);
    d = smax(d, 0.105 + fbm(x * 9, 0, z * 9) * 0.006 - y, 0.006);
    return d;
  },
  mat() {
    return MAT.hakama;
  },
  weights(x, y) {
    // Each side follows its own leg. The cloth between the legs, above the
    // division, stays with the hips like a skirt (so it never folds inside
    // out as the legs part), and the waist rides the hips.
    const L = sstep(0.025, -0.025, x);
    const R = 1 - L;
    const knee = sstep(0.56, 0.38, y);
    const between = sstep(0.11, 0.02, Math.abs(x)) * sstep(0.42, 0.62, y);
    const hips = Math.max(sstep(0.7, 0.9, y), between * 0.85);
    const legW = 1 - hips;
    return [
      [B.hips, hips],
      [B.thighL, L * legW * (1 - knee)],
      [B.kneeL, L * legW * knee],
      [B.thighR, R * legW * (1 - knee)],
      [B.kneeR, R * legW * knee],
    ];
  },
};

function arm(s) {
  const sh = s > 0 ? B.shoulderR : B.shoulderL;
  const el = s > 0 ? B.elbowR : B.elbowL;
  return {
    name: s > 0 ? "armR" : "armL",
    id: PART.arm,
    bounds: [s > 0 ? [0.14, 0.6, -0.22] : [-0.36, 0.6, -0.22], s > 0 ? [0.36, 1.46, 0.22] : [-0.14, 1.46, 0.22]],
    step: 0.0045,
    budget: 4200,
    sdf(x, y, z) {
      // The sleeve: a deep pouch hanging from the arm, open at the cuff.
      let sleeve = this.sleeve(x, y, z);
      // The cuff opens down and forward, where the hand comes out.
      sleeve = smax(sleeve, (y - 0.9) * -0.7 + (z + 0.06) * -0.7 - 0.0, 0.02);
      sleeve += Math.sin((z * 30 + y * 6) + fbm(x * 6, y * 3, z * 6) * 3) * 0.004;
      sleeve += fbm(x * 9, y * 6, z * 9) * 0.0035;
      // Forearm and wrist under the sleeve, then the hand.
      let skin = roundCone(x, y, z, [s * 0.236, 1.06, 0.004], [s * 0.238, 0.81, -0.012], 0.045, 0.032);
      // Palm (facing his thigh) and fingers, relaxed and slightly curled.
      const palm = roundBox(x, y, z, s * 0.24, 0.757, -0.012, 0.015, 0.042, 0.036, 0.012);
      skin = smin(skin, palm, 0.02);
      const fingers = [
        [-0.032, 0.062],
        [-0.012, 0.07],
        [0.008, 0.066],
        [0.026, 0.055],
      ];
      for (const [fz, len] of fingers) {
        const a = [s * 0.238, 0.722, -0.012 + fz];
        const m = [s * 0.236, 0.722 - len * 0.55, -0.012 + fz - 0.006];
        const b = [s * 0.226, 0.722 - len, -0.012 + fz - 0.004];
        skin = smin(skin, capsule(x, y, z, a, m, 0.0085), 0.006);
        skin = smin(skin, capsule(x, y, z, m, b, 0.0078), 0.004);
      }
      skin = smin(skin, capsule(x, y, z, [s * 0.236, 0.772, -0.044], [s * 0.226, 0.73, -0.058], 0.0095), 0.012);
      return Math.min(sleeve, skin);
    },
    sleeve(x, y, z) {
      // A deep, soft pouch: rounded at the bottom, fuller toward the back.
      let d = roundBox(x, y, z, s * 0.246, 1.14, 0.035, 0.04, 0.21, 0.125, 0.06);
      d = smin(d, ellipsoid(x, y, z, s * 0.248, 0.98, 0.06, 0.042, 0.09, 0.1), 0.06);
      d += Math.sin(y * 38 + z * 12) * 0.0025;
      return smin(d, capsule(x, y, z, [s * 0.215, 1.37, 0.01], [s * 0.242, 1.25, 0.01], 0.05), 0.05);
    },
    onSleeve(x, y, z) {
      return this.sleeve(x, y, z) < 0.014 && y > 0.86;
    },
    mat(x, y, z) {
      return this.onSleeve(x, y, z) ? MAT.kimono : y < 0.9 ? MAT.skin : MAT.kimono;
    },
    weights(x, y, z) {
      const t = sstep(1.38, 1.44, y) * 0.5;
      if (this.onSleeve(x, y, z)) {
        // The sleeve hangs from the upper arm (the forearm comes out of its
        // cuff); its weighted bottom swings less than the arm, like cloth.
        const e = sstep(1.1, 0.9, y) * 0.2;
        const hang = sstep(1.2, 0.95, y) * 0.35;
        const arm = 1 - t - hang;
        return [[sh, arm * (1 - e)], [el, arm * e], [B.torso, t + hang]];
      }
      const e = sstep(1.1, 1.0, y);
      return [[sh, (1 - e) * (1 - t)], [el, e * (1 - t)], [B.torso, t]];
    },
  };
}

function foot(s) {
  const kn = s > 0 ? B.kneeR : B.kneeL;
  const ft = s > 0 ? B.footR : B.footL;
  const fx = s * 0.105;
  return {
    name: s > 0 ? "footR" : "footL",
    id: PART.foot,
    bounds: [[fx - 0.08, -0.01, -0.22], [fx + 0.08, 0.17, 0.11]],
    step: 0.003,
    budget: 1400,
    error: 0.01,
    sdf(x, y, z) {
      // Tabi: the foot and ankle in a split-toed sock.
      let d = roundCone(x, y, z, [fx, 0.048, 0.045], [fx + s * 0.006, 0.033, -0.13], 0.036, 0.028);
      d = smin(d, capsule(x, y, z, [fx, 0.05, 0.03], [fx, 0.16, 0.022], 0.033), 0.03);
      d = smax(d, -capsule(x, y, z, [fx + s * 0.012, 0.06, -0.175], [fx + s * 0.012, 0.06, -0.135], 0.004), 0.006);
      // Waraji: the straw sole and its cords.
      const sole = roundBox(x, y, z, fx + s * 0.003, 0.008, -0.045, 0.046, 0.008, 0.125, 0.006);
      d = Math.min(d, sole + fbm(x * 60, y * 60, z * 60) * 0.0015);
      for (const zc of [-0.1, -0.02]) {
        d = Math.min(d, capsule(x, y, z, [fx - 0.042, 0.018, zc], [fx + 0.042, 0.018, zc], 0.006) + Math.max(0, 0.03 - this.over(x, y, z)) * 0);
      }
      d = Math.min(d, capsule(x, y, z, [fx - 0.04, 0.02, 0.03], [fx, 0.085, 0.02], 0.005));
      d = Math.min(d, capsule(x, y, z, [fx + 0.04, 0.02, 0.03], [fx, 0.085, 0.02], 0.005));
      return d;
    },
    over() {
      return 1;
    },
    mat(x, y) {
      return y < 0.018 ? MAT.straw : MAT.tabi;
    },
    weights(x, y) {
      // The foot below the ankle turns with it; the ankle blends into the shin.
      const f = sstep(0.13, 0.07, y);
      return [[ft, f], [kn, 1 - f]];
    },
  };
}

const PARTS = [head, kimono, hakama, arm(1), arm(-1), foot(1), foot(-1)];

/* ----------------------------------------------------------- meshing */

/**
 * Naive surface nets: one vertex per grid cell the surface crosses (at the
 * average of its edge crossings, then pulled onto the surface), one quad
 * per crossed grid edge. Smooth, well shaped, and indexed.
 */
function surfaceNets(part) {
  const [lo, hi] = part.bounds;
  const h = part.step;
  const nx = Math.ceil((hi[0] - lo[0]) / h) + 1;
  const ny = Math.ceil((hi[1] - lo[1]) / h) + 1;
  const nz = Math.ceil((hi[2] - lo[2]) / h) + 1;
  const field = new Float32Array(nx * ny * nz);
  const idx = (i, j, k) => i + nx * (j + ny * k);
  for (let k = 0; k < nz; k++) {
    const z = lo[2] + k * h;
    for (let j = 0; j < ny; j++) {
      const y = lo[1] + j * h;
      for (let i = 0; i < nx; i++) field[idx(i, j, k)] = part.sdf(lo[0] + i * h, y, z);
    }
  }
  const cellVert = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const cidx = (i, j, k) => i + (nx - 1) * (j + (ny - 1) * k);
  const pos = [];
  const corners = [
    [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1],
  ];
  const edges = [
    [0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  const v = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          const [a, b, e] = corners[c];
          v[c] = field[idx(i + a, j + b, k + e)];
          if (v[c] < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;
        let sx = 0;
        let sy = 0;
        let sz = 0;
        let n = 0;
        for (const [c0, c1] of edges) {
          if (v[c0] < 0 === v[c1] < 0) continue;
          const t = v[c0] / (v[c0] - v[c1]);
          const p0 = corners[c0];
          const p1 = corners[c1];
          sx += p0[0] + (p1[0] - p0[0]) * t;
          sy += p0[1] + (p1[1] - p0[1]) * t;
          sz += p0[2] + (p1[2] - p0[2]) * t;
          n++;
        }
        cellVert[cidx(i, j, k)] = pos.length / 3;
        pos.push(lo[0] + (i + sx / n) * h, lo[1] + (j + sy / n) * h, lo[2] + (k + sz / n) * h);
      }
    }
  }
  // Quads across every crossed grid edge.
  const tris = [];
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) tris.push(a, c, b, a, d, c);
    else tris.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++) {
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const inside = field[idx(i, j, k)] < 0;
        if (i < nx - 1 && inside !== field[idx(i + 1, j, k)] < 0) {
          quad(cellVert[cidx(i, j - 1, k - 1)], cellVert[cidx(i, j, k - 1)], cellVert[cidx(i, j, k)], cellVert[cidx(i, j - 1, k)], !inside);
        }
        if (j < ny - 1 && inside !== field[idx(i, j + 1, k)] < 0) {
          quad(cellVert[cidx(i - 1, j, k - 1)], cellVert[cidx(i - 1, j, k)], cellVert[cidx(i, j, k)], cellVert[cidx(i, j, k - 1)], !inside);
        }
        if (k < nz - 1 && inside !== field[idx(i, j, k + 1)] < 0) {
          quad(cellVert[cidx(i - 1, j - 1, k)], cellVert[cidx(i, j - 1, k)], cellVert[cidx(i, j, k)], cellVert[cidx(i - 1, j, k)], !inside);
        }
      }
    }
  }
  return { positions: new Float32Array(pos), indices: new Uint32Array(tris) };
}

function gradient(part, x, y, z) {
  const e = part.step * 0.5;
  const gx = part.sdf(x + e, y, z) - part.sdf(x - e, y, z);
  const gy = part.sdf(x, y + e, z) - part.sdf(x, y - e, z);
  const gz = part.sdf(x, y, z + e) - part.sdf(x, y, z - e);
  const l = Math.hypot(gx, gy, gz) || 1;
  return [gx / l, gy / l, gz / l];
}

/** Pull vertices onto the surface (two Newton steps along the gradient). */
function project(part, positions) {
  for (let i = 0; i < positions.length; i += 3) {
    let x = positions[i];
    let y = positions[i + 1];
    let z = positions[i + 2];
    for (let it = 0; it < 2; it++) {
      const d = part.sdf(x, y, z);
      const [gx, gy, gz] = gradient(part, x, y, z);
      x -= gx * d;
      y -= gy * d;
      z -= gz * d;
    }
    positions[i] = x;
    positions[i + 1] = y;
    positions[i + 2] = z;
  }
}

/** Triangles face outward: check each against the field's gradient. */
function orient(part, positions, indices) {
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3;
    const b = indices[t + 1] * 3;
    const c = indices[t + 2] * 3;
    const ux = positions[b] - positions[a];
    const uy = positions[b + 1] - positions[a + 1];
    const uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a];
    const vy = positions[c + 1] - positions[a + 1];
    const vz = positions[c + 2] - positions[a + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const cx = (positions[a] + positions[b] + positions[c]) / 3;
    const cy = (positions[a + 1] + positions[b + 1] + positions[c + 1]) / 3;
    const cz = (positions[a + 2] + positions[b + 2] + positions[c + 2]) / 3;
    const [gx, gy, gz] = gradient(part, cx, cy, cz);
    if (nx * gx + ny * gy + nz * gz < 0) {
      const tmp = indices[t + 1];
      indices[t + 1] = indices[t + 2];
      indices[t + 2] = tmp;
    }
  }
}

async function simplify(positions, indices, budget, error = 0.002) {
  await MeshoptSimplifier.ready;
  const target = Math.min(indices.length, budget * 3);
  const [out] = MeshoptSimplifier.simplify(indices, positions, 3, target, error, ["LockBorder"]);
  // Compact: keep only the vertices still used.
  const remap = new Int32Array(positions.length / 3).fill(-1);
  const keep = [];
  const idx = new Uint32Array(out.length);
  for (let i = 0; i < out.length; i++) {
    const o = out[i];
    if (remap[o] < 0) {
      remap[o] = keep.length;
      keep.push(o);
    }
    idx[i] = remap[o];
  }
  const pos = new Float32Array(keep.length * 3);
  keep.forEach((o, i) => pos.set(positions.subarray(o * 3, o * 3 + 3), i * 3));
  return { positions: pos, indices: idx };
}

/* ----------------------------------------------------------- build */

const all = { pos: [], nor: [], joints: [], weights: [], mat: [], idx: [] };
let base = 0;
for (const part of PARTS) {
  const t0 = Date.now();
  const raw = surfaceNets(part);
  project(part, raw.positions);
  orient(part, raw.positions, raw.indices);
  const mesh = await simplify(raw.positions, raw.indices, part.budget, part.error ?? 0.002);
  const count = mesh.positions.length / 3;
  for (let i = 0; i < count; i++) {
    const x = mesh.positions[i * 3];
    const y = mesh.positions[i * 3 + 1];
    const z = mesh.positions[i * 3 + 2];
    all.pos.push(x, y, z);
    all.nor.push(...gradient(part, x, y, z));
    all.mat.push(part.id);
    // Up to four bones, normalised.
    const w = part
      .weights(x, y, z)
      .filter(([, wt]) => wt > 0.001)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);
    const sum = w.reduce((a, [, wt]) => a + wt, 0) || 1;
    for (let k = 0; k < 4; k++) {
      all.joints.push(w[k] ? w[k][0] : 0);
      all.weights.push(w[k] ? w[k][1] / sum : 0);
    }
  }
  for (const i of mesh.indices) all.idx.push(i + base);
  base += count;
  console.log(
    `${part.name.padEnd(7)} raw ${String(raw.indices.length / 3).padStart(7)} tris → ${String(mesh.indices.length / 3).padStart(5)} tris, ${count} verts (${Date.now() - t0} ms)`,
  );
}

/* ----------------------------------------------------------- write */

const vertexCount = all.pos.length / 3;
const indexCount = all.idx.length;
const position = new Float32Array(all.pos);
const normal = new Int8Array(vertexCount * 4);
all.nor.forEach((n, i) => {
  normal[Math.floor(i / 3) * 4 + (i % 3)] = Math.round(clamp(n, -1, 1) * 127);
});
const skinIndex = new Uint8Array(all.joints);
const skinWeight = new Uint8Array(vertexCount * 4);
for (let i = 0; i < vertexCount; i++) {
  // Quantise so each vertex's weights still sum to exactly 255.
  let sum = 0;
  let maxK = 0;
  for (let k = 0; k < 4; k++) {
    const q = Math.round(all.weights[i * 4 + k] * 255);
    skinWeight[i * 4 + k] = q;
    sum += q;
    if (all.weights[i * 4 + k] > all.weights[i * 4 + maxK]) maxK = k;
  }
  skinWeight[i * 4 + maxK] += 255 - sum;
}
const material = new Uint8Array(all.mat);
const index = vertexCount < 65536 ? new Uint16Array(all.idx) : new Uint32Array(all.idx);

const chunks = [
  ["position", position],
  ["normal", normal],
  ["skinIndex", skinIndex],
  ["skinWeight", skinWeight],
  ["material", material],
  ["index", index],
];
const layout = {};
let offset = 0;
for (const [name, arr] of chunks) {
  offset = Math.ceil(offset / 4) * 4;
  layout[name] = { offset, length: arr.length, type: arr.constructor.name };
  offset += arr.byteLength;
}
const header = JSON.stringify({ version: 2, vertexCount, indexCount, bones: BONES, materials: MAT, parts: PART, layout });
const headerBytes = Buffer.from(header, "utf8");
const headerLen = Math.ceil((headerBytes.length + 8) / 4) * 4;
const out = Buffer.alloc(headerLen + offset);
out.write("ZRON", 0, "ascii");
out.writeUInt32LE(headerLen, 4);
headerBytes.copy(out, 8);
for (const [name, arr] of chunks) {
  Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength).copy(out, headerLen + layout[name].offset);
}
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, out);
console.log(`wrote ${OUT}: ${vertexCount} verts, ${indexCount / 3} tris, ${(out.length / 1024).toFixed(0)} KB`);
