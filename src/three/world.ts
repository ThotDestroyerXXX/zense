import { Color, UniformsLib, UniformsUtils, Vector2, Vector3, type IUniform } from "three";
import { palette } from "@/content/site";

/**
 * World layout and the uniforms shared by every custom material. Uniform
 * objects are shared by reference, so updating `shared.uTime.value` once per
 * frame updates every shader that uses it.
 */

const col = (hex: string) => new Color(hex);

/** Direction towards the low dusk sun: slightly right, just above the horizon, behind the wordmark. */
export const SUN_DIR = new Vector3(0.11, 0.07, -1).normalize();

export const ISLAND = {
  topY: 1.12,
  sandRadius: 2.62,
  waterRadius: 3.4,
};

export const TREE_BASE = new Vector3(0.6, ISLAND.topY - 0.04, -0.55);

export const LANTERN = {
  base: new Vector3(-1.5, ISLAND.topY, 0.95),
  scale: 1.18,
  /** Height of the fire box centre above the base, before scale. */
  fireY: 0.68,
};

export const LANTERN_LIGHT = LANTERN.base
  .clone()
  .add(new Vector3(0, LANTERN.fireY * LANTERN.scale, 0));

/** Stones on the raked sand: x, z, radius. Rake rings form around these. */
export const STONES: [number, number, number][] = [
  [1.45, 0.75, 0.42],
  [-0.55, -1.35, 0.28],
  [0.55, 1.55, 0.2],
];

/** Everything the rake pattern flows around: stones, tree base, lantern base. */
export const RAKE_OBSTACLES: [number, number, number][] = [
  ...STONES.map(([x, z, r]) => [x, z, r + 0.06] as [number, number, number]),
  [TREE_BASE.x, TREE_BASE.z, 0.36],
  [LANTERN.base.x, LANTERN.base.z, 0.3],
];

export const WORDMARK = {
  z: -38,
  fontSize: 13,
  baseY: -0.8,
  tracking: 0.16,
};

export const FOG = {
  color: col("#C64379"),
  density: 0.0105,
};

export const shared = {
  uTime: { value: 0 },
  uWind: { value: new Vector2() },
  uWindStrength: { value: 0 },
  uShake: { value: 0 },
  uShakeDir: { value: new Vector3(1, 0, 0) },
  uSunDir: { value: SUN_DIR.clone() },
  uSunColor: { value: col(palette.coral) },
  uSkyAmbient: { value: col("#7E3577") },
  uGroundAmbient: { value: col("#2C1236") },
  uLanternPos: { value: LANTERN_LIGHT.clone() },
  uLanternColor: { value: col("#FF9A62") },
  uLanternIntensity: { value: 0 },
  /** How quickly that point light falls off (the lantern is small; a fire is not). */
  uLanternFalloff: { value: 1.35 },
  uNight: { value: 0 },
  uSkyZenith: { value: col(palette.ink) },
  uSkyMid: { value: col(palette.violet) },
  uSkyHorizon: { value: col(palette.magenta) },
  /** Journey weather, written by the atmosphere driver. */
  uOvercast: { value: 0 },
  uWet: { value: 0 },
  /** Lightning: 0..1 brightness and the direction it came from. */
  uFlash: { value: 0 },
  uFlashDir: { value: new Vector3(0, 0.6, -1).normalize() },
  /** The fire land's embers flaring (0..1), from its action. */
  uFlare: { value: 0 },
  /** Inside the cloud veil even the sky turns to mist. */
  uVeil: { value: 0 },
  uVeilColor: { value: new Color("#706E78") },
} satisfies Record<string, IUniform>;

/** The ronin starts far from the island and walks home toward −z. */
export const JOURNEY_ORIGIN = new Vector3(0, 0, 262);

/** Fresh fog uniforms + the shared world uniforms + material-specific ones. */
export function makeUniforms<T extends Record<string, IUniform>>(extra: T) {
  return {
    ...UniformsUtils.clone(UniformsLib.fog),
    ...shared,
    ...extra,
  };
}
