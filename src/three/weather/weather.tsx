"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BufferAttribute,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  ShaderMaterial,
  Sphere,
  Vector2,
  Vector3,
  type Mesh,
} from "three";
import { createRng } from "../lib/random";
import { atmosphere } from "../journey/atmosphere";
import { cut } from "../journey/fx";
import { decl } from "../shaders/chunks";
import { makeUniforms, shared } from "../world";

/**
 * Weather: one GPU particle field in a box that wraps around the camera, so a
 * fixed number of particles fills an endless world. The atmosphere's keys
 * morph one precipitation into the next (rain → sleet → snow → embers → ash):
 *
 *   uFall     fall speed (negative rises, for embers)
 *   uStreak   streak length along the motion (rain) vs round flakes (≈ width)
 *   uWidth    particle width
 *   uGlow     self-lit (embers) vs lit by the sky
 *   uFlutter  sideways tumbling (snow, ash)
 *
 * The katana's cut (`cut`) throws the nearby particles outward for a moment.
 */

const BOX = new Vector3(34, 26, 34);

export function Weather({ count, capture }: { count: number; capture: boolean }) {
  const mesh = useRef<Mesh>(null);

  const geometry = useMemo(() => {
    const g = new InstancedBufferGeometry();
    // A quad along the streak: x across (−0.5..0.5), y along (0..1).
    g.setAttribute(
      "position",
      new BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3),
    );
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const rng = createRng(404);
    const seeds = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      // w orders the particles, so density can thin them without popping.
      seeds.set([rng.next(), rng.next(), rng.next(), i / count], i * 4);
    }
    g.setAttribute("aSeed", new InstancedBufferAttribute(seeds, 4));
    g.instanceCount = count;
    g.boundingSphere = new Sphere(new Vector3(), 1e5);
    return g;
  }, [count]);

  const material = useMemo(
    () =>
      new ShaderMaterial({
        name: "ZenWeather",
        transparent: true,
        depthWrite: false,
        // Streaks are built facing the camera; their winding varies, so draw both sides.
        side: DoubleSide,
        fog: true,
        uniforms: makeUniforms({
          uBox: { value: BOX.clone() },
          uFall: { value: 24 },
          uStreak: { value: 0.95 },
          uWidth: { value: 0.02 },
          uDensity: { value: 0 },
          uDrift: { value: new Vector2(2.2, 0.8) },
          uGlow: { value: 0 },
          uFlutter: { value: 0 },
          uTint: { value: new Vector3(0.9, 0.92, 0.98) },
          uOpacity: { value: 0.42 },
          uCutPos: { value: new Vector3() },
          uCutAge: { value: 100 },
        }),
        vertexShader: /* glsl */ `
          ${decl}
          uniform vec3 uBox;
          uniform float uFall;
          uniform float uStreak;
          uniform float uWidth;
          uniform float uDensity;
          uniform vec2 uDrift;
          uniform float uFlutter;
          uniform vec3 uCutPos;
          uniform float uCutAge;
          attribute vec4 aSeed;
          varying vec2 vQuad;
          varying float vFade;
          varying float vTwinkle;
          #include <fog_pars_vertex>
          void main() {
            vQuad = position.xy;
            if (aSeed.w > uDensity) {
              gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
              vFade = 0.0;
              return;
            }
            float jitter = 0.82 + 0.36 * fract(aSeed.w * 97.13);
            vec3 vel = vec3(uDrift.x + uWind.x * 6.0, -uFall, uDrift.y + uWind.y * 4.0) * jitter;
            vec3 p = aSeed.xyz * uBox + vel * uTime;
            // Flakes and ash tumble sideways as they fall.
            float ph = aSeed.x * 40.0 + aSeed.z * 17.0;
            p.x += sin(uTime * 1.3 + ph) * uFlutter * 0.55;
            p.z += cos(uTime * 1.1 + ph * 1.3) * uFlutter * 0.45;
            // Wrap into a box centred on the camera.
            p = mod(p - cameraPosition + uBox * 0.5, uBox) + cameraPosition - uBox * 0.5;

            // The katana's cut throws nearby particles outward.
            vec3 fromCut = p - uCutPos;
            float cd = length(fromCut);
            float cutK = exp(-uCutAge * 1.6) * (1.0 - smoothstep(1.0, 6.5, cd)) * step(0.0, uCutAge);
            p += normalize(fromCut + vec3(0.0, 0.3, 0.0)) * cutK * 2.6;

            vec3 dir = normalize(vel + vec3(0.0001));
            vec3 toCam = normalize(cameraPosition - p);
            vec3 side = normalize(cross(dir, toCam));
            float len = max(uStreak * jitter, uWidth);
            vec3 wp = p - dir * position.y * len + side * position.x * uWidth * (0.7 + 0.6 * fract(aSeed.w * 31.7));

            float dist = length(cameraPosition - p);
            // Nothing right in front of the lens; soft edges to the box.
            vFade = smoothstep(2.2, 6.0, dist) * (1.0 - smoothstep(uBox.x * 0.36, uBox.x * 0.5, dist));
            vTwinkle = 0.6 + 0.4 * sin(uTime * 6.0 + aSeed.y * 60.0);
            vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
            gl_Position = projectionMatrix * mvPosition;
            #include <fog_vertex>
          }
        `,
        fragmentShader: /* glsl */ `
          ${decl}
          uniform float uGlow;
          uniform vec3 uTint;
          uniform float uOpacity;
          varying vec2 vQuad;
          varying float vFade;
          varying float vTwinkle;
          #include <fog_pars_fragment>
          void main() {
            float across = 1.0 - smoothstep(0.15, 0.5, abs(vQuad.x));
            float along = smoothstep(0.0, 0.25, vQuad.y) * (1.0 - smoothstep(0.7, 1.0, vQuad.y));
            float a = across * along * vFade * uOpacity;
            if (a < 0.003) discard;
            vec3 lit = uTint * (0.55 + uSkyAmbient * 0.5 + uFlash * 1.6);
            // Embers burn bright enough to bloom, and flicker.
            vec3 col = mix(lit, uTint * (2.6 * vTwinkle), uGlow);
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

  useFrame(() => {
    const m = mesh.current;
    if (!m) return;
    const a = atmosphere;
    const density = Math.max(0, a.precip);
    m.visible = density > 0.002;
    const u = (m.material as ShaderMaterial).uniforms;
    u.uDensity.value = density;
    u.uFall.value = a.fall;
    u.uStreak.value = a.streak;
    u.uWidth.value = a.width;
    u.uGlow.value = a.glow;
    u.uFlutter.value = a.flutter;
    (u.uTint.value as Vector3).copy(a.tint);
    (u.uDrift.value as Vector2).set(a.driftX, a.driftZ);
    // Denser rain is a touch more opaque; lightning catches every drop;
    // embers are fewer but brighter.
    u.uOpacity.value = (0.19 + density * 0.1 + shared.uFlash.value * 0.2) * (1 + a.glow * 0.8);
    (u.uCutPos.value as Vector3).copy(cut.position);
    u.uCutAge.value = capture ? 100 : shared.uTime.value - cut.time;
  });

  return <mesh ref={mesh} geometry={geometry} material={material} frustumCulled={false} renderOrder={2} />;
}
