import { Color, ShaderMaterial } from "three";
import { decl, light, noise } from "../../shaders/chunks";
import { makeUniforms } from "../../world";

/**
 * Stone, lacquered wood or far mountain, with snow (or ash) settled on
 * whatever faces the sky. Used for the ridge's rocks, the half-buried torii and the peaks
 * that show through when the wind clears the whiteout.
 */
export function createCappedMaterial(
  base: string,
  opts: { cap?: number; grain?: number; name?: string; capColor?: string } = {},
) {
  return new ShaderMaterial({
    name: opts.name ?? "ZenSnowCapped",
    fog: true,
    uniforms: makeUniforms({
      uBase: { value: new Color(base) },
      uCap: { value: opts.cap ?? 1 },
      uGrain: { value: opts.grain ?? 1 },
      uCapColor: { value: new Color(opts.capColor ?? "#DBE0EE") },
    }),
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      varying vec3 vN;
      #include <fog_pars_vertex>
      void main() {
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
      uniform vec3 uBase;
      uniform float uCap;
      uniform float uGrain;
      uniform vec3 uCapColor;
      varying vec3 vWorld;
      varying vec3 vN;
      #include <fog_pars_fragment>
      void main() {
        vec3 N = normalize(vN);
        vec3 V = normalize(cameraPosition - vWorld);
        float g = zNoise2(vWorld.xz * 3.0 + vWorld.y * 2.0);
        vec3 albedo = uBase * (1.0 - uGrain * 0.25 + uGrain * 0.4 * g);
        // Snow settles on what faces up, unevenly.
        float drift = zNoise2(vWorld.xz * 0.8 + vWorld.y * 0.5);
        float cap = smoothstep(0.42, 0.72, N.y + (drift - 0.5) * 0.35) * uCap;
        albedo = mix(albedo, uCapColor, cap);
        vec3 col = zenLight(albedo, N, V, vWorld, 0.35, 0.0);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
}
