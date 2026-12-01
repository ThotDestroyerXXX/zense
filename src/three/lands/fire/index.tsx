"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Matrix4,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Sphere,
  Vector3,
  type Mesh,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { emitCue, onLandAction } from "@/lib/experience-store";
import { band } from "@/lib/journey";
import { createGroundSlice } from "../../journey/ground";
import { createRealGroundMaterial } from "../../journey/ground-pbr";
import { createRealPropMaterial } from "../../journey/prop-pbr";
import { useLandAssets } from "../../journey/use-land-assets";
import { LandRoot } from "../../journey/land-root";
import { LAND_D, SEAM_Z, groundHeight, pathFrame, pathOffset } from "../../journey/path";
import { journey, landFx, landLight } from "../../journey/state";
import type { LandProps } from "../../journey/streamer";
import type { QualityTier } from "../../lib/quality";
import { createRng } from "../../lib/random";
import { decl, noise } from "../../shaders/chunks";
import { makeUniforms, shared } from "../../world";

/**
 * 火 — the burning valley. Down off the pass into a battlefield at night:
 * torn nobori banners burning on their poles, fires and their smoke, embers
 * rising, and red spider lilies along the path, the flower of the dead. The
 * burnt ground and the night sky are CC0 photo-scans (Poly Haven); the
 * nearest fire is a real light on everything physically lit.
 */

const COUNTS: Record<QualityTier["name"], { spacing: number; banners: number; lilies: number; sparks: number }> = {
  high: { spacing: 0.75, banners: 16, lilies: 1800, sparks: 520 },
  medium: { spacing: 1, banners: 12, lilies: 1100, sparks: 360 },
  low: { spacing: 1.4, banners: 8, lilies: 600, sparks: 220 },
};
const FLARE_COOLDOWN = 1.5;

const tmp = new Vector3();
const dir = new Vector3();
const q = new Quaternion();
const sc = new Vector3();
const UP = new Vector3(0, 1, 0);

/** A point off the path at distance `d`, `off` to the right (negative: left). */
function besidePath(d: number, off: number, out: Vector3) {
  pathFrame(d, tmp, dir);
  out.set(tmp.x - dir.z * off, 0, tmp.z + dir.x * off);
  out.y = groundHeight(out.x, out.z);
  return out;
}

type Fire = { position: Vector3; size: number; seed: number };

function placeFires(): Fire[] {
  const rng = createRng(881);
  const fires: Fire[] = [];
  const [from, to] = LAND_D.fire;
  for (let i = 0; i < 9; i++) {
    // Below the snow line: the fires begin on the way down off the pass.
    const d = from + 14 + (i / 8) * (to - from - 20) + rng.range(-2, 2);
    const side = i % 2 === 0 ? 1 : -1;
    const off = side * rng.range(4.5, i % 3 === 0 ? 22 : 12);
    const p = besidePath(d, off, new Vector3());
    fires.push({ position: p, size: rng.range(1.6, 3.2) * (Math.abs(off) > 15 ? 1.6 : 1), seed: rng.next() });
  }
  return fires;
}

/* ------------------------------------------------------------- flames */

/** Billboard flames, facing the camera around their upright axis, additive and bright enough to bloom. */
function createFlames(fires: Fire[]) {
  const layers = 3;
  const g = new InstancedBufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const data = new Float32Array(fires.length * layers * 4);
  const shape = new Float32Array(fires.length * layers * 2);
  fires.forEach((f, i) => {
    for (let l = 0; l < layers; l++) {
      const k = i * layers + l;
      data.set([f.position.x + (l - 1) * f.size * 0.18, f.position.y - 0.1, f.position.z + (l - 1) * 0.1, f.seed + l * 0.31], k * 4);
      shape.set([f.size * (1 - l * 0.22), f.size * (1.9 - l * 0.35)], k * 2);
    }
  });
  g.setAttribute("iPos", new InstancedBufferAttribute(data, 4));
  g.setAttribute("iSize", new InstancedBufferAttribute(shape, 2));
  g.instanceCount = fires.length * layers;
  g.boundingSphere = new Sphere(new Vector3(0, 10, (SEAM_Z.fire + SEAM_Z.ash) / 2), 90);
  const material = new ShaderMaterial({
    name: "ZenFlames",
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    fog: true,
    uniforms: makeUniforms({ uIntensity: { value: 1 } }),
    vertexShader: /* glsl */ `
      attribute vec4 iPos;
      attribute vec2 iSize;
      varying vec2 vUv;
      varying float vSeed;
      varying float vFogF;
      uniform float fogDensity;
      void main() {
        vUv = position.xy;
        vSeed = iPos.w;
        vec3 right = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]));
        vec3 wp = iPos.xyz + right * (position.x - 0.5) * iSize.x + vec3(0.0, position.y * iSize.y, 0.0);
        vec4 mv = viewMatrix * vec4(wp, 1.0);
        float depth = -mv.z;
        vFogF = 1.0 - exp(-fogDensity * fogDensity * depth * depth);
        // Upright billboards flatten when seen from high above: let them fade.
        vec3 toCam = normalize(cameraPosition - iPos.xyz);
        vFogF = 1.0 - (1.0 - vFogF) * (1.0 - smoothstep(0.55, 0.85, abs(toCam.y)));
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      ${decl}
      ${noise}
      uniform float uIntensity;
      varying vec2 vUv;
      varying float vSeed;
      varying float vFogF;
      void main() {
        float y = vUv.y;
        float x = (vUv.x - 0.5) * 2.0;
        float n = zFbm2(vec2(x * 1.6 + vSeed * 7.0, y * 2.6 - uTime * 2.4 + vSeed * 3.0));
        float sway = (n - 0.5) * 0.55 * y + sin(uTime * 3.0 + vSeed * 9.0) * 0.06 * y;
        float width = mix(0.9, 0.04, pow(y, 0.75)) * (0.75 + 0.5 * n);
        float shape = 1.0 - smoothstep(width * 0.55, width, abs(x + sway));
        shape *= smoothstep(0.0, 0.08, y) * (1.0 - smoothstep(0.6, 1.0, y + (n - 0.5) * 0.35));
        if (shape < 0.01) discard;
        float heat = shape * (1.0 - y * 0.75);
        vec3 col = mix(vec3(0.55, 0.04, 0.01), vec3(1.0, 0.36, 0.05), smoothstep(0.15, 0.55, heat));
        col = mix(col, vec3(1.0, 0.8, 0.45), smoothstep(0.62, 0.95, heat));
        col *= (1.1 + 1.8 * heat) * uIntensity * (1.0 - vFogF * 0.85);
        gl_FragColor = vec4(col, shape);
      }
    `,
  });
  return { geometry: g, material };
}

/* ------------------------------------------------------------- smoke */

function createSmoke(fires: Fire[]) {
  const per = 4;
  const g = new InstancedBufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const data = new Float32Array(fires.length * per * 4);
  fires.forEach((f, i) => {
    for (let k = 0; k < per; k++) {
      data.set([f.position.x, f.position.y + f.size * 1.4, f.position.z, f.seed * 10 + k / per], (i * per + k) * 4);
    }
  });
  g.setAttribute("iPos", new InstancedBufferAttribute(data, 4));
  g.instanceCount = fires.length * per;
  g.boundingSphere = new Sphere(new Vector3(0, 20, (SEAM_Z.fire + SEAM_Z.ash) / 2), 100);
  const material = new ShaderMaterial({
    name: "ZenSmoke",
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: makeUniforms({}),
    vertexShader: /* glsl */ `
      ${decl}
      attribute vec4 iPos;
      varying vec2 vUv;
      varying float vLife;
      varying float vSeed;
      #include <fog_pars_vertex>
      void main() {
        vUv = position.xy + 0.5;
        float life = fract(uTime * 0.045 + fract(iPos.w));
        vLife = life;
        vSeed = iPos.w;
        vec3 c = iPos.xyz + vec3(uWind.x * 4.0 + 1.5, 0.0, uWind.y * 3.0 + 0.6) * life * 5.0 + vec3(0.0, life * 16.0, 0.0);
        float size = 3.0 + life * 11.0;
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 wp = c + (right * position.x + up * position.y) * size;
        vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      ${decl}
      ${noise}
      varying vec2 vUv;
      varying float vLife;
      varying float vSeed;
      #include <fog_pars_fragment>
      void main() {
        vec2 p = vUv - 0.5;
        float d = length(p) * 2.0;
        float n = zFbm2(vUv * 2.4 + vSeed * 5.0 + uTime * 0.03);
        float a = (1.0 - smoothstep(0.35, 1.0, d + (n - 0.5) * 0.6)) * smoothstep(0.0, 0.12, vLife) * (1.0 - smoothstep(0.55, 1.0, vLife));
        a *= 0.34;
        if (a < 0.004) discard;
        // Lit from below by the fires, darker as it climbs.
        vec3 col = mix(vec3(0.22, 0.1, 0.06), vec3(0.08, 0.075, 0.075), smoothstep(0.0, 0.5, vLife)) * (0.7 + n * 0.5);
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
  return { geometry: g, material };
}

/* ------------------------------------------------------------- banners */

/** Nobori: a pole with a short bar at the top; the cloth hangs along both. */
function createBanners(count: number, fires: Fire[]) {
  const rng = createRng(905);
  const poles: BufferGeometry[] = [];
  const cloths: BufferGeometry[] = [];
  const [from, to] = LAND_D.fire;
  for (let i = 0; i < count; i++) {
    const d = rng.range(from + 12, to - 4);
    const side = rng.next() < 0.5 ? -1 : 1;
    const off = side * rng.range(2.6, 15);
    const base = besidePath(d, off, new Vector3());
    if (pathOffset(base.x, base.z) < 2.2) continue;
    const height = rng.range(3.8, 4.8);
    const lean = rng.next() < 0.35 ? rng.range(0.15, 0.45) : rng.range(0, 0.08);
    const yaw = rng.range(0, Math.PI * 2);
    const rot = new Quaternion().setFromAxisAngle(UP, yaw).multiply(q.setFromAxisAngle(new Vector3(1, 0, 0), lean));
    const xf = new Matrix4().compose(base.clone().setY(base.y - 0.25), rot, sc.set(1, 1, 1));

    const pole = new CylinderGeometry(0.035, 0.045, height, 6).translate(0, height / 2, 0);
    const bar = new CylinderGeometry(0.025, 0.025, 0.85, 5).rotateZ(Math.PI / 2).translate(0.42, height - 0.08, 0);
    for (const g of [pole, bar]) {
      g.applyMatrix4(xf);
      poles.push(g.toNonIndexed());
      g.dispose();
    }

    // The cloth: attached along the pole (u = 0) and under the bar (top).
    const cloth = new PlaneGeometry(0.8, 2.7, 4, 16).translate(0.43, height - 0.08 - 1.35, 0);
    const burning = fires.length > 0 && rng.next() < 0.4 ? 1 : 0;
    const n = cloth.attributes.position.count;
    const params = new Float32Array(n * 3);
    // One set of params per banner (the same for all its vertices).
    const seed = rng.next();
    const burnTop = rng.range(0.25, 0.6);
    for (let k = 0; k < n; k++) params.set([seed, burning, burnTop], k * 3);
    cloth.setAttribute("aBanner", new Float32BufferAttribute(params, 3));
    cloth.applyMatrix4(xf);
    cloths.push(cloth.toNonIndexed());
    cloth.dispose();
  }
  const poleGeometry = mergeGeometries(poles);
  const clothGeometry = mergeGeometries(cloths);
  poles.forEach((g) => g.dispose());
  cloths.forEach((g) => g.dispose());

  const clothMaterial = new MeshStandardMaterial({
    name: "ZenBanner",
    side: DoubleSide,
    roughness: 0.92,
    metalness: 0,
    color: new Color(0.12, 0.11, 0.1),
  });
  clothMaterial.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        ${decl}
        attribute vec3 aBanner;
        varying vec2 vBUv;
        varying vec3 vBanner;`,
      )
      .replace(
        "#include <begin_vertex>",
        `vBUv = uv;
        vBanner = aBanner;
        // Free toward the outer, lower corner; ripples run along the cloth.
        float bw = uv.x * (0.35 + 0.65 * (1.0 - uv.y));
        float bt = uTime * 2.2 + aBanner.x * 20.0;
        vec3 transformed = position;
        transformed.z += sin(bt + uv.x * 4.0 + uv.y * 3.0) * 0.12 * bw + uWind.x * 0.3 * bw;
        transformed.x += sin(bt * 0.7 + uv.y * 5.0) * 0.04 * bw;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        ${decl}
        ${noise}
        varying vec2 vBUv;
        varying vec3 vBanner;
        float bEdge;`,
      )
      .replace(
        "#include <map_fragment>",
        `// Torn: ragged holes and a shredded hem.
        float rag = zFbm2(vBUv * vec2(6.0, 14.0) + vBanner.x * 13.0);
        if (rag > 0.74 || vBUv.y < 0.06 + rag * 0.12) discard;
        // Burning banners lose their tops to a creeping fire front.
        float burning = vBanner.y;
        float front = 1.0 - vBanner.z + sin(uTime * 0.6 + vBanner.x * 6.0) * 0.03 + (rag - 0.5) * 0.12;
        if (burning > 0.5 && vBUv.y > front) discard;
        diffuseColor.rgb *= 0.8 + 0.4 * rag;
        // A pale disc (the clan's mon), mostly lost to soot.
        float mon = 1.0 - smoothstep(0.17, 0.19, length((vBUv - vec2(0.5, 0.72)) * vec2(1.0, 3.4)));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.4, 0.37), mon * 0.6);
        // Scorched dark toward the fire front.
        bEdge = burning * (1.0 - smoothstep(0.0, 0.07, front - vBUv.y));
        diffuseColor.rgb *= 1.0 - burning * (1.0 - smoothstep(0.0, 0.25, front - vBUv.y)) * 0.7;`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        float bFlicker = 0.7 + 0.3 * sin(uTime * 9.0 + vBUv.x * 20.0 + vBanner.x * 30.0);
        totalEmissiveRadiance += vec3(1.0, 0.32, 0.06) * bEdge * 2.4 * bFlicker;`,
      );
  };
  clothMaterial.customProgramCacheKey = () => "zen-banner-2";

  return {
    poleGeometry,
    poleMaterial: createRealPropMaterial({ name: "ZenBannerPole", color: "#3A3330", roughness: 0.9, char: 0.85, grain: 0.5 }),
    clothGeometry,
    clothMaterial,
  };
}

/* ------------------------------------------------------------- lilies */

/** Higanbana: red spider lilies in drifts along the path; the grade keeps their red. */
function createLilies(count: number) {
  const rng = createRng(1717);
  const g = new InstancedBufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const data = new Float32Array(count * 4);
  const [from, to] = LAND_D.fire;
  let n = 0;
  let guard = 0;
  while (n < count && guard++ < count * 12) {
    const d = rng.range(from + 12, to);
    const side = rng.next() < 0.5 ? -1 : 1;
    // Mostly in drifts close to the path.
    const off = side * (rng.next() < 0.75 ? rng.range(1.3, 4.5) : rng.range(4.5, 18));
    const p = besidePath(d, off, tmp);
    if (pathOffset(p.x, p.z) < 1.1) continue;
    const drift = Math.sin(d * 0.37) * Math.sin(d * 0.11 + off) ;
    if (drift < -0.2 && rng.next() < 0.7) continue;
    data.set([p.x, p.y - 0.02, p.z, rng.next()], n * 4);
    n++;
  }
  g.setAttribute("normal", new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
  g.setAttribute("iPos", new InstancedBufferAttribute(data.slice(0, n * 4), 4));
  g.instanceCount = n;
  g.boundingSphere = new Sphere(new Vector3(0, 10, (SEAM_Z.fire + SEAM_Z.ash) / 2), 90);
  const material = new MeshStandardMaterial({
    name: "ZenSpiderLily",
    side: DoubleSide,
    roughness: 0.6,
    metalness: 0,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        ${decl}
        attribute vec4 iPos;
        varying vec2 vLUv;
        varying float vLSeed;
        vec3 lWorld;
        vec3 lNormal;
        void lilyCard() {
          vLUv = position.xy;
          vLSeed = iPos.w;
          float h = 0.48 + vLSeed * 0.22;
          float w = h * 0.78;
          vec3 right = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]));
          float sway = sin(uTime * 1.4 + vLSeed * 30.0 + iPos.x) * 0.04 * position.y;
          lWorld = iPos.xyz + right * ((position.x - 0.5) * w + sway) + vec3(0.0, position.y * h, 0.0);
          // Lit as a tuft facing up and toward the viewer.
          lNormal = normalize(vec3(0.0, 0.6, 0.0) + normalize(cameraPosition - iPos.xyz));
          // A lily right at the lens would fill the frame: leave it out.
          if (length(cameraPosition - iPos.xyz) < 1.8) lWorld = vec3(0.0, -1000.0, 0.0);
        }`,
      )
      .replace("#include <beginnormal_vertex>", "lilyCard();\nvec3 objectNormal = lNormal;")
      .replace("#include <begin_vertex>", "vec3 transformed = lWorld;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        ${decl}
        varying vec2 vLUv;
        varying float vLSeed;
        float lFlower;`,
      )
      .replace(
        "#include <map_fragment>",
        `// Card space: x -0.39..0.39, y 0..1 (the head at the top).
        vec2 p = vec2((vLUv.x - 0.5) * 0.78, vLUv.y);
        float stem = (1.0 - smoothstep(0.006, 0.013, abs(p.x + sin(p.y * 5.0 + vLSeed * 9.0) * 0.012))) * step(p.y, 0.66);
        vec2 d = p - vec2(0.0, 0.68);
        float petals = 0.0;
        float stamens = 0.0;
        for (int i = 0; i < 6; i++) {
          float th = 0.2 + float(i) * 0.54 + vLSeed * 0.4;
          vec2 dv = normalize(vec2(cos(th), sin(th) * 0.8 + 0.25));
          vec2 nv = vec2(-dv.y, dv.x);
          float along = dot(d, dv);
          float across = dot(d, nv);
          // Petals curl back at the tips.
          float curl = along * along * 9.0;
          float wdt = 0.018 * sin(clamp(along / 0.13, 0.0, 1.0) * 3.14159) + 0.002;
          petals = max(petals, step(0.0, along) * (1.0 - smoothstep(0.12, 0.135, along)) * (1.0 - smoothstep(wdt, wdt + 0.006, abs(across + curl * 0.4))));
          // Long stamens sweep up past the petals.
          vec2 sd = normalize(dv + vec2(0.0, 0.5));
          float sc = dot(d, sd);
          float sa = dot(d, vec2(-sd.y, sd.x));
          stamens = max(stamens, step(0.0, sc) * (1.0 - smoothstep(0.22, 0.24, sc)) * (1.0 - smoothstep(0.0025, 0.005, abs(sa - sc * sc * 1.8))));
        }
        lFlower = max(petals, stamens);
        if (max(lFlower, stem) < 0.5) discard;
        vec3 red = vec3(0.78, 0.04, 0.05) * (0.85 + vLSeed * 0.3);
        diffuseColor.rgb = mix(vec3(0.1, 0.12, 0.06), red, lFlower);`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        // Keep the red alive in the dark.
        totalEmissiveRadiance += diffuseColor.rgb * 0.1 * lFlower;`,
      );
  };
  material.customProgramCacheKey = () => "zen-spider-lily-2";
  return { geometry: g, material };
}

/* ------------------------------------------------------------- ember burst */

const burstAt = new Vector3();
const burstDir = new Vector3();

function EmberBurst({ count }: { count: number }) {
  const mesh = useRef<Mesh>(null);
  const geometry = useMemo(() => {
    const g = new InstancedBufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const rng = createRng(4545);
    const seeds = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) seeds.set([rng.next(), rng.next(), rng.next(), rng.next()], i * 4);
    g.setAttribute("aSeed", new InstancedBufferAttribute(seeds, 4));
    g.instanceCount = count;
    g.boundingSphere = new Sphere(new Vector3(), 1e5);
    return g;
  }, [count]);
  const material = useMemo(
    () =>
      new ShaderMaterial({
        name: "ZenEmberBurst",
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: { uOrigin: { value: new Vector3() }, uAge: { value: 100 }, uTime: shared.uTime },
        vertexShader: /* glsl */ `
          uniform vec3 uOrigin;
          uniform float uAge;
          uniform float uTime;
          attribute vec4 aSeed;
          varying vec2 vQuad;
          varying float vAlpha;
          void main() {
            vQuad = position.xy;
            float life = 1.6 + aSeed.w * 1.8;
            float t = uAge - aSeed.z * 0.25;
            if (t < 0.0 || t > life) {
              gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
              vAlpha = 0.0;
              return;
            }
            // Sparks leap from the cracks all around him and spiral up.
            float a = aSeed.x * 6.2831;
            float r = sqrt(aSeed.y) * 3.2;
            vec3 start = uOrigin + vec3(cos(a) * r, 0.05, sin(a) * r);
            float up = 0.7 + aSeed.w * 1.1;
            vec3 v = normalize(vec3(cos(a) * 0.35, up * 1.8, sin(a) * 0.35)) * (3.5 + aSeed.w * 6.0);
            vec3 p = start + v * (1.0 - exp(-t * 1.3)) / 1.3 + vec3(0.0, t * t * 0.7, 0.0);
            p.x += sin(t * 4.0 + aSeed.y * 30.0) * 0.4 * t;
            p.z += cos(t * 3.4 + aSeed.x * 30.0) * 0.4 * t;
            vAlpha = (1.0 - t / life) * (0.65 + 0.35 * sin(uTime * 20.0 + aSeed.x * 50.0));
            vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
            vec3 upv = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
            float size = 0.07 + aSeed.y * 0.08;
            // Sparks right at the lens would blow out into blobs: fade them.
            vAlpha *= smoothstep(1.2, 3.0, length(cameraPosition - p));
            vec3 wp = p + (right * position.x + upv * position.y) * size;
            gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec2 vQuad;
          varying float vAlpha;
          void main() {
            float d = length(vQuad) * 2.0;
            float a = (1.0 - smoothstep(0.2, 1.0, d)) * vAlpha;
            if (a < 0.01) discard;
            gl_FragColor = vec4(vec3(1.0, 0.45, 0.1) * 3.0 * a, a);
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
    const age = shared.uTime.value - landFx.flare;
    m.visible = age < 4;
    if (!m.visible) return;
    const u = (m.material as ShaderMaterial).uniforms;
    u.uAge.value = age;
    // Erupt from the ground around the ronin, a little ahead of him.
    if (age < 0.05) {
      pathFrame(journey.d, burstAt, burstDir);
      (u.uOrigin.value as Vector3).copy(burstAt).addScaledVector(burstDir, 1.2);
    }
  });

  return <mesh ref={mesh} geometry={geometry} material={material} frustumCulled={false} renderOrder={4} />;
}

/* ------------------------------------------------------------- the land */

const feet = new Vector3();
const ahead = new Vector3();

export default function FireLand({ tier }: LandProps) {
  const counts = COUNTS[tier.name];
  const assets = useLandAssets("fire", tier.name, ["floor"]);
  const fires = useMemo(() => placeFires(), []);
  const world = useMemo(() => {
    const ground = createGroundSlice(SEAM_Z.fire, SEAM_Z.ash, counts.spacing);
    const flames = createFlames(fires);
    const smoke = createSmoke(fires);
    const banners = createBanners(counts.banners, fires);
    const lilies = createLilies(counts.lilies);
    return { ground, groundMaterial: createRealGroundMaterial("fire"), flames, smoke, banners, lilies };
  }, [counts.spacing, counts.banners, counts.lilies, fires]);

  useEffect(
    () => () => {
      const w = world;
      w.ground.dispose();
      w.groundMaterial.dispose();
      w.flames.geometry.dispose();
      w.flames.material.dispose();
      w.smoke.geometry.dispose();
      w.smoke.material.dispose();
      w.banners.poleGeometry.dispose();
      w.banners.poleMaterial.dispose();
      w.banners.clothGeometry.dispose();
      w.banners.clothMaterial.dispose();
      w.lilies.geometry.dispose();
      w.lilies.material.dispose();
    },
    [world],
  );

  useEffect(
    () =>
      onLandAction((land) => {
        if (land !== "fire") return;
        const now = shared.uTime.value;
        if (now - landFx.flare < FLARE_COOLDOWN) return;
        landFx.flare = now;
        emitCue("flare", 1);
      }),
    [],
  );

  useEffect(
    () => () => {
      landLight.intensity = 0;
      shared.uFlare.value = 0;
    },
    [],
  );

  // The nearest fire lights the ronin and the ground around him.
  const flames = useRef(world.flames.material);
  useEffect(() => {
    flames.current = world.flames.material;
  }, [world]);
  useFrame(() => {
    const j = journey.j;
    const presence = band(j, 3.92, 4.08) * (1 - band(j, 4.95, 5.1));
    const t = shared.uTime.value;
    const flareAge = t - landFx.flare;
    const flare = flareAge >= 0 && flareAge < 3 ? Math.exp(-flareAge * 1.4) * 1.4 : 0;
    pathFrame(journey.d, feet, ahead);
    let best = fires[0];
    let bestD = Infinity;
    for (const f of fires) {
      const d2 = f.position.distanceToSquared(feet);
      if (d2 < bestD) {
        bestD = d2;
        best = f;
      }
    }
    const flicker = 0.85 + Math.sin(t * 11.3) * 0.08 + Math.sin(t * 17.9 + 1.3) * 0.06 + Math.sin(t * 5.1) * 0.05;
    landLight.position.copy(best.position).setY(best.position.y + best.size * 0.6);
    landLight.color.set("#FF6A2A");
    landLight.falloff = 0.03;
    landLight.intensity = presence * (4.2 + flare * 4) * flicker;
    flames.current.uniforms.uIntensity.value = 1 + flare * 0.8;
    shared.uFlare.value = Math.min(1, flare) * presence;
  });

  return (
    <LandRoot id="fire" near={[3.55, 5.45]} version={tier.name} assets={assets}>
      <mesh geometry={world.ground} material={world.groundMaterial} receiveShadow />
      <mesh geometry={world.banners.poleGeometry} material={world.banners.poleMaterial} castShadow />
      <mesh geometry={world.banners.clothGeometry} material={world.banners.clothMaterial} />
      <mesh geometry={world.lilies.geometry} material={world.lilies.material} />
      <mesh geometry={world.smoke.geometry} material={world.smoke.material} renderOrder={1} />
      <mesh geometry={world.flames.geometry} material={world.flames.material} renderOrder={3} />
      <EmberBurst count={counts.sparks} />
    </LandRoot>
  );
}
