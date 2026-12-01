import { Color, DoubleSide, ShaderMaterial, Vector2, Vector3 } from "three";
import { palette } from "@/content/site";
import { decl, light, noise, sway } from "./shaders/chunks";
import {
  BURST_DRAG,
  BURST_SPEED,
  BURST_SPEED_VAR,
  BURST_STAGGER,
  petalMotionGLSL,
} from "./lib/petal-motion";
import { ISLAND, RAKE_OBSTACLES, TREE_BASE, makeUniforms } from "./world";

const OUTPUT = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
`;

/* ------------------------------------------------------------------ rock */

export function createRockMaterial(opts: { vertexColors: boolean; baseColor?: string }) {
  return new ShaderMaterial({
    name: "ZenRock",
    fog: true,
    vertexColors: opts.vertexColors,
    uniforms: makeUniforms({
      uBaseColor: { value: new Color(opts.baseColor ?? "#4A3446") },
    }),
    vertexShader: /* glsl */ `
      ${decl}
      uniform vec3 uBaseColor;
      varying vec3 vColor;
      varying vec3 vWorld;
      varying vec3 vN;
      #include <fog_pars_vertex>
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        #ifdef USE_COLOR
          vColor = color;
        #else
          vColor = uBaseColor;
        #endif
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      ${decl}
      ${noise}
      ${light}
      varying vec3 vColor;
      varying vec3 vWorld;
      varying vec3 vN;
      #include <fog_pars_fragment>
      void main() {
        vec3 N = normalize(vN);
        vec3 V = normalize(cameraPosition - vWorld);
        float grain = zNoise2(vWorld.xz * 16.0 + vWorld.y * 9.0);
        vec3 albedo = vColor * (0.86 + 0.28 * grain);
        vec3 col = zenLight(albedo, N, V, vWorld, 0.35, 0.04);
        float wetLine = smoothstep(0.32, 0.0, vWorld.y) * smoothstep(-0.5, 0.0, vWorld.y);
        vec3 R = reflect(-V, N);
        col += uSunColor * pow(max(dot(R, uSunDir), 0.0), 20.0) * wetLine * 0.7;
        gl_FragColor = vec4(col, 1.0);
        ${OUTPUT}
      }
    `,
  });
}

/* ------------------------------------------------------------------ sand */

export function createSandMaterial() {
  return new ShaderMaterial({
    name: "ZenRakedSand",
    fog: true,
    uniforms: makeUniforms({
      uRake: { value: RAKE_OBSTACLES.map(([x, z, r]) => new Vector3(x, z, r)) },
      uSandColor: { value: new Color("#C9B2C3") },
      uPetalColor: { value: new Color(palette.sakura) },
    }),
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      #include <fog_pars_vertex>
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      ${decl}
      ${noise}
      ${light}
      uniform vec3 uRake[${RAKE_OBSTACLES.length}];
      uniform vec3 uSandColor;
      uniform vec3 uPetalColor;
      varying vec3 vWorld;
      #include <fog_pars_fragment>
      void main() {
        vec2 p = vWorld.xz;
        float field = 100.0;
        vec2 dir = vec2(0.0, 1.0);
        for (int i = 0; i < ${RAKE_OBSTACLES.length}; i++) {
          vec2 d = p - uRake[i].xy;
          float l = length(d);
          float f = l - uRake[i].z;
          if (f < field) {
            field = f;
            dir = d / max(l, 1e-4);
          }
        }
        // Raked rings around each object, parallel strokes elsewhere.
        float freq = 31.0;
        float ringPh = max(field, 0.0) * freq;
        vec2 lineDir = normalize(vec2(0.82, 0.57));
        float linePh = dot(p, lineDir) * freq;
        float w = smoothstep(0.42, 0.8, field);
        float ph = mix(ringPh, linePh, w);
        float aa = 1.0 - smoothstep(0.9, 2.6, fwidth(ph));
        float h = mix(cos(ringPh), cos(linePh), w);
        vec2 grad = mix(-sin(ringPh) * dir, -sin(linePh) * lineDir, w) * aa;
        vec3 N = normalize(vec3(-grad.x * 0.26, 1.0, -grad.y * 0.26));

        vec3 albedo = uSandColor * (0.84 + 0.16 * (h * 0.5 + 0.5) * aa);
        albedo *= 0.9 + 0.18 * zHash12(floor(p * 95.0));
        float ao = mix(0.5, 1.0, smoothstep(-0.03, 0.32, field));
        float edge = smoothstep(${(ISLAND.sandRadius * 0.82).toFixed(3)}, ${(ISLAND.sandRadius * 1.02).toFixed(3)}, length(p));
        ao *= 1.0 - edge * 0.35;

        // Petals that have settled on the sand.
        vec2 cell = floor(p * 5.5);
        vec2 rnd = zHash22(cell);
        vec2 c = (cell + 0.2 + 0.6 * rnd) / 5.5;
        float rot = zHash12(cell + 11.0) * 6.2831;
        vec2 q = p - c;
        q = vec2(q.x * cos(rot) - q.y * sin(rot), q.x * sin(rot) + q.y * cos(rot));
        float pr = 0.026 + 0.018 * zHash12(cell + 7.0);
        float petal = (1.0 - smoothstep(pr * 0.7, pr, length(q * vec2(1.0, 1.7)))) * step(0.5, zHash12(cell + 3.1));
        petal *= smoothstep(0.05, 0.2, field);
        albedo = mix(albedo, uPetalColor, petal);

        vec3 V = normalize(cameraPosition - vWorld);
        vec3 col = zenLight(albedo * ao, N, V, vWorld, 0.55, 0.0);
        gl_FragColor = vec4(col, 1.0);
        ${OUTPUT}
      }
    `,
  });
}

/* ------------------------------------------------------------------ bark */

export function createBarkMaterial() {
  return new ShaderMaterial({
    name: "ZenBark",
    fog: true,
    uniforms: makeUniforms({
      uDark: { value: new Color("#21101B") },
      uLight: { value: new Color("#4A2A3B") },
    }),
    vertexShader: /* glsl */ `
      ${decl}
      ${sway}
      attribute float aSway;
      attribute vec2 aBark;
      varying vec3 vWorld;
      varying vec3 vN;
      varying vec2 vBark;
      #include <fog_pars_vertex>
      void main() {
        vec3 p = position + zenSway(position, aSway);
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorld = wp.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        vBark = aBark;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      ${decl}
      ${noise}
      ${light}
      uniform vec3 uDark;
      uniform vec3 uLight;
      varying vec3 vWorld;
      varying vec3 vN;
      varying vec2 vBark;
      #include <fog_pars_fragment>
      void main() {
        float streak = zFbm2(vec2(vBark.y * 14.0, vBark.x * 2.2));
        float bands = smoothstep(0.55, 0.9, zNoise2(vec2(vBark.x * 9.0, vBark.y * 3.0)));
        vec3 albedo = mix(uDark, uLight, streak * 0.9);
        albedo = mix(albedo, uLight * 1.35, bands * 0.35);
        vec3 V = normalize(cameraPosition - vWorld);
        vec3 col = zenLight(albedo, normalize(vN), V, vWorld, 0.4, 0.08);
        gl_FragColor = vec4(col, 1.0);
        ${OUTPUT}
      }
    `,
  });
}

/* --------------------------------------------------------------- blossom */

const flowerGLSL = /* glsl */ `
// Five-petal sakura flower, notched petal tips. Returns normalised radius (<1 inside).
float sakuraFlower(vec2 p, float rot) {
  float r = length(p);
  float a = atan(p.y, p.x) + rot;
  float lobes = abs(cos(a * 2.5));
  float R = 0.5 + 0.5 * pow(lobes, 0.65);
  R -= 0.16 * smoothstep(0.93, 1.0, lobes);
  return r / R;
}
`;

export function createBlossomMaterial(alphaToCoverage: boolean) {
  return new ShaderMaterial({
    name: "ZenBlossom",
    fog: true,
    alphaToCoverage,
    side: DoubleSide,
    defines: alphaToCoverage ? { USE_A2C: "" } : {},
    uniforms: makeUniforms({
      uBloom: { value: 1 },
      uPink: { value: new Color(palette.sakura) },
      uPinkDeep: { value: new Color(palette.sakuraDeep) },
      uWhite: { value: new Color("#FFE9F1") },
      uHeart: { value: new Color("#B0124F") },
    }),
    vertexShader: /* glsl */ `
      ${decl}
      ${sway}
      uniform float uBloom;
      attribute vec3 iCenter;
      attribute vec3 iNormal;
      attribute vec4 iParams;
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vWorld;
      varying float vSeed;
      #include <fog_pars_vertex>
      void main() {
        vec3 c = iCenter + zenSway(iCenter, iParams.w);
        vec4 wp = modelMatrix * vec4(c, 1.0);
        vec4 mvPosition = viewMatrix * wp;
        float a = iParams.y + sin(uTime * 1.3 + iParams.z * 31.0) * 0.14 * iParams.w;
        float s = iParams.x * smoothstep(iParams.z * 0.6, iParams.z * 0.6 + 0.4, uBloom);
        vec2 corner = position.xy;
        vec2 rc = vec2(corner.x * cos(a) - corner.y * sin(a), corner.x * sin(a) + corner.y * cos(a));
        mvPosition.xy += rc * s;
        gl_Position = projectionMatrix * mvPosition;
        vUv = position.xy * 2.0;
        vN = normalize(mat3(modelMatrix) * iNormal);
        vWorld = wp.xyz;
        vSeed = iParams.z;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      ${decl}
      ${noise}
      ${light}
      ${flowerGLSL}
      uniform vec3 uPink;
      uniform vec3 uPinkDeep;
      uniform vec3 uWhite;
      uniform vec3 uHeart;
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vWorld;
      varying float vSeed;
      #include <fog_pars_fragment>
      void main() {
        float best = 10.0;
        for (int k = 0; k < 3; k++) {
          float fk = float(k);
          vec2 h = zHash22(vec2(vSeed * 97.0 + fk * 13.1, fk * 7.7 + 1.0));
          if (k > 0 && fract(vSeed * 7.0 + fk * 0.37) < 0.3) continue;
          vec2 c = k == 0 ? (h - 0.5) * 0.2 : (h - 0.5) * 1.0;
          float size = k == 0 ? 0.6 : 0.3 + 0.12 * h.x;
          best = min(best, sakuraFlower((vUv - c) / size, h.y * 6.2831));
        }
        float fw = fwidth(best);
        float alpha = 1.0 - smoothstep(1.0 - fw, 1.0 + fw, best);
        #ifdef USE_A2C
          if (alpha < 0.02) discard;
        #else
          if (alpha < 0.5) discard;
          alpha = 1.0;
        #endif

        vec3 base = mix(uPink, uPinkDeep, step(0.8, fract(vSeed * 13.7)) * 0.75);
        base = mix(base, uWhite, 0.3 * fract(vSeed * 5.3));
        vec3 albedo = mix(uWhite, base, smoothstep(0.12, 0.9, best));
        albedo = mix(albedo, uHeart, (1.0 - smoothstep(0.06, 0.2, best)) * 0.85);

        vec3 V = normalize(cameraPosition - vWorld);
        // Canopy normal, nudged towards the viewer so back-facing clusters stay soft.
        vec3 N = normalize(normalize(vN) + V * 0.3);
        // Backlight through petals glows pink rather than coral.
        vec3 tint = mix(uSunColor, uPink * 1.25, 0.6) * mix(vec3(1.0), albedo, 0.4);
        vec3 col = zenLightTint(albedo, N, V, vWorld, 0.75, 0.95, tint);
        col += albedo * uSkyAmbient * 0.18;
        gl_FragColor = vec4(col, alpha);
        ${OUTPUT}
      }
    `,
  });
}

/* ---------------------------------------------------------------- petals */

const petalShapeGLSL = /* glsl */ `
// A single falling petal: rounded teardrop with a notched tip.
float petalShape(vec2 p) {
  float w = mix(0.34, 1.0, smoothstep(-1.0, 0.35, p.y));
  float e = length(vec2(p.x / (0.62 * w), (p.y - 0.05) / 0.95));
  float notch = 1.0 - smoothstep(0.16, 0.24, length(p - vec2(0.0, 1.0)));
  return e + notch * 2.0;
}
`;

export function createPetalMaterial(mode: "ambient" | "burst") {
  const burst = mode === "burst";
  return new ShaderMaterial({
    name: burst ? "ZenPetalBurst" : "ZenPetalAmbient",
    fog: true,
    side: DoubleSide,
    defines: burst ? { BURST: "" } : {},
    uniforms: makeUniforms({
      uAlpha: { value: 0 },
      uPointer: { value: new Vector3(0, -100, 0) },
      uPointerForce: { value: 0 },
      uTreeXZ: { value: new Vector2(TREE_BASE.x, TREE_BASE.z) },
      uBurstTimes: { value: new Vector2(-1000, -1000) },
      uPink: { value: new Color(palette.sakura) },
      uWhite: { value: new Color("#FFE4EE") },
      uDeep: { value: new Color(palette.sakuraDeep) },
    }),
    vertexShader: /* glsl */ `
      ${decl}
      ${petalMotionGLSL}
      uniform float uAlpha;
      uniform vec3 uPointer;
      uniform float uPointerForce;
      uniform vec2 uBurstTimes;
      attribute vec3 iSpawn;
      attribute vec4 iParams; // seed, speed, phase, size
      attribute vec4 iAxis;   // xyz rotation axis, w burst slot
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vWorld;
      varying float vSeed;
      #include <fog_pars_vertex>
      void main() {
        float seed = iParams.x;
        float speed = iParams.y;
        float size = iParams.w;
        vec3 p;
        float airAge;
        float landed;
        float scale;
        float landBlend;

        #ifdef BURST
          float t0 = iAxis.w < 0.5 ? uBurstTimes.x : uBurstTimes.y;
          float age = uTime - t0 - seed * ${BURST_STAGGER.toFixed(3)};
          float life = 8.0 + seed * 4.0;
          vec3 o = normalize(vec3(iSpawn.x - uTreeXZ.x, 0.6, iSpawn.z - uTreeXZ.y));
          float v = ${BURST_SPEED.toFixed(3)} + seed * ${BURST_SPEED_VAR.toFixed(3)};
          float a = max(age, 0.0);
          float e = (1.0 - exp(-a * ${BURST_DRAG.toFixed(3)})) / ${BURST_DRAG.toFixed(3)};
          vec2 d = petalDrift(iSpawn.xz, a, seed);
          p = iSpawn + o * v * e;
          p.xz += d * 0.5;
          p.y -= speed * max(a - 0.3, 0.0);
          float floorY = petalFloor(p.xz);
          landed = step(p.y, floorY);
          p.y = max(p.y, floorY);
          airAge = a;
          scale = step(0.0, age) * (1.0 - smoothstep(life - 1.5, life, age)) * smoothstep(0.0, 0.25, age);
          landBlend = landed;
        #else
          float phase = iParams.z;
          float fall0 = (iSpawn.y - WATER_FLOOR) / speed;
          vec2 d0 = petalDrift(iSpawn.xz, fall0, seed);
          float floorY = petalFloor(iSpawn.xz + d0);
          float fallT = (iSpawn.y - floorY) / speed;
          float cycle = fallT + 5.0 + seed * 5.0;
          float age = mod(uTime + phase * cycle, cycle);
          airAge = min(age, fallT);
          landed = step(fallT, age);
          p.xz = iSpawn.xz + petalDrift(iSpawn.xz, airAge, seed);
          p.y = iSpawn.y - speed * airAge;
          // Petals on the water drift slowly away from the island.
          float onWater = step(floorY, 0.5);
          p.xz += normalize(p.xz + 1e-3) * (age - airAge) * 0.06 * onWater;
          scale = smoothstep(0.0, 0.9, age) * (1.0 - smoothstep(cycle - 2.2, cycle - 0.2, age));
          landBlend = smoothstep(fallT, fallT + 0.35, age);
        #endif

        // Pointer-driven breeze: bounded push along the wind and around the cursor.
        float windAge = min(airAge, 5.0) * (1.0 - landed);
        p.x += uWind.x * windAge * 0.6;
        p.z += uWind.y * windAge * 0.45;
        p.y += uWindStrength * windAge * 0.1;
        vec3 dp = p - uPointer;
        float push = uPointerForce * (1.0 - landed) * (1.0 - smoothstep(0.0, 1.7, length(dp)));
        p += normalize(dp + vec3(1e-4)) * push * 0.85;
        p.y = max(p.y, petalFloor(p.xz));

        float ang = airAge * (1.4 + seed * 2.6) + seed * 20.0;
        mat3 R = rotAxis(normalize(iAxis.xyz), ang);
        vec3 corner = vec3(position.xy * size * scale * uAlpha, 0.0);
        vec3 local = R * corner;
        vec3 nrm = R * vec3(0.0, 0.0, 1.0);
        float ry = seed * 6.2831;
        vec3 flatC = vec3(corner.x * cos(ry) - corner.y * sin(ry), 0.0, corner.x * sin(ry) + corner.y * cos(ry));
        local = mix(local, flatC, landBlend);
        nrm = normalize(mix(nrm, vec3(0.0, 1.0, 0.0), landBlend));

        vec4 wp = modelMatrix * vec4(p + local, 1.0);
        vWorld = wp.xyz;
        vN = nrm;
        vUv = position.xy * 2.0;
        vSeed = seed;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      ${decl}
      ${light}
      ${petalShapeGLSL}
      uniform vec3 uPink;
      uniform vec3 uWhite;
      uniform vec3 uDeep;
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vWorld;
      varying float vSeed;
      #include <fog_pars_fragment>
      void main() {
        float s = petalShape(vUv);
        if (s > 1.0) discard;
        vec3 albedo = mix(uWhite, uPink, smoothstep(-0.2, 0.9, vUv.y + 0.25 * fract(vSeed * 9.1)));
        albedo = mix(albedo, uDeep, (1.0 - smoothstep(-1.0, -0.45, vUv.y)) * 0.6);
        vec3 V = normalize(cameraPosition - vWorld);
        vec3 N = normalize(vN);
        if (!gl_FrontFacing) N = -N;
        // Thin petals: strong pink transmission and a little self-lit sheen so
        // backlit petals read as light, not as dark flecks.
        vec3 tint = mix(uSunColor, uPink * 1.3, 0.65);
        vec3 col = zenLightTint(albedo, N, V, vWorld, 0.9, 1.25, tint);
        col += albedo * (uSkyAmbient * 0.55 + 0.1);
        gl_FragColor = vec4(col, 1.0);
        ${OUTPUT}
      }
    `,
  });
}
