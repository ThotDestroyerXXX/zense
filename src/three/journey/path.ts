import { CatmullRomCurve3, Vector3 } from "three";
import { createNoise2D } from "simplex-noise";
import type { LandId } from "@/lib/journey";
import { createRng } from "../lib/random";
import { ISLAND, JOURNEY_ORIGIN } from "../world";

/**
 * The ground the ronin crosses and the path he walks, both analytic so every
 * land's terrain, the props on it, his feet and the camera all agree.
 *
 * He starts at JOURNEY_ORIGIN (far out on +z, the storm foothills) and walks
 * toward −z, toward the island and the low sun:
 *
 *   rain     foothills, a gentle rise through the bamboo
 *   snow     a steep climb to a narrow ridge, a short crest (the torii)
 *   fire     down off the pass into a burning valley
 *   ash      a long, flat, dead plain toward the coast
 *   arrival  down a beach, through the shallows, onto the island
 */

const hills = createNoise2D(createRng(77).next);
const detail = createNoise2D(createRng(91).next);

const Z0 = JOURNEY_ORIGIN.z;
/**
 * The terrain was first laid out with the journey starting at z = 300. The
 * noise keeps that frame, so moving the journey closer to the island leaves
 * every land exactly as it was.
 */
const NOISE_Z = 300 - Z0;

/** Path distance covered by each land. */
export const LAND_LENGTH = 56;

const smooth = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Where the path runs across the land (x as a function of z). */
export function pathX(z: number) {
  const u = Z0 - z;
  const wiggle = 3.1 * Math.sin(u * 0.045) + 1.3 * Math.sin(u * 0.11 + 1.3);
  // Through the shallows it straightens toward the island, then crosses the
  // sand to stop before the tree (clear of the stones).
  const approach = smooth((z - 6) / 28);
  const onIsland = mix(0.3, -0.3, smooth((z - 0.45) / 2.4));
  return wiggle * approach + onIsland * (1 - approach);
}

/** The lie of the land along the way: foothills, the pass, the valley, the plain, the beach. */
function profile(u: number) {
  let h = Math.min(Math.max(u, 0), LAND_LENGTH) * 0.07; // foothills: 0 → 3.9
  h += 16 * smooth((u - 58) / 44); // the climb to the pass
  h -= 16.6 * smooth((u - 114) / 42); // down into the valley
  h -= 1.4 * smooth((u - 172) / 50); // the plain sinking toward the coast
  h -= 2.25 * smooth((u - 224) / 16); // down the beach into the sea
  h -= 0.12 * smooth((u - 240) / 18); // the shallows
  return h;
}

/** How much each land shapes the ground at distance `u` (z travelled). */
function landWeights(u: number) {
  const snow = smooth((u - 50) / 12) * (1 - smooth((u - 108) / 12));
  const fire = smooth((u - 108) / 12) * (1 - smooth((u - 164) / 12));
  const arrival = smooth((u - 220) / 10);
  const ash = smooth((u - 164) / 12) * (1 - arrival);
  const rain = Math.max(0, 1 - snow - fire - ash - arrival);
  return { rain, snow, fire, ash, arrival };
}

/** Height of the path's tread at z: the land's profile, gently uneven. */
function treadHeight(z: number) {
  const x = pathX(z);
  const u = Z0 - z;
  const w = landWeights(u);
  const amp = w.rain * 2.2 + w.snow * 1.1 + w.fire * 1.0 + w.ash * 0.55 + w.arrival * 0.15;
  return profile(u) + hills(x * 0.032, (z + NOISE_Z) * 0.032) * amp;
}

/** Terrain height away from the path, shaped by each land. */
function rawHeight(x: number, z: number) {
  const u = Z0 - z;
  const w = landWeights(u);
  const off = Math.abs(x - pathX(z));
  const base = profile(u);
  const zn = z + NOISE_Z;
  const h1 = hills(x * 0.032, zn * 0.032);
  const h2 = detail(x * 0.12, zn * 0.12);
  // Rain: valley walls climb away from the path through the bamboo.
  const rain = Math.max(0, u) * 0.07 + h1 * 3.4 + h2 * 0.7 + Math.max(0, off - 9) * 0.22;
  // Snow: a ridge, falling away steeply on both sides, broken and rocky.
  const snow = base + h1 * 1.6 + h2 * 1.4 - Math.max(0, off - 3.2) * 0.62;
  // Fire: a valley between scorched slopes.
  const fire = base + h1 * 2.2 + h2 * 0.6 + Math.max(0, off - 8) * 0.34;
  // Ash: a wide, nearly flat plain with low drifts.
  const ash = base + h1 * 1.0 + h2 * 0.35 + Math.max(0, off - 26) * 0.05;
  // Arrival: a smooth beach running into the sea, the coast curving.
  const arrival = profile(u + 7 * hills(x * 0.018, 11.3)) + h1 * 0.35 + h2 * 0.12;
  // The rain formula keeps the storm exactly as it was built.
  return (
    w.rain * (u < LAND_LENGTH ? rain : base + h1 * 2.2) +
    w.snow * snow +
    w.fire * fire +
    w.ash * ash +
    w.arrival * arrival
  );
}

/** Terrain height anywhere (the ground meshes). Near the path the ground levels onto its tread. */
export function groundHeight(x: number, z: number) {
  const off = Math.abs(x - pathX(z));
  const s = smooth((off - 1.6) / 5.5);
  return treadHeight(z) * (1 - s) + rawHeight(x, z) * s;
}

/** Where the climb onto the island begins (over the stepping stones). */
export const ISLAND_CLIMB = 5.8;

/** The island underfoot: the sand on top, and the climb up its flank from the shallows. */
function islandHeight(x: number, z: number) {
  const r = Math.hypot(x, z);
  if (r >= ISLAND_CLIMB) return null;
  const top = ISLAND.topY;
  const rim = ISLAND.sandRadius - 0.05;
  if (r <= rim) return top;
  return mix(top, groundHeight(x, z), smooth((r - rim) / (ISLAND_CLIMB - rim)));
}

/** Where feet (and the camera's floor) are: the terrain, or the island. */
export function walkHeight(x: number, z: number) {
  return islandHeight(x, z) ?? groundHeight(x, z);
}

/** Distance from (x, z) to the path, measured across it. */
export function pathOffset(x: number, z: number) {
  return Math.abs(x - pathX(z));
}

/** Where he stops on the island: just short of the sakura. */
export const PATH_END_Z = 0.45;

function buildCurve(zFrom: number, zTo: number) {
  const pts: Vector3[] = [];
  for (let z = zFrom; z > zTo + 0.5; z -= 2) pts.push(new Vector3(pathX(z), treadHeight(z), z));
  pts.push(new Vector3(pathX(zTo), treadHeight(zTo), zTo));
  return new CatmullRomCurve3(pts, false, "centripetal");
}

/** Arc-length-parameterised path the ronin walks, from the storm to the foot of the sakura. */
export const roninPath = buildCurve(Z0 + 4, PATH_END_Z);
export const PATH_LENGTH = roninPath.getLength();
/** Path distance at which he reaches the tree (the curve starts 4 units behind the storm). */
export const PATH_END_D = PATH_LENGTH - 4;

/** Each land's stretch of the path, as distance along it. */
export const LAND_D: Record<LandId, [number, number]> = {
  rain: [0, LAND_LENGTH],
  snow: [LAND_LENGTH, LAND_LENGTH * 2],
  fire: [LAND_LENGTH * 2, LAND_LENGTH * 3],
  ash: [LAND_LENGTH * 3, LAND_LENGTH * 4],
  arrival: [LAND_LENGTH * 4, PATH_END_D],
};

/** The storm stretch of the path (kept for the storm land). */
export const STORM_LENGTH_Z = LAND_LENGTH;
export const STORM_END_D = LAND_LENGTH;

const tmpA = new Vector3();
const tmpB = new Vector3();

/** Point (where his feet are) and travel direction at distance `d` along the path. */
export function pathFrame(d: number, outPos: Vector3, outDir: Vector3) {
  const u = Math.min(1, Math.max(0, (d + 4) / PATH_LENGTH));
  roninPath.getPointAt(u, outPos);
  // Average the tangent over a short span so turns are smooth for the camera.
  const du = 1.5 / PATH_LENGTH;
  roninPath.getPointAt(Math.max(0, u - du), tmpA);
  roninPath.getPointAt(Math.min(1, u + du), tmpB);
  outDir.subVectors(tmpB, tmpA).setY(0).normalize();
  outPos.y = walkHeight(outPos.x, outPos.z);
  return outPos;
}

/** World point on the path at distance `d` (on the ground). */
export function pathPoint(d: number, out: Vector3) {
  return pathFrame(d, out, tmpA.clone());
}

/** z of the seams between lands, for anything that blends by position. */
export const SEAM_Z = {
  snow: Z0 - LAND_LENGTH,
  fire: Z0 - LAND_LENGTH * 2,
  ash: Z0 - LAND_LENGTH * 3,
  arrival: Z0 - LAND_LENGTH * 4,
};
