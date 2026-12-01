import { Color, DoubleSide, FrontSide, MeshPhysicalMaterial, Vector2 } from "three";
import { palette } from "@/content/site";
import { decl, noise } from "../shaders/chunks";
import { shared } from "../world";

/**
 * The ronin's materials, physically lit (the lands' key light, sky light and
 * image-based light; the dawn light on the island): ink cloth with a soft
 * sheen that sways with his stride and the wind and darkens in the rain,
 * woven straw for the kasa, the torii-red sash, black lacquer for the saya
 * and steel for the blade. Gait and weather uniforms are shared by
 * reference across all of them.
 */

export const roninUniforms = {
  /** Walk cycle phase (cycles). */
  uPhase: { value: 0 },
  /** 0 = standing, 1 = walking. */
  uWalk: { value: 0 },
  /** Wind in his own frame (x right, y back). */
  uWindLocal: { value: new Vector2() },
};

export type RoninMaterialKind = "cloth" | "solid" | "straw" | "red" | "lacquer" | "steel";

type Look = { color: string; roughness: number; metalness?: number; sheen?: number; clearcoat?: number };
const LOOK: Record<RoninMaterialKind, Look> = {
  cloth: { color: "#1c1a20", roughness: 0.92, sheen: 0.55 },
  solid: { color: "#29252E", roughness: 0.88, sheen: 0.4 },
  straw: { color: "#A08E6E", roughness: 0.78 },
  red: { color: palette.torii, roughness: 0.72, sheen: 0.5 },
  lacquer: { color: "#121015", roughness: 0.32, clearcoat: 1 },
  steel: { color: "#B8BCC6", roughness: 0.22, metalness: 1 },
};

export function createRoninMaterial(kind: RoninMaterialKind, opts: { sway?: number } = {}) {
  const sway = opts.sway ?? (kind === "cloth" || kind === "red" ? 1 : 0);
  const look = LOOK[kind];
  const material = new MeshPhysicalMaterial({
    name: `ZenRonin-${kind}`,
    color: new Color(look.color),
    roughness: look.roughness,
    metalness: look.metalness ?? 0,
    sheen: look.sheen ?? 0,
    sheenRoughness: 0.7,
    sheenColor: new Color(0.55, 0.55, 0.6),
    clearcoat: look.clearcoat ?? 0,
    clearcoatRoughness: 0.2,
    side: kind === "straw" || kind === "cloth" || kind === "red" ? DoubleSide : FrontSide,
  });
  const fabric = kind === "cloth" || kind === "solid" || kind === "red";
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, roninUniforms, { uSway: { value: sway } });
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        ${decl}
        uniform float uPhase;
        uniform float uWalk;
        uniform vec2 uWindLocal;
        uniform float uSway;
        varying vec2 vRUv;
        varying vec3 vRLocal;`,
      )
      .replace(
        "#include <begin_vertex>",
        `vec3 transformed = vec3(position);
        vRUv = uv;
        vRLocal = position;
        // Cloth: the free end (uv.y = 0 at the hem) trails behind and ripples.
        float rw = (1.0 - uv.y) * uSway;
        float rw2 = rw * rw;
        float rFlutter = 0.5 + uWalk + uWindStrength * 0.8 + length(uWindLocal) * 0.6;
        transformed.z += rw2 * (0.05 + 0.16 * uWalk + uWindLocal.y * 0.22);
        transformed.x += rw2 * uWindLocal.x * 0.24;
        transformed.x += rw * sin(uTime * 3.4 + position.y * 7.0 + position.z * 5.0) * 0.018 * rFlutter;
        transformed.z += rw * sin(uTime * 2.6 + position.x * 9.0 + 1.3) * 0.02 * rFlutter;
        transformed.y += rw * 0.018 * sin(uPhase * 12.566) * uWalk;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        ${decl}
        ${noise}
        uniform float uSway;
        varying vec2 vRUv;
        varying vec3 vRLocal;`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        ${
          kind === "straw"
            ? `// Woven kasa: radial reeds and concentric binding.
        float rAng = atan(vRLocal.z, vRLocal.x);
        float reeds = 0.5 + 0.5 * sin(rAng * 90.0);
        float rings = smoothstep(0.85, 1.0, sin(length(vRLocal.xz) * 70.0));
        diffuseColor.rgb *= 0.74 + 0.3 * reeds - rings * 0.2;`
            : `float weave = zNoise2(vRUv * vec2(80.0, 140.0)) * 0.6 + zNoise2(vRUv * vec2(260.0, 420.0)) * 0.4;
        diffuseColor.rgb *= 0.84 + 0.26 * weave;`
        }
        // Tattered hem on the cloak.
        if (uSway > 0.5) {
          float tear = zNoise2(vec2(vRUv.x * 26.0, 3.0)) * 0.08 + zNoise2(vec2(vRUv.x * 70.0, 9.0)) * 0.035;
          if (vRUv.y < tear) discard;
        }
        ${fabric || kind === "straw" ? "diffuseColor.rgb *= 1.0 - uWet * 0.3;" : ""}`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        ${fabric || kind === "straw" ? "roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.6, uWet);" : ""}`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        ${
          kind === "red"
            ? `// The one steady colour in the drained lands: it never sinks into the dark.
        totalEmissiveRadiance += diffuseColor.rgb * (0.05 + 0.25 * uFlash);`
            : ""
        }`,
      );
  };
  material.customProgramCacheKey = () => `zen-ronin-${kind}-${sway}`;
  return material;
}
