"use client";

import { useEffect, useMemo } from "react";
import { useThree } from "@react-three/fiber";
import {
  Color,
  Matrix4,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
  Vector2,
  type IUniform,
} from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { palette } from "@/content/site";
import { decl, noise, sky } from "./shaders/chunks";
import { RIPPLE_COUNT, RIPPLE_LIFE, ripples } from "./ripples";
import { shared } from "./world";

const vertexShader = /* glsl */ `
  uniform mat4 textureMatrix;
  varying vec4 vUv;
  varying vec3 vWorld;
  #include <fog_pars_vertex>
  void main() {
    vUv = textureMatrix * vec4(position, 1.0);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    vec4 mvPosition = viewMatrix * wp;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const fragmentShader = /* glsl */ `
  ${decl}
  ${noise}
  ${sky}
  uniform sampler2D tDiffuse;
  uniform vec3 color;
  uniform vec4 uRipples[${RIPPLE_COUNT}];
  uniform vec3 uDeep;
  uniform vec3 uNear;
  uniform vec2 uReflectTexel;
  varying vec4 vUv;
  varying vec3 vWorld;
  #include <fog_pars_fragment>

  float waveH(vec2 p) {
    return zNoise2(p * 0.45 + uTime * vec2(0.035, 0.02)) * 0.6
      + zNoise2(p * 1.25 - uTime * vec2(0.05, 0.035)) * 0.3
      + zNoise2(p * 3.1 + uTime * vec2(0.02, -0.06)) * 0.1;
  }

  void main() {
    vec2 p = vWorld.xz;
    float camDist = length(vWorld - cameraPosition);

    // Micro waves, calmer with distance to avoid shimmer.
    float e = 0.06;
    float h0 = waveH(p);
    vec2 g = vec2(waveH(p + vec2(e, 0.0)) - h0, waveH(p + vec2(0.0, e)) - h0) / e;
    g *= 0.2 / (1.0 + camDist * 0.05);

    // Ripples where petals touch the water: a ring and a softer trailing ring.
    float crest = 0.0;
    for (int i = 0; i < ${RIPPLE_COUNT}; i++) {
      vec4 r = uRipples[i];
      float age = uTime - r.z;
      if (age < 0.0 || age > ${RIPPLE_LIFE.toFixed(2)}) continue;
      vec2 d = p - r.xy;
      float dist = length(d) + 1e-4;
      float radius = age * 0.62;
      float life = 1.0 - age / ${RIPPLE_LIFE.toFixed(2)};
      float x1 = dist - radius;
      float x2 = dist - radius * 0.6;
      float env1 = exp(-x1 * x1 * 22.0) * life * life * r.w;
      float env2 = exp(-x2 * x2 * 30.0) * life * life * r.w * 0.5;
      g += (d / dist) * (sin(x1 * 30.0) * env1 + sin(x2 * 36.0) * env2) * 0.6;
      crest += max(cos(x1 * 30.0), 0.0) * env1 + max(cos(x2 * 36.0), 0.0) * env2;
    }

    vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
    vec3 V = normalize(cameraPosition - vWorld);
    float fres = 0.04 + 0.96 * pow(1.0 - max(dot(N, V), 0.0), 5.0);

    #ifdef FAKE_REFLECTION
      vec3 refl = zenSky(reflect(-V, N)) * 0.85;
    #else
      // Distorted planar reflection with a small rotated-grid blur: softer,
      // more watery, and it hides the reduced reflection resolution.
      vec2 base = vUv.xy / vUv.w + g * 0.05;
      vec2 px = uReflectTexel * (1.6 + min(camDist * 0.04, 1.5));
      vec3 refl = texture2D(tDiffuse, base).rgb * 0.28;
      refl += texture2D(tDiffuse, base + vec2(px.x, px.y * 0.35)).rgb * 0.18;
      refl += texture2D(tDiffuse, base + vec2(-px.x, -px.y * 0.35)).rgb * 0.18;
      refl += texture2D(tDiffuse, base + vec2(px.x * 0.35, -px.y)).rgb * 0.18;
      refl += texture2D(tDiffuse, base + vec2(-px.x * 0.35, px.y)).rgb * 0.18;
    #endif

    vec3 body = mix(uNear, uDeep, smoothstep(2.0, 26.0, camDist));
    float reflAmt = clamp(0.6 + fres * 0.5, 0.0, 1.0);
    vec3 col = mix(body, refl * vec3(0.9, 0.8, 0.93), reflAmt);

    vec3 H = normalize(uSunDir + V);
    float sunFade = 1.0 - uNight * 0.8;
    col += uSunColor * pow(max(dot(N, H), 0.0), 380.0) * 3.0 * sunFade;
    col += mix(uSunColor, vec3(1.0, 0.85, 0.92), 0.4) * crest * 0.07;

    // Darker water hugging the island's foot.
    float shore = 1.0 - smoothstep(3.1, 4.4, length(p));
    col *= 1.0 - shore * 0.3;

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

function baseUniforms(): Record<string, IUniform> {
  return {
    color: { value: new Color(0x7f7f7f) },
    tDiffuse: { value: null },
    textureMatrix: { value: new Matrix4() },
    uDeep: { value: new Color(palette.water) },
    uNear: { value: new Color("#160818") },
    uReflectTexel: { value: new Vector2(1 / 512, 1 / 512) },
    ...UniformsUtils.clone(UniformsLib.fog),
  };
}

/** Link the shared world uniforms and ripple field by reference (Reflector clones uniforms). */
function linkShared(material: ShaderMaterial) {
  Object.assign(material.uniforms, shared, { uRipples: ripples.uniform });
  material.fog = true;
}

/**
 * Still dusk lake. High and medium tiers render a true planar reflection
 * (three's Reflector, custom shader) distorted by micro-waves and petal
 * ripples; the low tier reflects the analytic sky only, with no second render.
 */
export function Water({ reflectionScale }: { reflectionScale: number }) {
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);

  const mesh = useMemo(() => {
    const geometry = new PlaneGeometry(700, 700, 1, 1);
    let m: Mesh;
    if (reflectionScale > 0) {
      const reflector = new Reflector(geometry, {
        clipBias: 0.003,
        textureWidth: 512,
        textureHeight: 512,
        multisample: 0,
        shader: {
          name: "ZenWater",
          uniforms: baseUniforms(),
          vertexShader,
          fragmentShader,
        },
      });
      linkShared(reflector.material as ShaderMaterial);
      m = reflector;
    } else {
      const material = new ShaderMaterial({
        name: "ZenWaterFake",
        defines: { FAKE_REFLECTION: "" },
        uniforms: baseUniforms(),
        vertexShader,
        fragmentShader,
      });
      linkShared(material);
      m = new Mesh(geometry, material);
    }
    m.rotation.x = -Math.PI / 2;
    m.frustumCulled = false;
    return m;
  }, [reflectionScale]);

  useEffect(() => {
    if (!(mesh instanceof Reflector)) return;
    const w = Math.max(256, Math.round(size.width * dpr * reflectionScale));
    const h = Math.max(256, Math.round(size.height * dpr * reflectionScale));
    mesh.getRenderTarget().setSize(w, h);
    ((mesh.material as ShaderMaterial).uniforms.uReflectTexel.value as Vector2).set(1 / w, 1 / h);
  }, [mesh, size.width, size.height, dpr, reflectionScale]);

  useEffect(
    () => () => {
      mesh.geometry.dispose();
      if (mesh instanceof Reflector) mesh.dispose();
      else (mesh.material as ShaderMaterial).dispose();
    },
    [mesh],
  );

  return <primitive object={mesh} />;
}
