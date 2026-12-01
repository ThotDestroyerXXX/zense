"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  ShaderMaterial,
  Sphere,
  Vector3,
  type Mesh,
} from "three";
import { atmosphere } from "../../journey/atmosphere";
import { groundHeight } from "../../journey/path";
import { createRng } from "../../lib/random";
import { decl } from "../../shaders/chunks";
import { makeUniforms, shared } from "../../world";

/**
 * Rain hitting the ground around the camera: each splash is a tiny crown
 * (a ring of droplets thrown up and falling back) on a camera-facing card,
 * placed on the real terrain and respawned somewhere new when it ends.
 */

const LIFE = 0.32;
const RADIUS = 13;
const scratch = new Vector3();

export function RainSplashes({ count }: { count: number }) {
  const mesh = useRef<Mesh>(null);
  const rng = useMemo(() => createRng(5150), []);

  const geometry = useMemo(() => {
    const g = new InstancedBufferGeometry();
    g.setAttribute(
      "position",
      new BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3),
    );
    g.setIndex([0, 1, 2, 0, 2, 3]);
    // xyz: where it lands; w: when it was born.
    g.setAttribute("aSplash", new InstancedBufferAttribute(new Float32Array(count * 4).fill(-100), 4));
    g.instanceCount = count;
    g.boundingSphere = new Sphere(new Vector3(), 1e5);
    return g;
  }, [count]);

  const material = useMemo(
    () =>
      new ShaderMaterial({
        name: "ZenRainSplash",
        transparent: true,
        depthWrite: false,
        fog: true,
        uniforms: makeUniforms({ uDensity: { value: 1 } }),
        vertexShader: /* glsl */ `
          ${decl}
          attribute vec4 aSplash;
          varying vec2 vQuad;
          varying float vAge;
          varying float vSeed;
          #include <fog_pars_vertex>
          void main() {
            float age = (uTime - aSplash.w) / ${LIFE.toFixed(2)};
            vAge = age;
            vQuad = position.xy;
            vSeed = fract(aSplash.x * 3.17 + aSplash.z * 7.31);
            if (age < 0.0 || age > 1.0) {
              gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
              return;
            }
            vec3 toCam = cameraPosition - aSplash.xyz;
            vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), toCam));
            float size = 0.09 + vSeed * 0.08;
            vec3 wp = aSplash.xyz + side * position.x * size * 1.6 + vec3(0.0, position.y * size, 0.0);
            vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
            gl_Position = projectionMatrix * mvPosition;
            #include <fog_vertex>
          }
        `,
        fragmentShader: /* glsl */ `
          ${decl}
          uniform float uDensity;
          varying vec2 vQuad;
          varying float vAge;
          varying float vSeed;
          #include <fog_pars_fragment>
          void main() {
            // A brief crown: a soft flick of spray at the strike, and three
            // droplets thrown out on uneven arcs, smeared along their flight.
            float a = 0.0;
            for (int i = 0; i < 3; i++) {
              float fi = float(i);
              float h1 = fract(sin(vSeed * 91.7 + fi * 13.1) * 4375.5);
              float h2 = fract(sin(vSeed * 37.3 + fi * 7.7) * 2531.3);
              float dir = (h1 - 0.5) * 1.6;
              float up = 0.5 + 0.6 * h2;
              vec2 drop = vec2(dir * 0.45 * vAge, up * (vAge * 4.0 * (1.0 - vAge)));
              vec2 vel = vec2(dir * 0.45, up * 4.0 * (1.0 - 2.0 * vAge));
              vec2 d = vQuad - drop;
              float along = dot(d, normalize(vel + 1e-4));
              float across = length(d - normalize(vel + 1e-4) * along);
              a += (1.0 - smoothstep(0.015, 0.04, across)) * (1.0 - smoothstep(0.0, 0.09, abs(along))) * (0.5 + 0.5 * h2);
            }
            float puff = (1.0 - smoothstep(0.0, 0.35, length(vQuad * vec2(1.0, 2.2)))) * (1.0 - vAge) * 0.5;
            a = clamp(a + puff, 0.0, 1.0) * (1.0 - vAge) * 0.38 * uDensity;
            if (a < 0.01) discard;
            vec3 col = vec3(0.8, 0.82, 0.88) * (0.45 + uSkyAmbient * 0.4 + uFlash * 1.4);
            gl_FragColor = vec4(col, a);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
            #include <fog_fragment>
          }
        `,
      }),
    [],
  );

  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);

  useFrame((state) => {
    const m = mesh.current;
    if (!m) return;
    const rain = atmosphere.wet * atmosphere.precip;
    m.visible = rain > 0.05;
    if (!m.visible) return;
    (m.material as ShaderMaterial).uniforms.uDensity.value = Math.min(1, rain);
    const now = shared.uTime.value;
    const attr = (m.geometry as InstancedBufferGeometry).getAttribute("aSplash") as InstancedBufferAttribute;
    const arr = attr.array as Float32Array;
    // Splash where the camera looks: a disc ahead of it on the ground.
    const cam = state.camera;
    cam.getWorldDirection(scratch);
    const cx = cam.position.x + scratch.x * RADIUS * 0.6;
    const cz = cam.position.z + scratch.z * RADIUS * 0.6;
    let changed = false;
    for (let i = 0; i < count; i++) {
      const born = arr[i * 4 + 3];
      if (now - born < LIFE) continue;
      const ang = rng.next() * Math.PI * 2;
      const r = Math.sqrt(rng.next()) * RADIUS;
      const x = cx + Math.cos(ang) * r;
      const z = cz + Math.sin(ang) * r;
      arr[i * 4] = x;
      arr[i * 4 + 1] = groundHeight(x, z) + 0.01;
      arr[i * 4 + 2] = z;
      // Stagger births so they never pulse together.
      arr[i * 4 + 3] = now + rng.next() * LIFE;
      changed = true;
    }
    if (changed) attr.needsUpdate = true;
  });

  return <mesh ref={mesh} geometry={geometry} material={material} frustumCulled={false} renderOrder={2} />;
}
