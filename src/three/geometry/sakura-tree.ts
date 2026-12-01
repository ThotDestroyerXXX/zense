import {
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Sphere,
  Vector3,
} from "three";
import { createRng, type Rng } from "../lib/random";

/**
 * Procedural sakura: a seeded recursive branch generator produces gnarled,
 * tapered limbs that spread wide like an old cherry tree, and returns the
 * blossom cluster points the canopy and falling petals grow from.
 */

export type Cluster = { center: Vector3; radius: number; sway: number };

export type TreeData = {
  branches: BufferGeometry;
  clusters: Cluster[];
  canopyCenter: Vector3;
  canopyExtent: Vector3;
};

const MAX_DEPTH = 4;
const SWAY_BY_DEPTH = [0, 0.12, 0.38, 0.68, 1, 1.25];

function perpendicular(dir: Vector3, rng: Rng) {
  const helper = Math.abs(dir.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
  const a = new Vector3().crossVectors(dir, helper).normalize();
  const b = new Vector3().crossVectors(dir, a).normalize();
  const t = rng.range(0, Math.PI * 2);
  return a.multiplyScalar(Math.cos(t)).add(b.multiplyScalar(Math.sin(t))).normalize();
}

export function buildSakuraTree(seed = 11): TreeData {
  const rng = createRng(seed);
  const positions: number[] = [];
  const normals: number[] = [];
  const swayW: number[] = [];
  const bark: number[] = [];
  const indices: number[] = [];
  const clusters: Cluster[] = [];

  const tube = (
    curve: CatmullRomCurve3,
    r0: number,
    r1: number,
    tubular: number,
    radial: number,
    flare: boolean,
    sway0: number,
    sway1: number,
    length: number,
  ) => {
    const frames = curve.computeFrenetFrames(tubular, false);
    const base = positions.length / 3;
    const phase = rng.range(0, 10);
    const p = new Vector3();
    for (let i = 0; i <= tubular; i++) {
      const t = i / tubular;
      curve.getPointAt(t, p);
      const N = frames.normals[i];
      const B = frames.binormals[i];
      let r = r0 + (r1 - r0) * t;
      if (flare) r *= 1 + 0.85 * Math.pow(1 - t, 6);
      const sw = sway0 + (sway1 - sway0) * t;
      for (let j = 0; j <= radial; j++) {
        const a = (j / radial) * Math.PI * 2;
        const cx = Math.cos(a);
        const cy = Math.sin(a);
        const nx = cx * N.x + cy * B.x;
        const ny = cx * N.y + cy * B.y;
        const nz = cx * N.z + cy * B.z;
        // Bark ridges and burls.
        const rr = r * (1 + 0.07 * Math.sin(a * 3 + t * 7 + phase) + 0.04 * Math.sin(a * 7 - t * 13));
        positions.push(p.x + nx * rr, p.y + ny * rr, p.z + nz * rr);
        normals.push(nx, ny, nz);
        swayW.push(sw);
        bark.push(t * length, j / radial);
      }
    }
    const stride = radial + 1;
    for (let i = 0; i < tubular; i++) {
      for (let j = 0; j < radial; j++) {
        const a = base + i * stride + j;
        const b = base + (i + 1) * stride + j;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  };

  const grow = (start: Vector3, dir: Vector3, length: number, radius: number, depth: number) => {
    const pts = [start.clone()];
    const d = dir.clone().normalize();
    const segLen = length / 3;
    const p = start.clone();
    for (let i = 1; i <= 3; i++) {
      const gnarl = 0.16 + depth * 0.05;
      d.add(new Vector3(rng.gauss() * gnarl, rng.gauss() * gnarl * 0.45, rng.gauss() * gnarl)).normalize();
      if (depth >= 1) {
        // Cherry limbs flatten out as they reach, the finest twigs droop.
        d.y = d.y * 0.84 - 0.025 * depth;
        d.normalize();
      }
      p.addScaledVector(d, segLen);
      pts.push(p.clone());
    }
    const curve = new CatmullRomCurve3(pts, false, "catmullrom", 0.5);
    const r1 = radius * (depth === 0 ? 0.62 : 0.56);
    const sway0 = SWAY_BY_DEPTH[depth];
    const sway1 = SWAY_BY_DEPTH[depth + 1];
    const tubular = depth === 0 ? 14 : Math.max(5, 9 - depth);
    const radial = depth === 0 ? 10 : depth === 1 ? 8 : depth === 2 ? 6 : 5;
    tube(curve, radius, r1, tubular, radial, depth === 0, sway0, sway1, length);

    const end = pts[pts.length - 1];
    const endDir = curve.getTangentAt(1).normalize();

    if (depth >= MAX_DEPTH) {
      clusters.push({ center: end.clone(), radius: rng.range(0.4, 0.64), sway: sway1 });
      return;
    }

    if (depth >= 3 || (depth === 2 && rng.next() < 0.5)) {
      const mid = curve.getPointAt(rng.range(0.45, 0.75));
      clusters.push({ center: mid, radius: rng.range(0.28, 0.44), sway: (sway0 + sway1) * 0.5 });
    }

    const children = depth === 0 ? 3 : rng.next() < 0.55 ? 2 : 3;
    const baseAz = rng.range(0, Math.PI * 2);
    for (let i = 0; i < children; i++) {
      let childDir: Vector3;
      if (depth === 0) {
        const az = baseAz + i * ((Math.PI * 2) / children) + rng.range(-0.4, 0.4);
        const elev = rng.range(0.4, 0.72);
        childDir = new Vector3(Math.cos(az) * Math.cos(elev), Math.sin(elev), Math.sin(az) * Math.cos(elev));
      } else {
        childDir = endDir.clone().applyAxisAngle(perpendicular(endDir, rng), rng.range(0.32, 0.72));
        const outward = new Vector3(end.x, 0, end.z);
        if (outward.lengthSq() > 1e-4) childDir.lerp(outward.normalize(), 0.22).normalize();
      }
      const lengthScale = depth === 0 ? rng.range(0.86, 1.02) : rng.range(0.66, 0.8);
      grow(end.clone(), childDir, length * lengthScale, r1 * rng.range(0.78, 0.9), depth + 1);
    }
  };

  grow(new Vector3(0, -0.08, 0), new Vector3(0.14, 1, -0.05), 1.8, 0.25, 0);

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute("normal", new BufferAttribute(new Float32Array(normals), 3));
  geometry.setAttribute("aSway", new BufferAttribute(new Float32Array(swayW), 1));
  geometry.setAttribute("aBark", new BufferAttribute(new Float32Array(bark), 2));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();

  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = new Vector3(-Infinity, -Infinity, -Infinity);
  for (const c of clusters) {
    min.min(c.center);
    max.max(c.center);
  }
  const canopyCenter = min.clone().add(max).multiplyScalar(0.5);
  const canopyExtent = max.clone().sub(min).multiplyScalar(0.5).addScalar(0.7);

  return { branches: geometry, clusters, canopyCenter, canopyExtent };
}

/**
 * Blossom cards: camera-facing quads scattered through each cluster. The
 * fragment shader draws up to three five-petal flowers per card.
 */
export function buildCanopy(tree: TreeData, count: number, seed = 23) {
  const rng = createRng(seed);
  const geometry = new InstancedBufferGeometry();
  const quad = new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]);
  geometry.setAttribute("position", new BufferAttribute(quad, 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);

  const centers = new Float32Array(count * 3);
  const normalsArr = new Float32Array(count * 3);
  const params = new Float32Array(count * 4);

  // Weight clusters by size so big terminal clusters get more blossoms.
  const weights = tree.clusters.map((c) => c.radius * c.radius);
  const total = weights.reduce((a, b) => a + b, 0);
  const cumulative: number[] = [];
  let acc = 0;
  for (const w of weights) {
    acc += w / total;
    cumulative.push(acc);
  }

  const v = new Vector3();
  const n = new Vector3();
  const fromCanopy = new Vector3();
  for (let i = 0; i < count; i++) {
    const r = rng.next();
    let ci = cumulative.findIndex((c) => r <= c);
    if (ci < 0) ci = tree.clusters.length - 1;
    const cluster = tree.clusters[ci];
    // Point in a squashed sphere, biased to the outer shell for a fluffy silhouette.
    v.set(rng.gauss(), rng.gauss() * 0.75 + 0.25, rng.gauss()).normalize();
    const shell = Math.pow(rng.next(), 0.45);
    v.multiplyScalar(cluster.radius * shell);
    const px = cluster.center.x + v.x;
    const py = cluster.center.y + v.y;
    const pz = cluster.center.z + v.z;
    centers.set([px, py, pz], i * 3);

    fromCanopy.set(px, py, pz).sub(tree.canopyCenter).normalize();
    n.copy(v).normalize().multiplyScalar(0.6).addScaledVector(fromCanopy, 0.4).normalize();
    normalsArr.set([n.x, n.y, n.z], i * 3);

    params.set(
      [rng.range(0.2, 0.34), rng.range(0, Math.PI * 2), rng.next(), cluster.sway * (0.85 + shell * 0.3)],
      i * 4,
    );
  }

  geometry.setAttribute("iCenter", new InstancedBufferAttribute(centers, 3));
  geometry.setAttribute("iNormal", new InstancedBufferAttribute(normalsArr, 3));
  geometry.setAttribute("iParams", new InstancedBufferAttribute(params, 4));
  geometry.instanceCount = count;
  geometry.boundingSphere = new Sphere(tree.canopyCenter.clone(), tree.canopyExtent.length() + 1);

  return { geometry, centers };
}
