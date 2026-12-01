"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { AdditiveBlending, PlaneGeometry, ShaderMaterial, Vector3, type Mesh } from "three";
import { atmosphere } from "./atmosphere";

const ISLAND = new Vector3(0, 3, 0);
const toIsland = new Vector3();

/** The island's warmth, far ahead through the storm: a small glow on the horizon. */
export function IslandGlow() {
  const mesh = useRef<Mesh>(null);
  const geometry = useMemo(() => new PlaneGeometry(1, 1), []);
  const material = useMemo(
    () =>
      new ShaderMaterial({
        name: "ZenIslandGlow",
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: { uAlpha: { value: 0 } },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uAlpha;
          varying vec2 vUv;
          void main() {
            float d = length(vUv - 0.5) * 2.0;
            float glow = exp(-d * d * 9.0) + exp(-d * 3.5) * 0.25;
            gl_FragColor = vec4(vec3(1.0, 0.5, 0.3) * glow * uAlpha, 1.0);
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
    const cam = state.camera;
    toIsland.subVectors(ISLAND, cam.position).setY(0).normalize();
    m.position.copy(cam.position).addScaledVector(toIsland, 360);
    m.position.y = cam.position.y + 2;
    m.quaternion.copy(cam.quaternion);
    m.scale.setScalar(16);
    (m.material as ShaderMaterial).uniforms.uAlpha.value = atmosphere.islandGlow * 0.55;
    m.visible = atmosphere.islandGlow > 0.01;
  });

  return <mesh ref={mesh} geometry={geometry} material={material} frustumCulled={false} renderOrder={-1} />;
}

