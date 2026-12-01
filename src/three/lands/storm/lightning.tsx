"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  ShaderMaterial,
  Vector3,
  type Mesh,
} from "three";
import { emitThunder, landAction, onLandAction } from "@/lib/experience-store";
import { createRng } from "../../lib/random";
import { groundHeight } from "../../journey/path";
import { journey } from "../../journey/state";
import { shared } from "../../world";

/**
 * Lightning over the storm: a procedural branching bolt, a soft sky flash
 * and the cue for thunder. Strikes come from a click in the storm, the
 * chapter's button, or now and then on their own.
 *
 * Photosensitivity (WCAG 2.3.1): at most one strike every 2 seconds, each a
 * single flash with one fainter flicker, and a limited brightness swing.
 */

const COOLDOWN = 2;
const MAX_SEGMENTS = 520;

type Strike = { start: number; peak: number };

// Bolt construction scratch.
const pts: Vector3[] = [];

function displace(a: Vector3, b: Vector3, depth: number, spread: number, rng: () => number, out: Vector3[]) {
  if (depth === 0) {
    out.push(b.clone());
    return;
  }
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const len = a.distanceTo(b);
  mid.x += (rng() - 0.5) * len * spread;
  mid.z += (rng() - 0.5) * len * spread;
  mid.y += (rng() - 0.5) * len * spread * 0.25;
  displace(a, mid, depth - 1, spread, rng, out);
  displace(mid, b, depth - 1, spread, rng, out);
}

export function Lightning({ capture }: { capture: boolean }) {
  const camera = useThree((s) => s.camera);
  const mesh = useRef<Mesh>(null);
  const strikeRef = useRef<Strike>({ start: -100, peak: 0 });
  const next = useRef({ ambient: 0, last: -100, rng: createRng(4242) });

  const geometry = useMemo(() => {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(MAX_SEGMENTS * 4 * 3), 3));
    g.setAttribute("aDir", new BufferAttribute(new Float32Array(MAX_SEGMENTS * 4 * 3), 3));
    g.setAttribute("aSide", new BufferAttribute(new Float32Array(MAX_SEGMENTS * 4 * 2), 2));
    const index = new Uint16Array(MAX_SEGMENTS * 6);
    for (let i = 0; i < MAX_SEGMENTS; i++) {
      index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    }
    g.setIndex(new BufferAttribute(index, 1));
    g.setDrawRange(0, 0);
    return g;
  }, []);

  const material = useMemo(
    () =>
      new ShaderMaterial({
        name: "ZenLightning",
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        blending: AdditiveBlending,
        uniforms: { uBolt: { value: 0 } },
        vertexShader: /* glsl */ `
          attribute vec3 aDir;
          attribute vec2 aSide;
          varying float vAcross;
          void main() {
            vec3 toCam = normalize(cameraPosition - position);
            vec3 side = normalize(cross(normalize(aDir), toCam));
            vAcross = aSide.x;
            vec3 wp = position + side * aSide.x * aSide.y;
            gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uBolt;
          varying float vAcross;
          void main() {
            float core = 1.0 - smoothstep(0.0, 1.0, abs(vAcross));
            gl_FragColor = vec4(vec3(1.5, 1.55, 2.0) * core * uBolt, core * uBolt);
          }
        `,
      }),
    [],
  );

  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);

  useEffect(() => {
    const build = (distance: number) => {
      const g = mesh.current?.geometry;
      if (!g) return;
      const rng = next.current.rng;
      // Somewhere ahead of the camera, off to one side.
      const forward = new Vector3();
      camera.getWorldDirection(forward);
      forward.y = 0;
      forward.normalize();
      const yaw = (rng.next() - 0.5) * 1.3;
      const dir = forward.applyAxisAngle(new Vector3(0, 1, 0), yaw);
      const ground = camera.position.clone().addScaledVector(dir, distance);
      ground.y = groundHeight(ground.x, ground.z);
      const top = ground.clone().add(new Vector3((rng.next() - 0.5) * 20, 70 + rng.next() * 25, (rng.next() - 0.5) * 20));

      const segments: [Vector3, Vector3, number][] = [];
      pts.length = 0;
      pts.push(top.clone());
      displace(top, ground, 7, 0.55, rng.next, pts);
      const trunkWidth = 0.35 + distance * 0.006;
      for (let i = 0; i < pts.length - 1; i++) segments.push([pts[i], pts[i + 1], trunkWidth]);
      // A few forks that die out in the air.
      const forks = 2 + Math.floor(rng.next() * 3);
      for (let f = 0; f < forks; f++) {
        const from = pts[Math.floor(pts.length * (0.15 + rng.next() * 0.5))];
        const end = from
          .clone()
          .add(new Vector3((rng.next() - 0.5) * 30, -(10 + rng.next() * 22), (rng.next() - 0.5) * 30));
        const branch: Vector3[] = [from.clone()];
        displace(from, end, 5, 0.6, rng.next, branch);
        for (let i = 0; i < branch.length - 1; i++) segments.push([branch[i], branch[i + 1], trunkWidth * 0.45]);
      }

      const position = g.attributes.position as BufferAttribute;
      const aDir = g.attributes.aDir as BufferAttribute;
      const aSide = g.attributes.aSide as BufferAttribute;
      const n = Math.min(segments.length, MAX_SEGMENTS);
      for (let i = 0; i < n; i++) {
        const [a, b, w] = segments[i];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        const v = i * 4;
        position.setXYZ(v, a.x, a.y, a.z);
        position.setXYZ(v + 1, a.x, a.y, a.z);
        position.setXYZ(v + 2, b.x, b.y, b.z);
        position.setXYZ(v + 3, b.x, b.y, b.z);
        for (let k = 0; k < 4; k++) aDir.setXYZ(v + k, dx, dy, dz);
        aSide.setXY(v, -1, w);
        aSide.setXY(v + 1, 1, w);
        aSide.setXY(v + 2, 1, w);
        aSide.setXY(v + 3, -1, w);
      }
      position.needsUpdate = true;
      aDir.needsUpdate = true;
      aSide.needsUpdate = true;
      g.setDrawRange(0, n * 6);
      g.computeBoundingSphere();
      shared.uFlashDir.value.copy(top).sub(camera.position).normalize();
    };

    return onLandAction((land, origin) => {
      if (land !== "rain") return;
      const now = shared.uTime.value;
      const n = next.current;
      if (now - n.last < COOLDOWN) return;
      // Only over the storm.
      if (journey.j < 1.6 || journey.j > 3.05) return;
      n.last = now;
      n.ambient = now + 9 + n.rng.next() * 9;
      const near = origin !== "ambient";
      const distance = near ? 45 + n.rng.next() * 40 : 80 + n.rng.next() * 70;
      build(distance);
      const peak = near ? 0.8 : 0.5;
      strikeRef.current = { start: now, peak };
      emitThunder(distance, peak);
    });
  }, [camera]);

  useFrame(() => {
    const now = shared.uTime.value;
    const n = next.current;
    // Ambient strikes while the storm is all around.
    if (!capture && journey.j > 1.7 && journey.j < 2.9) {
      if (n.ambient === 0) n.ambient = now + 5 + n.rng.next() * 5;
      if (now > n.ambient) {
        n.ambient = now + 9 + n.rng.next() * 9;
        // Goes through the same path (cooldown, thunder) as a click.
        landAction("rain", "ambient");
      }
    }
    const s = strikeRef.current;
    const age = now - s.start;
    let flash = 0;
    if (age >= 0 && age < 1.4) {
      flash = Math.exp(-age * 7) + (age > 0.13 ? 0.55 * Math.exp(-(age - 0.13) * 9) : 0);
      flash = Math.min(1, flash) * s.peak;
    }
    shared.uFlash.value = flash;
    const m = mesh.current;
    if (m) {
      (m.material as ShaderMaterial).uniforms.uBolt.value = age < 0.5 ? Math.min(1, flash * 1.3) : 0;
      m.visible = age < 0.5;
    }
  });

  useEffect(
    () => () => {
      shared.uFlash.value = 0;
    },
    [],
  );

  return <mesh ref={mesh} geometry={geometry} material={material} frustumCulled={false} renderOrder={3} />;
}
