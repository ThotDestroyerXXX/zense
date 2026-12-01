import { Color, MeshPhysicalMaterial, type IUniform, type Texture } from "three";
import { decl, noise } from "../shaders/chunks";
import { shared } from "../world";
import { surfaceHelpers } from "./ground-pbr";

/**
 * Physically based material for the lands' props (boulders, peaks, the
 * torii, dead trees, rubble, banner poles), extended in onBeforeCompile:
 *
 * - an optional photo-scanned texture set, projected triplanar in world
 *   space (so merged, scaled geometry needs no UVs);
 * - snow or ash settling on whatever faces up, unevenly;
 * - charring, with the bark showing through in patches;
 * - greyscale, except where the colour is the point (the torii's red).
 */

type SetUniforms = { alb: IUniform<Texture>; nor: IUniform<Texture>; arm: IUniform<Texture> };

export type PropLook = {
  name: string;
  /** Base colour; with a texture set it tints the scan's luminance. */
  color: string;
  roughness: number;
  metalness?: number;
  clearcoat?: number;
  /** A texture set, projected triplanar. */
  set?: SetUniforms;
  /** Metres per texture tile. */
  scale?: number;
  /** Snow or ash settling on top. */
  cap?: { color: string; amount: number; roughness?: number };
  /** 0..1: burnt black, the bark showing in patches. */
  char?: number;
  /** Procedural grain when there is no texture set. */
  grain?: number;
  /** Keep the colour through the black-and-white lands (the torii). */
  keepColor?: boolean;
};

export function createRealPropMaterial(look: PropLook) {
  const material = new MeshPhysicalMaterial({
    name: look.name,
    color: new Color(look.color),
    roughness: look.roughness,
    metalness: look.metalness ?? 0,
    clearcoat: look.clearcoat ?? 0,
    clearcoatRoughness: 0.3,
  });
  const hasSet = Boolean(look.set);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, {
      uPropCap: { value: look.cap?.amount ?? 0 },
      uPropCapColor: { value: new Color(look.cap?.color ?? "#ffffff") },
      uPropCapRough: { value: look.cap?.roughness ?? 0.7 },
      uPropChar: { value: look.char ?? 0 },
      uPropGrain: { value: look.grain ?? 0.5 },
      uPropScale: { value: look.scale ?? 3 },
      ...(look.set ? { uPropAlb: look.set.alb, uPropNor: look.set.nor, uPropArm: look.set.arm } : {}),
    });
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vGWorld;
        varying vec3 vPWNormal;`,
      )
      .replace(
        "#include <fog_vertex>",
        `vGWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vPWNormal = normalize(mat3(modelMatrix) * objectNormal);
        #include <fog_vertex>`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        ${decl}
        ${noise}
        varying vec3 vGWorld;
        varying vec3 vPWNormal;
        uniform float uPropCap;
        uniform vec3 uPropCapColor;
        uniform float uPropCapRough;
        uniform float uPropChar;
        uniform float uPropGrain;
        uniform float uPropScale;
        ${hasSet ? "uniform sampler2D uPropAlb; uniform sampler2D uPropNor; uniform sampler2D uPropArm;" : ""}
        ${surfaceHelpers}
        vec3 pAlb;
        vec3 pNorW;
        float pRough;
        float pAO;`,
      )
      .replace(
        "#include <map_fragment>",
        `{
          vec3 Ng = normalize(vPWNormal);
          if (!gl_FrontFacing) Ng = -Ng;
          vec3 P = vGWorld;
          ${
            hasSet
              ? `vec3 ta, tn, tr;
          gTriplanar(uPropAlb, uPropNor, uPropArm, P, Ng, uPropScale, ta, tn, tr);
          pAlb = diffuseColor.rgb * ta * 1.6;
          pNorW = tn;
          pRough = mix(roughness, tr.g, 0.7);
          pAO = tr.r;`
              : `float g = zNoise2(P.xz * 3.0 + P.y * 2.0) * 0.6 + zNoise2(P.xy * 7.0 + P.z) * 0.4;
          pAlb = diffuseColor.rgb * (1.0 - uPropGrain * 0.25 + uPropGrain * 0.45 * g);
          pNorW = Ng;
          pRough = roughness;
          pAO = 1.0;`
          }
          ${look.keepColor ? "" : "pAlb = vec3(dot(pAlb, G_LUMA));"}
          // Charred: black, with the bark showing through in patches.
          float patchy = smoothstep(0.5, 0.78, zNoise2(P.xz * 1.7 + P.y * 2.3));
          pAlb *= mix(1.0, mix(0.14, 0.55, patchy), uPropChar);
          pRough = mix(pRough, 0.92, uPropChar * 0.6);
          // Snow or ash settles on whatever faces up, unevenly.
          float drift = zNoise2(P.xz * 0.8 + P.y * 0.5);
          float cap = smoothstep(0.42, 0.72, Ng.y + (drift - 0.5) * 0.35) * uPropCap;
          pAlb = mix(pAlb, uPropCapColor, cap);
          pNorW = normalize(mix(pNorW, Ng, cap * 0.7));
          pRough = mix(pRough, uPropCapRough, cap);
          pAO = mix(pAO, 1.0, cap * 0.6);
          diffuseColor.rgb = pAlb;
        }`,
      )
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = pRough;")
      .replace("#include <normal_fragment_maps>", "normal = normalize((viewMatrix * vec4(pNorW, 0.0)).xyz);")
      .replace(
        "#include <aomap_fragment>",
        `reflectedLight.indirectDiffuse *= pAO;
        reflectedLight.indirectSpecular *= mix(1.0, pAO, 0.8);`,
      );
  };
  material.customProgramCacheKey = () => `zen-real-prop-1-${hasSet ? "set" : "plain"}-${look.keepColor ? "c" : "g"}`;
  return material;
}
