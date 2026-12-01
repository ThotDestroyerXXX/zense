"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Plane,
  Raycaster,
  Sphere,
  Vector2,
  Vector3,
} from "three";
import { live, onBurst } from "@/lib/experience-store";
import type { TreeData } from "./geometry/sakura-tree";
import { createRng, type Rng } from "./lib/random";
import {
  BURST_STAGGER,
  WATER_FLOOR,
  ambientTiming,
  burstLife,
  burstPosition,
} from "./lib/petal-motion";
import { createPetalMaterial } from "./materials";
import { ripples } from "./ripples";
import { TREE_BASE, shared } from "./world";

type Props = { tree: TreeData; ambient: number; burstCount: number; capture: boolean };

// Pointer picking scratch objects (one petal system per scene).
const raycaster = new Raycaster();
const pointerPlane = new Plane(new Vector3(0, 0, 1), -TREE_BASE.z);
const ndc = new Vector2();
const hit = new Vector3();

function quadGeometry(count: number) {
  const g = new InstancedBufferGeometry();
  g.setAttribute(
    "position",
    new BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3),
  );
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.instanceCount = count;
  g.boundingSphere = new Sphere(new Vector3(0, 3, 0), 40);
  return g;
}

/** A spawn point inside the canopy, in world space. */
function canopyPoint(tree: TreeData, rng: Rng, out: Vector3) {
  const c = tree.clusters[Math.floor(rng.next() * tree.clusters.length)];
  out.set(rng.gauss(), rng.gauss() * 0.6, rng.gauss()).normalize().multiplyScalar(c.radius * rng.next());
  return out.add(c.center).add(TREE_BASE);
}

function fillPetal(
  i: number,
  rng: Rng,
  tree: TreeData,
  spawn: Float32Array,
  params: Float32Array,
  axis: Float32Array,
  slot: number,
) {
  const v = canopyPoint(tree, rng, new Vector3());
  spawn.set([v.x, v.y, v.z], i * 3);
  params.set([rng.next(), rng.range(0.32, 0.55), rng.next(), rng.range(0.085, 0.13)], i * 4);
  const a = new Vector3(rng.gauss(), rng.gauss(), rng.gauss()).normalize();
  axis.set([a.x, a.y, a.z, slot], i * 4);
}

/**
 * Falling petals, animated analytically on the GPU. Ambient petals loop
 * forever; burst petals are a separate pool with two alternating slots so a
 * new burst never cuts off the previous one mid-air. The CPU mirrors the
 * motion to place water ripples where petals land.
 */
export function Petals({ tree, ambient, burstCount, capture }: Props) {
  const ambientData = useMemo(() => {
    const rng = createRng(101);
    const geometry = quadGeometry(ambient);
    const spawn = new Float32Array(ambient * 3);
    const params = new Float32Array(ambient * 4);
    const axis = new Float32Array(ambient * 4);
    for (let i = 0; i < ambient; i++) fillPetal(i, rng, tree, spawn, params, axis, -1);
    geometry.setAttribute("iSpawn", new InstancedBufferAttribute(spawn, 3));
    geometry.setAttribute("iParams", new InstancedBufferAttribute(params, 4));
    geometry.setAttribute("iAxis", new InstancedBufferAttribute(axis, 4));
    const timing = Array.from({ length: ambient }, (_, i) =>
      ambientTiming([spawn[i * 3], spawn[i * 3 + 1], spawn[i * 3 + 2]], params[i * 4 + 1], params[i * 4]),
    );
    return { geometry, params, timing, material: createPetalMaterial("ambient") };
  }, [tree, ambient]);

  const burstData = useMemo(() => {
    const rng = createRng(202);
    const geometry = quadGeometry(burstCount);
    const spawn = new Float32Array(burstCount * 3);
    const params = new Float32Array(burstCount * 4);
    const axis = new Float32Array(burstCount * 4);
    for (let i = 0; i < burstCount; i++) fillPetal(i, rng, tree, spawn, params, axis, i % 2);
    const spawnAttr = new InstancedBufferAttribute(spawn, 3);
    const paramsAttr = new InstancedBufferAttribute(params, 4);
    geometry.setAttribute("iSpawn", spawnAttr);
    geometry.setAttribute("iParams", paramsAttr);
    geometry.setAttribute("iAxis", new InstancedBufferAttribute(axis, 4));
    const material = createPetalMaterial("burst");
    material.uniforms.uAlpha.value = 1;
    return { geometry, spawn, params, axis, spawnAttr, paramsAttr, rng, material };
  }, [tree, burstCount]);

  useEffect(
    () => () => {
      ambientData.geometry.dispose();
      ambientData.material.dispose();
    },
    [ambientData],
  );
  useEffect(
    () => () => {
      burstData.geometry.dispose();
      burstData.material.dispose();
    },
    [burstData],
  );

  // Bursts: alternate slots, re-seed that slot's petals, pre-compute landings.
  const nextSlot = useRef(0);
  const shake = useRef({ start: -1000 });
  useEffect(() => {
    return onBurst(() => {
      const now = shared.uTime.value;
      const slot = nextSlot.current;
      nextSlot.current = 1 - slot;
      const { spawn, params, axis, rng, spawnAttr, paramsAttr, material } = burstData;
      let scheduled = 0;
      for (let i = 0; i < burstCount; i++) {
        if (axis[i * 4 + 3] !== slot) continue;
        fillPetal(i, rng, tree, spawn, params, axis, slot);
        if (scheduled >= 9 || rng.next() > 0.18) continue;
        // Find the landing moment by stepping the mirrored motion.
        const s: [number, number, number] = [spawn[i * 3], spawn[i * 3 + 1], spawn[i * 3 + 2]];
        const seed = params[i * 4];
        const speed = params[i * 4 + 1];
        const life = burstLife(seed);
        for (let t = 0.3; t < life; t += 0.05) {
          const p = burstPosition(s, seed, speed, t);
          if (p[1] <= WATER_FLOOR + 1e-3) {
            ripples.schedule(now + t + seed * BURST_STAGGER, p[0], p[2], 0.75);
            scheduled++;
            break;
          }
          if (p[1] <= 1.2 && Math.hypot(p[0], p[2]) < 2.6) break; // settled on the sand
        }
      }
      spawnAttr.needsUpdate = true;
      paramsAttr.needsUpdate = true;
      const times = material.uniforms.uBurstTimes.value as Vector2;
      if (slot === 0) times.x = now;
      else times.y = now;
      shake.current.start = now;
      const a = rng.range(0, Math.PI * 2);
      shared.uShakeDir.value.set(Math.cos(a), 0.15, Math.sin(a)).normalize();
    });
  }, [burstData, burstCount, tree]);

  // Per-frame state lives in a ref: three.js materials are mutated every frame
  // by design, and the ref is the sanctioned escape hatch for that.
  const sim = useRef<{
    ambient: typeof ambientData;
    burst: typeof burstData;
    prevTime: number;
    force: number;
  } | null>(null);
  useEffect(() => {
    sim.current = { ambient: ambientData, burst: burstData, prevTime: -1, force: 0 };
  }, [ambientData, burstData]);

  useFrame((state, delta) => {
    const s = sim.current;
    if (!s) return;
    const t = shared.uTime.value;
    const dt = Math.min(delta, 0.1);
    const ambientU = s.ambient.material.uniforms;
    const burstU = s.burst.material.uniforms;

    // Shake spring, shared by branches and canopy through uShake.
    const since = t - shake.current.start;
    shared.uShake.value = since >= 0 && since < 4 ? Math.exp(-since * 2.2) * Math.min(1, since / 0.06) : 0;

    // Pointer as a world-space obstacle on the tree's plane.
    const pointerOn = live.pointer.active && !live.coarsePointer && !capture;
    s.force += ((pointerOn ? 1 : 0) - s.force) * (1 - Math.exp(-dt * 4));
    if (pointerOn) {
      ndc.set(live.pointer.x, live.pointer.y);
      raycaster.setFromCamera(ndc, state.camera);
      if (raycaster.ray.intersectPlane(pointerPlane, hit)) {
        (ambientU.uPointer.value as Vector3).lerp(hit, 1 - Math.exp(-dt * 10));
        (burstU.uPointer.value as Vector3).copy(ambientU.uPointer.value);
      }
    }
    ambientU.uPointerForce.value = s.force;
    burstU.uPointerForce.value = s.force;
    ambientU.uAlpha.value = live.intro.petals;

    // Ripples where ambient petals touch the water (rate-limited).
    const prev = s.prevTime;
    s.prevTime = t;
    if (prev >= 0 && t > prev && live.intro.petals > 0.5) {
      const { params, timing } = s.ambient;
      for (let i = 0; i < timing.length; i++) {
        const tm = timing[i];
        if (tm.floorY > 0.5) continue;
        const phase = params[i * 4 + 2];
        const a0 = (prev + phase * tm.cycle) % tm.cycle;
        const a1 = (t + phase * tm.cycle) % tm.cycle;
        const crossed = a0 < tm.fallT && a1 >= tm.fallT && a1 > a0;
        if (crossed && ripples.tryAdd(tm.landX, tm.landZ, t, 0.38, 0.45)) break;
      }
    }
    ripples.update(t);
  });

  return (
    <group>
      <mesh geometry={ambientData.geometry} material={ambientData.material} frustumCulled={false} />
      <mesh geometry={burstData.geometry} material={burstData.material} frustumCulled={false} />
    </group>
  );
}
