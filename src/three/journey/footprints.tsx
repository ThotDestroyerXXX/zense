"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AddEquation,
  BufferAttribute,
  CustomBlending,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  ShaderMaterial,
  Sphere,
  SrcColorFactor,
  Vector3,
  ZeroFactor,
  type Mesh,
} from "three";
import { makeUniforms } from "../world";
import { groundHeight, pathFrame } from "./path";
import { journey } from "./state";

const pos = new Vector3();
const dir = new Vector3();

/**
 * Footprints along the ronin's path, one per step, left and right. They are
 * laid down exactly where his feet fall (the same distance-driven gait), so
 * scrolling back lifts them again; older prints fill in with snow or ash.
 *
 * A print multiplies the ground it is pressed into (darker in the hollow, a
 * little lighter on the pushed-up rim), so it sits right under any light:
 * the lands' real light or the island's.
 */
export function Footprints({
  from,
  to,
  step,
  hollow,
  rim,
}: {
  /** Path distance range covered. */
  from: number;
  to: number;
  /** Distance between prints (half a stride cycle). */
  step: number;
  /** Multiplier in the hollow (below 1 darkens). */
  hollow: number;
  /** Multiplier on the rim of pushed-up snow, ash or sand (above 1 lifts). */
  rim: number;
}) {
  const mesh = useRef<Mesh>(null);

  const geometry = useMemo(() => {
    const count = Math.max(1, Math.floor((to - from) / step));
    const g = new InstancedBufferGeometry();
    g.setAttribute(
      "position",
      new BufferAttribute(new Float32Array([-0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5]), 3),
    );
    g.setIndex([0, 2, 1, 0, 3, 2]);
    const centers = new Float32Array(count * 4);
    const dirs = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      const d = from + (i + 0.5) * step;
      pathFrame(d, pos, dir);
      const side = i % 2 === 0 ? 1 : -1;
      // Right of the path is (−dir.z, dir.x).
      const x = pos.x - dir.z * side * 0.13;
      const z = pos.z + dir.x * side * 0.13;
      centers.set([x, groundHeight(x, z) + 0.035, z, d], i * 4);
      dirs.set([dir.x, dir.z], i * 2);
    }
    g.setAttribute("iCenter", new InstancedBufferAttribute(centers, 4));
    g.setAttribute("iDir", new InstancedBufferAttribute(dirs, 2));
    g.instanceCount = count;
    g.boundingSphere = new Sphere(new Vector3(), 1e5);
    return g;
  }, [from, to, step]);

  const material = useMemo(
    () =>
      new ShaderMaterial({
        name: "ZenFootprints",
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        fog: true,
        // result = ground × print: the print only shades what is there.
        blending: CustomBlending,
        blendEquation: AddEquation,
        blendSrc: ZeroFactor,
        blendDst: SrcColorFactor,
        uniforms: makeUniforms({
          uD: { value: 0 },
          uHollow: { value: hollow },
          uRim: { value: rim },
        }),
        vertexShader: /* glsl */ `
          attribute vec4 iCenter;
          attribute vec2 iDir;
          uniform float uD;
          varying vec2 vLocal;
          varying float vAge;
          #include <fog_pars_vertex>
          void main() {
            vLocal = position.xz;
            // Laid behind him only; older prints sit further back.
            vAge = uD - iCenter.w;
            if (vAge < 0.25) {
              gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
              return;
            }
            vec2 f = normalize(iDir);
            vec2 r = vec2(-f.y, f.x);
            vec2 xz = iCenter.xz + r * position.x * 0.13 + f * position.z * 0.3;
            vec4 mvPosition = viewMatrix * vec4(xz.x, iCenter.y, xz.y, 1.0);
            gl_Position = projectionMatrix * mvPosition;
            #include <fog_vertex>
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uHollow;
          uniform float uRim;
          varying vec2 vLocal;
          varying float vAge;
          #include <fog_pars_fragment>
          void main() {
            // A sandal print: an oval, slightly narrower at the heel.
            vec2 q = vLocal * 2.0;
            q.x *= 1.0 + q.y * 0.15;
            float d = length(q);
            if (d > 1.0) discard;
            float hollow = 1.0 - smoothstep(0.55, 0.85, d);
            float rimBand = smoothstep(0.7, 0.86, d) * (1.0 - smoothstep(0.9, 1.0, d));
            // Fill in with distance behind him.
            float fresh = 1.0 - smoothstep(6.0, 26.0, vAge);
            float m = mix(1.0, uHollow, hollow * 0.85) * mix(1.0, uRim, rimBand);
            m = mix(1.0, m, fresh);
            // Far off, the fog hides the print: back toward no change.
            #ifdef FOG_EXP2
              m = mix(m, 1.0, 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth));
            #endif
            if (abs(m - 1.0) < 0.003) discard;
            gl_FragColor = vec4(vec3(m), 1.0);
          }
        `,
      }),
    [hollow, rim],
  );

  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);

  useFrame(() => {
    const m = mesh.current;
    if (!m) return;
    (m.material as ShaderMaterial).uniforms.uD.value = journey.d;
    m.visible = journey.d > from;
  });

  return <mesh ref={mesh} geometry={geometry} material={material} frustumCulled={false} />;
}
