import { BufferAttribute, PlaneGeometry, ShaderMaterial } from "three";
import { decl, light, noise } from "../shaders/chunks";
import { JOURNEY_ORIGIN, makeUniforms } from "../world";
import { groundHeight, pathOffset } from "./path";

/**
 * The ground of the whole journey: one shader that knows every land and
 * blends them by position, so slices built by different land chunks meet
 * without a seam:
 *
 *   rain   soaked earth, a trodden mud path, puddles ringing with rain
 *   snow   rock on the steep slopes, snow above the snow line, sastrugi, glints
 *   fire   scorched earth and burnt grass, embers glowing in the cracks
 *   ash    pale ash over cracked earth
 *   arrival a beach: dry sand, wet sand, foam at the waterline
 *
 * Land weights mirror `landWeights` in path.ts (distance travelled along z).
 */

/** Every slice uses the same x extent and spacing, so neighbours share vertices. */
const WIDTH = 168;

export function createGroundSlice(zFrom: number, zTo: number, spacing: number) {
  const depth = zFrom - zTo;
  const segX = Math.round(WIDTH / spacing);
  const segZ = Math.max(1, Math.round(depth / spacing));
  const geometry = new PlaneGeometry(WIDTH, depth, segX, segZ);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, 0, (zFrom + zTo) / 2);
  const pos = geometry.attributes.position as BufferAttribute;
  const offsets = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, groundHeight(x, z));
    offsets[i] = pathOffset(x, z);
  }
  geometry.setAttribute("aPath", new BufferAttribute(offsets, 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

const Z0 = JOURNEY_ORIGIN.z.toFixed(1);

export function createGroundMaterial() {
  return new ShaderMaterial({
    name: "ZenJourneyGround",
    fog: true,
    uniforms: makeUniforms({}),
    vertexShader: /* glsl */ `
      attribute float aPath;
      varying vec3 vWorld;
      varying vec3 vN;
      varying float vPath;
      #include <fog_pars_vertex>
      void main() {
        vPath = aPath;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      ${decl}
      ${noise}
      ${light}
      varying vec3 vWorld;
      varying vec3 vN;
      varying float vPath;
      #include <fog_pars_fragment>

      float sstep(float t) { t = clamp(t, 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }

      // Cellular noise: distance to the nearest cell edge (for cracked earth).
      float cracks(vec2 p) {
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

      void main() {
        vec3 N = normalize(vN);
        vec3 V = normalize(cameraPosition - vWorld);
        vec2 p = vWorld.xz;
        float u = ${Z0} - vWorld.z;
        float n = zFbm2(p * 0.35);
        float fine = zNoise2(p * 3.1);

        float wSnow = sstep((u - 50.0) / 12.0) * (1.0 - sstep((u - 108.0) / 12.0));
        float wFire = sstep((u - 108.0) / 12.0) * (1.0 - sstep((u - 164.0) / 12.0));
        float wArr = sstep((u - 220.0) / 10.0);
        float wAsh = sstep((u - 164.0) / 12.0) * (1.0 - wArr);
        float wRain = max(0.0, 1.0 - wSnow - wFire - wAsh - wArr);
        float tread = 1.0 - smoothstep(0.85, 2.0, vPath + (fine - 0.5) * 0.7);

        // Rain: dark earth, drifts of fallen bamboo leaves, a trodden mud path.
        vec3 earth = mix(vec3(0.07, 0.066, 0.062), vec3(0.12, 0.112, 0.1), n);
        float litter = smoothstep(0.52, 0.78, zNoise2(p * 0.9)) * smoothstep(1.8, 4.5, vPath);
        earth = mix(earth, vec3(0.1, 0.105, 0.08) * (0.8 + 0.4 * fine), litter);
        float ruts = smoothstep(0.75, 1.0, sin(vPath * 9.0 + n * 3.0)) * tread;
        vec3 mud = vec3(0.155, 0.142, 0.128) * (0.85 + 0.3 * fine) * (1.0 - ruts * 0.25);
        vec3 rainAlb = mix(earth, mud, tread) * (1.0 - uWet * 0.25);

        // Snow land: grey rock, snow above the snow line and on gentle slopes.
        vec3 rock = vec3(0.15, 0.15, 0.16) * (0.75 + 0.45 * n) * (0.85 + 0.3 * fine);
        float dust = sstep((u - 50.0) / 16.0) * smoothstep(0.35, 0.7, zNoise2(p * 0.6));
        float deep = smoothstep(4.5, 7.5, vWorld.y);
        float slope = smoothstep(0.62, 0.8, N.y);
        float snowCover = clamp(max(dust * 0.8, deep), 0.0, 1.0) * slope * (1.0 - sstep((u - 110.0) / 10.0));
        float sastrugi = zNoise2(vec2(p.x * 0.45 + p.y * 0.2, p.y * 2.6));
        vec3 snow = vec3(0.86, 0.88, 0.93) * (0.9 + 0.1 * sastrugi);
        snow = mix(snow, vec3(0.62, 0.64, 0.7), tread * 0.45);
        vec3 snowAlb = mix(rock, snow, snowCover);

        // Fire: scorched earth, burnt grass, a dirt track.
        float grass = smoothstep(0.45, 0.7, zFbm2(p * 0.5 + 9.0)) * smoothstep(1.5, 4.0, vPath);
        vec3 scorched = mix(vec3(0.05, 0.045, 0.04), vec3(0.09, 0.085, 0.06), grass) * (0.85 + 0.3 * fine);
        vec3 fireAlb = mix(scorched, vec3(0.12, 0.1, 0.085), tread * 0.8);

        // Ash: pale dust over cracked earth.
        float crack = 1.0 - smoothstep(0.0, 0.06, cracks(p * 0.55 + n * 0.6));
        vec3 ashCol = vec3(0.47, 0.46, 0.44) * (0.82 + 0.25 * n) * (0.94 + 0.1 * fine);
        ashCol *= 1.0 - crack * 0.55 * (1.0 - tread);
        vec3 ashAlb = mix(ashCol, ashCol * 0.82, tread);

        // Arrival: a beach. Dry sand above, darker wet sand toward the water,
        // the ripple marks the tide leaves.
        float wetSand = 1.0 - smoothstep(0.05, 0.5, vWorld.y);
        float tideMarks = 0.5 + 0.5 * sin(p.y * 3.2 + zNoise2(p * 0.7) * 4.0);
        vec3 sand = mix(vec3(0.6, 0.54, 0.48), vec3(0.3, 0.26, 0.25), wetSand) * (0.9 + 0.12 * tideMarks * wetSand + 0.1 * fine);
        vec3 arrAlb = mix(sand, sand * 0.88, tread * (1.0 - wetSand));

        vec3 albedo = rainAlb * wRain + snowAlb * wSnow + fireAlb * wFire + ashAlb * wAsh + arrAlb * wArr;
        vec3 col = zenLight(albedo, N, V, vWorld, 0.3, 0.0);

        // Rain: everything glints toward the sky and the lightning; puddles ring.
        vec3 R = reflect(-V, N);
        vec3 skyCol = mix(uSkyHorizon, uSkyZenith, clamp(R.y * 1.4, 0.0, 1.0));
        skyCol += vec3(0.78, 0.8, 1.0) * uFlash * 0.9;
        float fres = 0.04 + 0.96 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        col = mix(col, skyCol, fres * uWet * 0.5 * wRain);
        float puddle = smoothstep(0.64, 0.71, zFbm2(p * 0.42 + 3.7)) * (0.2 + 0.8 * tread) * wRain;
        vec2 g = p * 3.4;
        vec2 cell = floor(g);
        vec2 f = fract(g) - 0.5;
        float h = zHash12(cell);
        float tt = fract(uTime * 1.6 + h);
        vec2 c = (zHash22(cell) - 0.5) * 0.4;
        float ring = exp(-pow((length(f - c) - tt * 0.38) * 34.0, 2.0)) * (1.0 - tt) * step(0.45, h);
        float near = 1.0 - smoothstep(6.0, 18.0, length(cameraPosition - vWorld));
        col = mix(col, skyCol * 0.46 + ring * 0.07 * near, puddle * uWet * 0.85);

        // Snow: a few cold glints.
        float glint = step(0.995, zHash12(floor(p * 14.0))) * snowCover * wSnow;
        col += vec3(0.9, 0.92, 1.0) * glint * 0.5 * near;

        // Fire: embers breathing in the cracks of the scorched ground.
        float emberLine = 1.0 - smoothstep(0.0, 0.035, cracks(p * 0.9 + 3.0));
        float emberPatch = smoothstep(0.55, 0.8, zFbm2(p * 0.18 + uTime * 0.02));
        float breathe = 0.55 + 0.45 * sin(uTime * 2.3 + p.x * 0.7 + p.y * 0.5);
        float stirred = uFlare * (1.0 - smoothstep(2.0, 9.0, length(cameraPosition.xz - p) - 2.0));
        col += vec3(1.0, 0.32, 0.07) * emberLine * (emberPatch + stirred) * breathe * wFire * (0.9 + 2.6 * uFlare) * (1.0 - tread * (1.0 - uFlare));

        // The waterline: a thin, moving lace of foam on the wet sand.
        float wave = sin(uTime * 0.7 + p.x * 0.25) * 0.035 + sin(uTime * 1.3 + p.x * 0.7) * 0.015;
        float foam = (1.0 - smoothstep(0.0, 0.07, abs(vWorld.y - 0.04 - wave))) * smoothstep(0.35, 0.65, zNoise2(p * 2.5 + uTime * 0.2));
        col = mix(col, vec3(0.92, 0.9, 0.92) * (0.6 + uSkyAmbient * 0.5), foam * wArr * 0.85);

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
}
