import { MeshStandardMaterial, type IUniform, type Texture } from "three";
import type { LandId } from "@/lib/journey";
import { decl, noise } from "../shaders/chunks";
import { JOURNEY_ORIGIN, shared } from "../world";
import { PLACEHOLDER, type TextureSet } from "./assets";

/**
 * The lands' ground as a physically based material: three's standard
 * lighting (image-based light from the land's sky, the key light's soft
 * shadows, the hemisphere) over photo-scanned CC0 texture sets, extended
 * in onBeforeCompile with what the journey needs:
 *
 *   rain  forest mud and litter, a churned path, puddles that mirror the
 *         sky and ring with rain
 *   snow  snow over broken rock (rock where it is too steep to hold), a
 *         trodden track, glints
 *   fire  burnt ground and grass, embers breathing in the crevices
 *   ash   cracked dry earth under drifts of pale ash, a fine-cracked path
 *
 * Every land is blended by position with the same land weights as path.ts,
 * so slices meet without a seam. A slice compiles its own land in full and
 * its neighbours from their main texture set only (keeping each program
 * within the texture units every GPU has).
 *
 * Texture sets live in shared uniforms: a land binds its sets when they
 * have loaded and releases them when it unloads (stand-ins meanwhile).
 */

type SetUniforms = { alb: IUniform<Texture>; nor: IUniform<Texture>; arm: IUniform<Texture> };

function setUniforms(): SetUniforms {
  return { alb: { value: PLACEHOLDER.alb }, nor: { value: PLACEHOLDER.nor }, arm: { value: PLACEHOLDER.arm } };
}

/** The texture sets bound to the ground (and the lands' props), by land and slot. */
export const groundSets = {
  rain: { floor: setUniforms(), path: setUniforms() },
  snow: { floor: setUniforms(), rock: setUniforms() },
  fire: { floor: setUniforms() },
  ash: { floor: setUniforms(), path: setUniforms(), bark: setUniforms() },
};

export function bindGroundSet(target: SetUniforms, set: TextureSet | null) {
  const s = set ?? PLACEHOLDER;
  target.alb.value = s.alb;
  target.nor.value = s.nor;
  target.arm.value = s.arm;
}

type GroundLand = Exclude<LandId, "arrival">;

/** What each land's slice compiles: 2 = in full, 1 = its main set only. */
const COMPILE: Record<GroundLand, Partial<Record<GroundLand | "sand", 1 | 2>>> = {
  rain: { rain: 2, snow: 1 },
  snow: { rain: 1, snow: 2, fire: 1 },
  fire: { snow: 1, fire: 2, ash: 1 },
  ash: { fire: 1, ash: 2, sand: 1 },
};

const Z0 = JOURNEY_ORIGIN.z.toFixed(1);

/** Shared GLSL: texture sampling helpers and the per-pixel surface record. */
export const surfaceHelpers = /* glsl */ `
  const vec3 G_LUMA = vec3(0.2126, 0.7152, 0.0722);
  float gStep(float t) { t = clamp(t, 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
  vec2 gRot(vec2 p, float a) { float c = cos(a); float s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }

  // One texture set, looked up twice (the second rotated and rescaled) and
  // blended by a slow noise, so the tile never repeats visibly. Albedo comes
  // back as luminance: the lands are black and white, and only deliberate
  // reds may survive the grade.
  void gSample(sampler2D A, sampler2D N, sampler2D R, vec2 p, float scale, out vec3 alb, out vec3 nor, out vec3 arm) {
    const float ANG = 1.1;
    vec2 uv1 = p / scale;
    vec2 uv2 = gRot(p, ANG) / (scale * 1.37) + vec2(0.37, 0.71);
    float m = smoothstep(0.3, 0.7, zNoise2(p * 0.07 + 17.0));
    alb = vec3(dot(mix(texture2D(A, uv1).rgb, texture2D(A, uv2).rgb, m), G_LUMA));
    vec3 n1 = texture2D(N, uv1).xyz * 2.0 - 1.0;
    vec3 n2 = texture2D(N, uv2).xyz * 2.0 - 1.0;
    n2.xy = gRot(n2.xy, -ANG);
    nor = normalize(mix(n1, n2, m));
    arm = mix(texture2D(R, uv1).rgb, texture2D(R, uv2).rgb, m);
  }

  // Tangent-space normal (planar xz mapping) to world space on a slope.
  vec3 gToWorld(vec3 n, vec3 N) {
    vec3 T = normalize(vec3(1.0, 0.0, 0.0) - N * N.x);
    vec3 B = normalize(vec3(0.0, 0.0, 1.0) - N * N.z);
    return normalize(T * n.x + B * n.y + N * n.z);
  }

  // Triplanar lookup for steep faces (rock walls, boulders): three planar
  // projections blended by the normal, each with its own tangent frame.
  void gTriplanar(sampler2D A, sampler2D N, sampler2D R, vec3 P, vec3 Nw, float scale, out vec3 alb, out vec3 nW, out vec3 arm) {
    vec3 w = pow(abs(Nw), vec3(4.0));
    w /= (w.x + w.y + w.z);
    vec2 ux = P.zy / scale;
    vec2 uy = P.xz / scale;
    vec2 uz = P.xy / scale;
    alb = vec3(dot(texture2D(A, ux).rgb * w.x + texture2D(A, uy).rgb * w.y + texture2D(A, uz).rgb * w.z, G_LUMA));
    arm = texture2D(R, ux).rgb * w.x + texture2D(R, uy).rgb * w.y + texture2D(R, uz).rgb * w.z;
    // Whiteout blend (after Ben Golus): each plane's tangent normal is
    // combined with the surface normal swizzled into its frame.
    vec3 tx = texture2D(N, ux).xyz * 2.0 - 1.0;
    vec3 ty = texture2D(N, uy).xyz * 2.0 - 1.0;
    vec3 tz = texture2D(N, uz).xyz * 2.0 - 1.0;
    tx = vec3(tx.xy + Nw.zy, abs(tx.z) * Nw.x);
    ty = vec3(ty.xy + Nw.xz, abs(ty.z) * Nw.y);
    tz = vec3(tz.xy + Nw.xy, abs(tz.z) * Nw.z);
    nW = normalize(tx.zyx * w.x + ty.xzy * w.y + tz.xyz * w.z);
  }

  struct GSurf { vec3 alb; vec3 nW; float rough; float ao; vec3 emis; float spec; };
`;

/** The per-land surfaces (the defines choose what a slice compiles). */
const landSurfaces = /* glsl */ `
  #if G_RAIN > 0
    uniform sampler2D uRainFloorAlb;
    uniform sampler2D uRainFloorNor;
    uniform sampler2D uRainFloorArm;
    #if G_RAIN > 1
      uniform sampler2D uRainPathAlb;
      uniform sampler2D uRainPathNor;
      uniform sampler2D uRainPathArm;

      // Rain on standing water: expanding rings; returns the surface slope.
      vec2 gRings(vec2 p) {
        vec2 slope = vec2(0.0);
        for (int k = 0; k < 2; k++) {
          vec2 g = p * (k == 0 ? 2.6 : 3.9) + float(k) * 7.3;
          vec2 cell = floor(g);
          vec2 f = fract(g) - 0.5;
          float h = zHash12(cell + float(k) * 13.0);
          float tt = fract(uTime * (1.3 + h * 0.6) + h);
          vec2 c = (zHash22(cell) - 0.5) * 0.5;
          vec2 d = f - c;
          float r = length(d) + 1e-4;
          float x = (r - tt * 0.42) * 30.0;
          float ring = exp(-x * x) * (1.0 - tt);
          slope += (d / r) * (-2.0 * x) * ring * 0.09;
        }
        return slope;
      }
    #endif

    GSurf rainSurface(vec2 p, vec3 N, float tread, float macro, float camDist) {
      GSurf s;
      vec3 fa, fn, fr;
      gSample(uRainFloorAlb, uRainFloorNor, uRainFloorArm, p, 3.2, fa, fn, fr);
      vec3 alb = fa;
      vec3 nT = fn;
      vec3 arm = fr;
      #if G_RAIN > 1
        vec3 pa, pnor, pr;
        gSample(uRainPathAlb, uRainPathNor, uRainPathArm, p, 2.6, pa, pnor, pr);
        alb = mix(alb, pa, tread);
        nT = normalize(mix(nT, pnor, tread));
        arm = mix(arm, pr, tread);
      #endif
      alb *= 0.78 + 0.44 * macro;
      nT = normalize(mix(nT, vec3(0.0, 0.0, 1.0), smoothstep(25.0, 70.0, camDist) * 0.7));
      // Soaked: darker and glossier, most of all in the hollows the AO marks.
      float soak = uWet * (0.55 + 0.45 * (1.0 - arm.r));
      alb *= mix(1.0, 0.66, soak);
      s.rough = mix(arm.g, arm.g * 0.42, soak);
      s.nW = gToWorld(nT, N);
      s.ao = arm.r;
      s.spec = 1.0;
      #if G_RAIN > 1
        // Puddles in the ruts of the path and the odd hollow, mirroring the
        // sky (dimmed: muddy water), soft-edged where the mud is merely soaked.
        float pudN = zFbm2(p * 0.55 + 3.7) + tread * 0.14 - (1.0 - arm.r) * 0.35 - (1.0 - tread) * 0.1;
        float puddle = smoothstep(0.66, 0.72, pudN) * uWet;
        alb *= 1.0 - smoothstep(0.58, 0.68, pudN) * 0.35 * uWet;
        vec2 ringSlope = gRings(p) * (1.0 - smoothstep(8.0, 22.0, camDist));
        vec3 Np = normalize(vec3(-ringSlope.x, 1.0, -ringSlope.y));
        s.nW = normalize(mix(s.nW, Np, puddle));
        alb = mix(alb, alb * 0.28, puddle);
        s.rough = mix(s.rough, 0.035, puddle);
        s.ao = mix(s.ao, 1.0, puddle);
        s.spec = mix(1.0, 0.55, puddle);
      #endif
      s.alb = alb;
      s.emis = vec3(0.0);
      return s;
    }
  #endif

  #if G_SNOW > 0
    uniform sampler2D uSnowFloorAlb;
    uniform sampler2D uSnowFloorNor;
    uniform sampler2D uSnowFloorArm;
    #if G_SNOW > 1
      uniform sampler2D uSnowRockAlb;
      uniform sampler2D uSnowRockNor;
      uniform sampler2D uSnowRockArm;
    #endif

    GSurf snowSurface(vec2 p, vec3 N, float tread, float macro, float camDist, float u) {
      GSurf s;
      vec3 sa, sn, sr;
      gSample(uSnowFloorAlb, uSnowFloorNor, uSnowFloorArm, p, 3.0, sa, sn, sr);
      // Wind-packed snow: bright, the scan's relief softened with distance.
      sn = normalize(mix(sn, vec3(0.0, 0.0, 1.0), 0.25 + smoothstep(20.0, 60.0, camDist) * 0.6));
      // The trodden track: packed down, smoother and a little greyer.
      sn = normalize(mix(sn, vec3(0.0, 0.0, 1.0), tread * 0.5));
      vec3 snowAlb = sa * (0.92 + 0.12 * macro) * (1.0 - tread * 0.14);
      vec3 snowN = gToWorld(sn, N);
      float snowRough = mix(sr.g, 0.6, tread * 0.5);
      s.alb = snowAlb;
      s.nW = snowN;
      s.rough = snowRough;
      s.ao = sr.r;
      #if G_SNOW > 1
        // Rock where the ridge is too steep to hold snow; drifts above the
        // snow line and wherever it is gentle; tongues of snow by noise.
        vec3 ra, rnW, rr;
        gTriplanar(uSnowRockAlb, uSnowRockNor, uSnowRockArm, vGWorld, N, 4.0, ra, rnW, rr);
        float dust = gStep((u - 50.0) / 16.0) * smoothstep(0.35, 0.7, zNoise2(p * 0.6));
        float deep = smoothstep(4.5, 7.5, vGWorld.y);
        float slope = smoothstep(0.55, 0.78, N.y + (zNoise2(p * 0.9) - 0.5) * 0.18);
        float cover = clamp(max(dust * 0.85, deep), 0.0, 1.0) * slope;
        cover = max(cover, tread * slope);
        s.alb = mix(ra * 0.85, snowAlb, cover);
        s.nW = normalize(mix(rnW, snowN, cover));
        s.rough = mix(rr.g, snowRough, cover);
        s.ao = mix(rr.r, sr.r, cover);
        // A few cold glints in the snow nearby.
        float glint = step(0.995, zHash12(floor(p * 14.0))) * cover * (1.0 - smoothstep(4.0, 14.0, camDist));
        s.emis = vec3(0.9, 0.92, 1.0) * glint * 0.6;
      #else
        s.emis = vec3(0.0);
      #endif
      s.spec = 1.0;
      return s;
    }
  #endif

  #if G_FIRE > 0
    uniform sampler2D uFireFloorAlb;
    uniform sampler2D uFireFloorNor;
    uniform sampler2D uFireFloorArm;

    // Cellular noise: distance to the nearest cell edge (the cracks embers glow in).
    float gCracks(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      float d1 = 8.0;
      float d2 = 8.0;
      for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
          vec2 g = vec2(float(x), float(y));
          vec2 o = zHash22(i + g);
          float d = length(g + o - f);
          if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
        }
      }
      return d2 - d1;
    }

    GSurf fireSurface(vec2 p, vec3 N, float tread, float macro, float camDist) {
      GSurf s;
      vec3 fa, fn, fr;
      gSample(uFireFloorAlb, uFireFloorNor, uFireFloorArm, p, 3.0, fa, fn, fr);
      // Burnt black; the trodden track is beaten flat and a shade lighter.
      vec3 alb = fa * 0.75 * (0.8 + 0.4 * macro);
      fn = normalize(mix(fn, vec3(0.0, 0.0, 1.0), tread * 0.5 + smoothstep(20.0, 60.0, camDist) * 0.6));
      alb = mix(alb, alb * 1.35 + 0.01, tread * 0.6);
      s.alb = alb;
      s.nW = gToWorld(fn, N);
      s.rough = mix(fr.g, 0.75, tread * 0.4);
      s.ao = fr.r;
      s.spec = 1.0;
      s.emis = vec3(0.0);
      #if G_FIRE > 1
        // Embers breathing in the crevices of the burnt ground, flaring when stirred.
        float crevice = 1.0 - smoothstep(0.02, 0.1, dot(fa, G_LUMA)) ;
        float emberLine = 1.0 - smoothstep(0.0, 0.04, gCracks(p * 0.9 + 3.0));
        float emberPatch = smoothstep(0.55, 0.8, zFbm2(p * 0.18 + uTime * 0.02));
        float breathe = 0.55 + 0.45 * sin(uTime * 2.3 + p.x * 0.7 + p.y * 0.5);
        float stirred = uFlare * (1.0 - smoothstep(2.0, 9.0, length(cameraPosition.xz - p) - 2.0));
        float glow = max(emberLine, crevice * 0.6) * (emberPatch + stirred) * breathe * (0.9 + 2.6 * uFlare);
        s.emis = vec3(1.0, 0.3, 0.06) * glow * (1.0 - tread * (1.0 - uFlare)) * 1.4;
      #endif
      return s;
    }
  #endif

  #if G_ASH > 0
    uniform sampler2D uAshFloorAlb;
    uniform sampler2D uAshFloorNor;
    uniform sampler2D uAshFloorArm;
    #if G_ASH > 1
      uniform sampler2D uAshPathAlb;
      uniform sampler2D uAshPathNor;
      uniform sampler2D uAshPathArm;
    #endif

    GSurf ashSurface(vec2 p, vec3 N, float tread, float macro, float camDist) {
      GSurf s;
      vec3 aa, an, ar;
      gSample(uAshFloorAlb, uAshFloorNor, uAshFloorArm, p, 4.5, aa, an, ar);
      #if G_ASH > 1
        vec3 pa, pn, pr;
        gSample(uAshPathAlb, uAshPathNor, uAshPathArm, p, 2.5, pa, pn, pr);
        aa = mix(aa, pa, tread);
        an = normalize(mix(an, pn, tread));
        ar = mix(ar, pr, tread);
      #endif
      // Pale ash settles in drifts over the cracked earth and softens it.
      float drift = smoothstep(0.35, 0.75, zFbm2(p * 0.12 + 5.0)) * (1.0 - tread * 0.6);
      vec3 alb = mix(aa * 0.9, vec3(0.62), drift * 0.55) * (0.86 + 0.22 * macro);
      an = normalize(mix(an, vec3(0.0, 0.0, 1.0), drift * 0.55 + smoothstep(20.0, 70.0, camDist) * 0.6));
      s.alb = alb;
      s.nW = gToWorld(an, N);
      s.rough = mix(ar.g, 0.95, drift);
      s.ao = mix(ar.r, 1.0, drift * 0.5);
      s.spec = 1.0;
      s.emis = vec3(0.0);
      return s;
    }
  #endif

  #if G_SAND > 0
    // Where the plain meets the coast: grey sand (the beach beyond is the island's).
    GSurf sandSurface(vec2 p, vec3 N, float fine) {
      GSurf s;
      s.alb = vec3(0.5) * (0.9 + 0.1 * fine);
      s.nW = N;
      s.rough = 0.9;
      s.ao = 1.0;
      s.spec = 1.0;
      s.emis = vec3(0.0);
      return s;
    }
  #endif
`;

const pars = /* glsl */ `
  ${decl}
  ${noise}
  varying vec3 vGWorld;
  varying vec3 vGNormal;
  varying float vGPath;
  ${surfaceHelpers}
  ${landSurfaces}

  vec3 gAlb;
  vec3 gNorW;
  float gRough;
  float gAO;
  float gSpec;
  vec3 gEmis;

  void gAdd(GSurf s, float w) {
    gAlb += s.alb * w;
    gNorW += s.nW * w;
    gRough += s.rough * w;
    gAO += s.ao * w;
    gSpec += s.spec * w;
    gEmis += s.emis * w;
  }

  void groundSurface() {
    vec3 N = normalize(vGNormal);
    vec2 p = vGWorld.xz;
    float u = ${Z0} - vGWorld.z;
    float camDist = length(cameraPosition - vGWorld);
    float macro = zFbm2(p * 0.045);
    float fine = zNoise2(p * 3.1);
    float tread = 1.0 - smoothstep(0.9, 2.3, vGPath + (fine - 0.5) * 0.9);

    // Land weights, as path.ts.
    float wSnow = gStep((u - 50.0) / 12.0) * (1.0 - gStep((u - 108.0) / 12.0));
    float wFire = gStep((u - 108.0) / 12.0) * (1.0 - gStep((u - 164.0) / 12.0));
    float wArr = gStep((u - 220.0) / 10.0);
    float wAsh = gStep((u - 164.0) / 12.0) * (1.0 - wArr);
    float wRain = max(0.0, 1.0 - wSnow - wFire - wAsh - wArr);

    gAlb = vec3(0.0);
    gNorW = vec3(0.0);
    gRough = 0.0;
    gAO = 0.0;
    gSpec = 0.0;
    gEmis = vec3(0.0);
    float total = 0.0;
    #if G_RAIN > 0
      if (wRain > 0.002) { gAdd(rainSurface(p, N, tread, macro, camDist), wRain); total += wRain; }
    #endif
    #if G_SNOW > 0
      if (wSnow > 0.002) { gAdd(snowSurface(p, N, tread, macro, camDist, u), wSnow); total += wSnow; }
    #endif
    #if G_FIRE > 0
      if (wFire > 0.002) { gAdd(fireSurface(p, N, tread, macro, camDist), wFire); total += wFire; }
    #endif
    #if G_ASH > 0
      if (wAsh > 0.002) { gAdd(ashSurface(p, N, tread, macro, camDist), wAsh); total += wAsh; }
    #endif
    #if G_SAND > 0
      if (wArr > 0.002) { gAdd(sandSurface(p, N, fine), wArr); total += wArr; }
    #endif
    float inv = 1.0 / max(total, 1e-4);
    gAlb *= inv;
    gNorW = normalize(gNorW + N * 1e-4);
    gRough *= inv;
    gAO *= inv;
    gSpec *= inv;
    gEmis *= inv;
  }
`;

function uniformName(land: string, slot: string, kind: string) {
  const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
  return `u${cap(land)}${cap(slot)}${cap(kind)}`;
}

/** The physically based ground for one land's slice. Slices must carry `aPath` (createGroundSlice). */
export function createRealGroundMaterial(land: GroundLand) {
  const compile = COMPILE[land];
  const material = new MeshStandardMaterial({ name: `ZenRealGround-${land}`, roughness: 1, metalness: 0 });
  const defines: Record<string, string> = {
    G_RAIN: String(compile.rain ?? 0),
    G_SNOW: String(compile.snow ?? 0),
    G_FIRE: String(compile.fire ?? 0),
    G_ASH: String(compile.ash ?? 0),
    G_SAND: String(compile.sand ?? 0),
  };
  Object.assign(material.defines ??= {}, defines);
  material.onBeforeCompile = (shader) => {
    const textures: Record<string, IUniform<Texture>> = {};
    for (const [id, level] of Object.entries(compile)) {
      if (id === "sand" || !level) continue;
      const sets = groundSets[id as GroundLand] as Record<string, SetUniforms>;
      const slots = level > 1 ? Object.keys(sets).filter((s) => s !== "bark") : ["floor"];
      for (const slot of slots) {
        for (const kind of ["alb", "nor", "arm"] as const) textures[uniformName(id, slot, kind)] = sets[slot][kind];
      }
    }
    Object.assign(shader.uniforms, shared, textures);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute float aPath;
        varying vec3 vGWorld;
        varying vec3 vGNormal;
        varying float vGPath;`,
      )
      .replace(
        "#include <fog_vertex>",
        `vec4 gWorldPos = modelMatrix * vec4(transformed, 1.0);
        vGWorld = gWorldPos.xyz;
        vGNormal = normalize(mat3(modelMatrix) * objectNormal);
        vGPath = aPath;
        #include <fog_vertex>`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${pars}`)
      .replace("#include <map_fragment>", "groundSurface();\ndiffuseColor.rgb = gAlb;")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = gRough;")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = 0.0;")
      .replace("#include <normal_fragment_maps>", "normal = normalize((viewMatrix * vec4(gNorW, 0.0)).xyz);")
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += gEmis;")
      .replace(
        "#include <aomap_fragment>",
        `reflectedLight.indirectDiffuse *= gAO;
        reflectedLight.indirectSpecular *= mix(1.0, gAO, 0.8) * gSpec;`,
      );
  };
  material.customProgramCacheKey = () => `zen-real-ground-2-${land}`;
  return material;
}
