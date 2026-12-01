"use client";

import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { AdditiveBlending, Color, MeshBasicMaterial, ShaderMaterial } from "three";
import { createRockMaterial } from "./materials";
import { LANTERN, shared } from "./world";

const FIRE = new Color("#FF8F57");

/**
 * Stone lantern (tōrō) built from primitives. Its fire box is the scene's
 * only warm practical light: the shared `uLanternIntensity` uniform lights
 * every stylised material, and the core and halo bloom.
 */
export function Lantern() {
  const stone = useMemo(() => createRockMaterial({ vertexColors: false, baseColor: "#5A4256" }), []);
  const core = useMemo(() => new MeshBasicMaterial({ color: FIRE.clone(), fog: false }), []);
  const halo = useMemo(
    () =>
      new ShaderMaterial({
        name: "ZenLanternHalo",
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: { uIntensity: shared.uLanternIntensity, uColor: { value: FIRE.clone() } },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
            mv.xy += position.xy * 1.6;
            gl_Position = projectionMatrix * mv;
            vUv = position.xy * 2.0;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uIntensity;
          uniform vec3 uColor;
          varying vec2 vUv;
          void main() {
            float r = length(vUv);
            float g = exp(-r * r * 5.0) * 0.55 + exp(-r * r * 40.0) * 0.6;
            gl_FragColor = vec4(uColor * g * uIntensity * 0.5, 1.0);
          }
        `,
      }),
    [],
  );

  useEffect(
    () => () => {
      stone.dispose();
      core.dispose();
      halo.dispose();
    },
    [stone, core, halo],
  );

  useFrame(() => {
    // HDR core so bloom picks it up; intensity already carries the flicker.
    core.color.copy(FIRE).multiplyScalar(0.25 + shared.uLanternIntensity.value * 3.2);
  });

  const s = LANTERN.scale;
  return (
    <group position={LANTERN.base} scale={s} rotation={[0, 0.4, 0]}>
      <mesh material={stone} position={[0, 0.04, 0]}>
        <cylinderGeometry args={[0.24, 0.28, 0.08, 6]} />
      </mesh>
      <mesh material={stone} position={[0, 0.29, 0]}>
        <cylinderGeometry args={[0.075, 0.095, 0.42, 6]} />
      </mesh>
      <mesh material={stone} position={[0, 0.54, 0]}>
        <cylinderGeometry args={[0.21, 0.15, 0.08, 6]} />
      </mesh>
      {[0, 1, 2, 3].map((i) => {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        return (
          <mesh key={i} material={stone} position={[Math.cos(a) * 0.12, 0.68, Math.sin(a) * 0.12]}>
            <boxGeometry args={[0.05, 0.2, 0.05]} />
          </mesh>
        );
      })}
      <mesh material={core} position={[0, 0.68, 0]}>
        <boxGeometry args={[0.15, 0.16, 0.15]} />
      </mesh>
      <mesh material={stone} position={[0, 0.8, 0]}>
        <cylinderGeometry args={[0.31, 0.31, 0.035, 6]} />
      </mesh>
      <mesh material={stone} position={[0, 0.89, 0]}>
        <coneGeometry args={[0.3, 0.16, 6]} />
      </mesh>
      <mesh material={stone} position={[0, 1.0, 0]}>
        <sphereGeometry args={[0.05, 10, 8]} />
      </mesh>
      <mesh material={halo} position={[0, 0.68, 0]} frustumCulled={false} renderOrder={2}>
        <planeGeometry args={[1, 1]} />
      </mesh>
    </group>
  );
}
