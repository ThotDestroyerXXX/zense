"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { BackSide, ShaderMaterial, SphereGeometry, type Mesh, type Texture } from "three";
import { decl, noise, sky } from "./shaders/chunks";
import { makeUniforms } from "./world";

/**
 * The lands' photographed skies (greyscale equirectangular images), blended
 * across land seams. Written each frame by <LandEnvironment>.
 */
export const skyPhoto = {
  uPhotoA: { value: null as Texture | null },
  uPhotoB: { value: null as Texture | null },
  uPhotoMix: { value: 0 },
  /** How much of the photographed sky replaces the painted one (0 on the island). */
  uPhoto: { value: 0 },
  uPhotoGain: { value: 1 },
};

/**
 * Sky dome: the dusk gradient with its low coral sun, lit cirrus and stars;
 * on the journey, a heavy storm deck (`uOvercast`) lit from within by
 * lightning, or a land's photographed sky. It travels with the camera, so
 * it is always at infinity.
 */
export function Sky() {
  const mesh = useRef<Mesh>(null);
  useFrame((state) => {
    mesh.current?.position.copy(state.camera.position);
  });
  const geometry = useMemo(() => new SphereGeometry(420, 48, 24), []);
  const material = useMemo(
    () =>
      new ShaderMaterial({
        name: "ZenSky",
        side: BackSide,
        depthWrite: false,
        fog: false,
        uniforms: makeUniforms(skyPhoto),
        vertexShader: /* glsl */ `
          varying vec3 vWorld;
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorld = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: /* glsl */ `
          ${decl}
          ${noise}
          ${sky}
          varying vec3 vWorld;
          uniform sampler2D uPhotoA;
          uniform sampler2D uPhotoB;
          uniform float uPhotoMix;
          uniform float uPhoto;
          uniform float uPhotoGain;

          vec3 photoSky(vec3 dir) {
            // Equirectangular lookup, turning very slowly (the clouds drift).
            float yaw = uTime * 0.0016;
            vec2 uv = vec2(atan(dir.z, dir.x) * 0.15915494 + 0.5 + yaw, asin(clamp(dir.y, -1.0, 1.0)) * 0.31830989 + 0.5);
            vec3 a = texture2D(uPhotoA, uv).rgb;
            vec3 b = texture2D(uPhotoB, uv).rgb;
            vec3 c = mix(a, b, uPhotoMix) * uPhotoGain;
            // Lightning lights the cloud from within, brightest around the bolt.
            float lum = dot(c, vec3(0.3333));
            float around = pow(max(dot(dir, uFlashDir), 0.0), 4.0);
            c += vec3(0.85, 0.88, 1.0) * uFlash * (0.35 + 1.8 * around) * (0.35 + lum * 1.6);
            // Down at the horizon the land's haze takes over (the same colour as the fog).
            float haze = 1.0 - smoothstep(-0.03, 0.2, dir.y);
            return mix(c, uVeilColor, haze * 0.92);
          }

          // Low, heavy storm deck: two fbm layers sheared by the wind.
          float stormDeck(vec3 dir) {
            vec2 p = dir.xz / (max(dir.y, 0.0) + 0.16);
            vec2 drift = vec2(uTime * 0.05, uTime * 0.022) + uWind * uTime * 0.02;
            float a = zFbm2(p * 0.9 + drift);
            float b = zFbm2(p * 2.3 - drift * 1.6 + a * 1.4);
            return clamp(a * 0.65 + b * 0.55, 0.0, 1.0);
          }

          void main() {
            vec3 dir = normalize(vWorld - cameraPosition);
            vec3 col = zenSky(dir);
            float s = max(dot(dir, uSunDir), 0.0);
            float sunFade = (1.0 - uNight * 0.9) * (1.0 - uOvercast);
            col += uSunColor * 9.0 * smoothstep(0.99942, 0.9997, s) * sunFade;

            if (dir.y > 0.0) {
              vec2 cp = dir.xz / (dir.y + 0.12) * 2.2 + vec2(uTime * 0.004, 0.0);
              float c = zFbm2(cp * vec2(0.42, 1.7));
              c = smoothstep(0.5, 0.86, c) * smoothstep(0.015, 0.09, dir.y) * (1.0 - smoothstep(0.22, 0.48, dir.y));
              vec3 cloudCol = mix(uSkyMid * 1.5, mix(uSunColor, uSkyHorizon, 0.55) * 1.3, pow(s, 3.0) * 0.75 + 0.15);
              col = mix(col, cloudCol * (1.0 - uNight * 0.7), c * 0.55);
            }

            vec3 sd = dir * 240.0;
            vec3 cell = floor(sd);
            float h = zHash13(cell);
            float star = step(0.9972, h) * smoothstep(0.16, 0.45, dir.y);
            vec3 fr = fract(sd) - 0.5;
            float shape = 1.0 - smoothstep(0.0, 0.3, length(fr));
            float tw = 0.6 + 0.4 * sin(uTime * 1.7 + h * 90.0);
            col += vec3(1.0, 0.92, 0.97) * star * shape * tw * (0.22 + uNight * 1.4) * (1.0 - uOvercast);

            // The storm swallows the dusk: a dark deck with brighter rifts,
            // lit from inside around the lightning.
            if (uOvercast > 0.001) {
              float d = stormDeck(dir);
              float under = smoothstep(-0.05, 0.35, dir.y);
              vec3 deck = mix(uSkyHorizon, uSkyZenith, under);
              deck *= 0.72 + 0.55 * d;
              float around = pow(max(dot(dir, uFlashDir), 0.0), 5.0);
              deck += vec3(0.72, 0.75, 0.95) * uFlash * (0.18 + 1.3 * around) * (0.4 + d);
              col = mix(col, deck, uOvercast);
            }

            if (uPhoto > 0.001) col = mix(col, photoSky(dir), uPhoto);

            col = mix(col, uVeilColor, uVeil);
            gl_FragColor = vec4(col, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      }),
    [],
  );

  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  return (
    <mesh ref={mesh} geometry={geometry} material={material} renderOrder={-1} frustumCulled={false} />
  );
}
