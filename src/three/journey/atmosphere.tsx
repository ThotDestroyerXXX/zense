"use client";

import { useFrame } from "@react-three/fiber";
import { Color, FogExp2, Vector3 } from "three";
import { palette } from "@/content/site";
import { VEIL_CUT, band } from "@/lib/journey";
import { inkGrade } from "../post/ink-grade";
import { landPost } from "../post/land-post";
import { FOG, LANTERN_LIGHT, shared } from "../world";
import { journey, landFx, landLight } from "./state";

/**
 * The atmosphere of the journey, keyframed on journey time: fog, sky, sun,
 * ambient light, storm cover, wetness, the ink grade and the weather. This is
 * what makes the world read as one continuous place: the dusk is swallowed by
 * storm cloud, rain turns to sleet and snow on the climb, the snow catches as
 * embers over the burning valley, the embers cool into falling ash, and at
 * last the haze lifts over the sea at dawn and the colour comes back.
 */

type Key = {
  j: number;
  fog: string;
  fogDensity: number;
  zenith: string;
  mid: string;
  horizon: string;
  sun: string;
  skyAmbient: string;
  groundAmbient: string;
  overcast: number;
  wet: number;
  /** Ink grade: 1 = full colour, 0 = monochrome ink. */
  sat: number;
  contrast: number;
  /** Base wind. */
  gust: number;
  /** The island's faint glow seen far ahead. */
  glow: number;
  /**
   * Weather: density 0..1; fall speed (negative rises); streak length;
   * particle width; self-lit glow; flutter; tint; drift (x, z).
   */
  precip: number;
  fall: number;
  streak: number;
  width: number;
  pglow: number;
  flutter: number;
  tint: string;
  driftX: number;
  driftZ: number;
};

const RAIN_WEATHER = {
  precip: 1,
  fall: 24,
  streak: 0.95,
  width: 0.02,
  pglow: 0,
  flutter: 0,
  tint: "#E6EAF5",
  driftX: 2.4,
  driftZ: 0.9,
};
const CLEAR_WEATHER = { ...RAIN_WEATHER, precip: 0 };

const hero: Key = {
  j: 0,
  fog: "#C64379",
  fogDensity: FOG.density,
  zenith: palette.ink,
  mid: palette.violet,
  horizon: palette.magenta,
  sun: palette.coral,
  skyAmbient: "#7E3577",
  groundAmbient: "#2C1236",
  overcast: 0,
  wet: 0,
  sat: 1,
  contrast: 1.2,
  gust: 0,
  glow: 0,
  ...CLEAR_WEATHER,
};

/** Sumi-e storm: pale ink mist, dark wet silhouettes. */
const storm: Omit<Key, "j"> = {
  fog: "#8C8A95",
  fogDensity: 0.03,
  zenith: "#3A3940",
  mid: "#67656F",
  horizon: "#9E9CA6",
  sun: "#5A5966",
  skyAmbient: "#A2A4B4",
  groundAmbient: "#34333A",
  overcast: 1,
  wet: 1,
  sat: 0.1,
  contrast: 1.14,
  gust: 0.7,
  glow: 1,
  ...RAIN_WEATHER,
};

/** The pass: a white whiteout, ink rock, a blizzard driving sideways. */
const blizzard: Omit<Key, "j"> = {
  fog: "#C3C2CA",
  fogDensity: 0.055,
  zenith: "#8A8993",
  mid: "#AAA9B2",
  horizon: "#D0CFD7",
  sun: "#9A99A4",
  skyAmbient: "#CFD1DD",
  groundAmbient: "#8C8E98",
  overcast: 1,
  wet: 0,
  sat: 0.07,
  contrast: 1.1,
  gust: 1.2,
  glow: 0.15,
  precip: 1,
  fall: 2.6,
  streak: 0.06,
  width: 0.055,
  pglow: 0,
  flutter: 1,
  tint: "#FFFFFF",
  driftX: 8,
  driftZ: 2.2,
};

/** The burning valley at night: smoke, a low red glow, embers rising. */
const fire: Omit<Key, "j"> = {
  fog: "#2F2523",
  fogDensity: 0.03,
  zenith: "#120D0C",
  mid: "#261B18",
  horizon: "#5E2E1C",
  sun: "#3A2A24",
  skyAmbient: "#3C302D",
  groundAmbient: "#120B09",
  overcast: 1,
  wet: 0,
  sat: 0.13,
  contrast: 1.16,
  gust: 0.3,
  glow: 0.2,
  precip: 0.55,
  fall: -1.3,
  streak: 0.07,
  width: 0.035,
  pglow: 1,
  flutter: 0.8,
  tint: "#FF6B1F",
  driftX: 0.8,
  driftZ: 0.3,
};

/**
 * Home at dawn: the island's palette, lighter and warmer than the dusk it
 * was left in, the sun rising behind it. The weather keeps the ash's soft
 * flakes (at zero density) so nothing turns to rain as it clears.
 */
const dawn: Omit<Key, "j"> = {
  ...hero,
  fog: "#D98A9E",
  fogDensity: 0.0115,
  zenith: "#33234F",
  mid: "#8E4A86",
  horizon: "#FFB3B0",
  sun: "#FFD3A8",
  skyAmbient: "#A86A96",
  groundAmbient: "#3B1E3E",
  contrast: 1.2,
  precip: 0,
  fall: 0.75,
  streak: 0.03,
  width: 0.045,
  pglow: 0,
  flutter: 1.2,
  tint: "#BDB8B2",
  driftX: 0.6,
  driftZ: 0.2,
};

/** The dead plain: pale haze, a smothered sun ahead, ash falling like snow. */
const ash: Omit<Key, "j"> = {
  fog: "#A39E98",
  fogDensity: 0.024,
  zenith: "#6A6560",
  mid: "#8F8A84",
  horizon: "#B9B3AC",
  sun: "#D8C8B0",
  skyAmbient: "#A8A39E",
  groundAmbient: "#4E4A47",
  overcast: 0.62,
  wet: 0,
  sat: 0.05,
  contrast: 1.1,
  gust: 0.15,
  glow: 0.5,
  precip: 0.75,
  fall: 0.75,
  streak: 0.03,
  width: 0.045,
  pglow: 0,
  flutter: 1.2,
  tint: "#BDB8B2",
  driftX: 0.6,
  driftZ: 0.2,
};

const KEYS: Key[] = [
  hero,
  { ...hero, j: 0.16 },
  // Storm cloud creeps over the dusk as the camera pulls back across the water.
  {
    ...hero,
    j: 0.72,
    fog: "#7A4569",
    fogDensity: 0.0125,
    zenith: "#1B1222",
    mid: "#3B2A45",
    horizon: "#82506F",
    sun: "#C07A5E",
    skyAmbient: "#5E3D5E",
    groundAmbient: "#251620",
    overcast: 0.5,
    sat: 0.62,
    contrast: 1.22,
    gust: 0.15,
  },
  {
    ...storm,
    j: 1.22,
    fog: "#6F6C77",
    fogDensity: 0.03,
    zenith: "#2A2930",
    mid: "#47454E",
    horizon: "#6E6C76",
    sun: "#7A7680",
    skyAmbient: "#6E6C78",
    groundAmbient: "#26242A",
    overcast: 0.95,
    wet: 0.2,
    sat: 0.28,
    contrast: 1.18,
    precip: 0.12,
    gust: 0.4,
    glow: 0,
  },
  // Inside the cloud veil: nothing but mist (the camera cuts to the storm here).
  { ...storm, j: 1.47, fog: "#8E8C97", fogDensity: 0.17, sat: 0.14, precip: 0.35, glow: 0 },
  { ...storm, j: 1.62, fogDensity: 0.055, precip: 0.85, glow: 0.4 },
  { ...storm, j: 2.0 },
  { ...storm, j: 2.62, fogDensity: 0.04 },
  { ...storm, j: 2.84, fogDensity: 0.046 },
  // The climb: rain turns to sleet as the bamboo thins.
  {
    ...storm,
    j: 2.99,
    fog: "#A3A2AB",
    fogDensity: 0.05,
    zenith: "#4A4952",
    mid: "#7C7A85",
    horizon: "#B3B1BA",
    skyAmbient: "#B0B2C0",
    groundAmbient: "#4A4950",
    wet: 0.5,
    sat: 0.08,
    contrast: 1.12,
    gust: 0.9,
    glow: 0.5,
    fall: 9,
    streak: 0.35,
    width: 0.03,
    flutter: 0.3,
    tint: "#F2F4FA",
    driftX: 3.5,
    driftZ: 1.2,
  },
  { ...blizzard, j: 3.15 },
  { ...blizzard, j: 3.55, fogDensity: 0.05 },
  { ...blizzard, j: 3.84, fogDensity: 0.04, gust: 0.8 },
  // Over the crest: the snow catches, sparks hang in the air over the valley.
  {
    ...fire,
    j: 4.0,
    fog: "#5A4E4A",
    fogDensity: 0.035,
    zenith: "#1C1716",
    mid: "#3A2C28",
    horizon: "#6E3E2A",
    sun: "#50403A",
    skyAmbient: "#4A3E3A",
    groundAmbient: "#160F0D",
    sat: 0.12,
    contrast: 1.15,
    gust: 0.4,
    glow: 0.3,
    precip: 0.7,
    fall: 0.2,
    streak: 0.04,
    width: 0.04,
    pglow: 0.55,
    flutter: 0.9,
    tint: "#FFC08C",
    driftX: 1.5,
    driftZ: 0.5,
  },
  { ...fire, j: 4.15 },
  { ...fire, j: 4.85, fogDensity: 0.035 },
  // The fire dies: embers cool and fall as ash.
  {
    ...ash,
    j: 5.0,
    fog: "#6E6A66",
    fogDensity: 0.03,
    zenith: "#3E3A37",
    mid: "#5E5955",
    horizon: "#8A847E",
    sun: "#8E8375",
    skyAmbient: "#7E7974",
    groundAmbient: "#3A3633",
    overcast: 0.85,
    sat: 0.07,
    contrast: 1.12,
    gust: 0.2,
    glow: 0.3,
    precip: 0.65,
    fall: 0.4,
    pglow: 0.25,
    flutter: 1,
    tint: "#CBB8A8",
  },
  { ...ash, j: 5.15 },
  { ...ash, j: 5.86, fogDensity: 0.028 },
  // The coast: the ash thins, the haze turns pale before dawn.
  {
    ...ash,
    j: 6.06,
    fog: "#B7AFB5",
    fogDensity: 0.02,
    zenith: "#4A4255",
    mid: "#8A7E8C",
    horizon: "#C9B3B8",
    sun: "#E6C9B8",
    skyAmbient: "#A89AA6",
    groundAmbient: "#4A3E48",
    overcast: 0.35,
    sat: 0.16,
    precip: 0.25,
    glow: 0,
  },
  // Dawn breaks as he wades: the colour floods back.
  {
    ...dawn,
    j: 6.3,
    fog: "#CF93A5",
    fogDensity: 0.015,
    overcast: 0.1,
    sat: 0.62,
    contrast: 1.16,
  },
  { ...dawn, j: 6.5 },
  { ...dawn, j: 7.0 },
];

type Colors = "fog" | "zenith" | "mid" | "horizon" | "sun" | "skyAmbient" | "groundAmbient" | "tint";
const COLOR_FIELDS: Colors[] = ["fog", "zenith", "mid", "horizon", "sun", "skyAmbient", "groundAmbient", "tint"];

// Colours parsed once (linear space).
const parsed = KEYS.map((k) => Object.fromEntries(COLOR_FIELDS.map((f) => [f, new Color(k[f])])) as Record<Colors, Color>);

/** Values the rest of the world reads each frame (weather, glow, gusts). */
export const atmosphere = {
  /** Weather density 0..1. */
  precip: 0,
  fall: 24,
  streak: 0.95,
  width: 0.02,
  glow: 0,
  flutter: 0,
  tint: new Vector3(1, 1, 1),
  driftX: 0,
  driftZ: 0,
  /** Base wind 0..~1.2. */
  gust: 0,
  /** The island's glow ahead. */
  islandGlow: 0,
  wet: 0,
  fogDensity: FOG.density,
  /** 0..1: how much the snow land's gust has cleared the whiteout. */
  clearing: 0,
};

/** From here on the world is the island again (its lantern, its light). */
export const ISLAND_AGAIN = 6.12;

const fogColor = new Color();
const tintColor = new Color();
const islandLanternColor = new Color("#FF9A62");

function segment(j: number) {
  let i = 0;
  while (i < KEYS.length - 2 && j >= KEYS[i + 1].j) i++;
  const a = KEYS[i];
  const b = KEYS[i + 1];
  const t = Math.min(1, Math.max(0, (j - a.j) / (b.j - a.j)));
  return { i, t: t * t * (3 - 2 * t) };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** The gust's envelope: rises fast, holds the view open, closes slowly. */
function gustEnvelope(age: number) {
  if (age < 0 || age > 6) return 0;
  if (age < 0.6) return age / 0.6;
  if (age < 3.2) return 1;
  return 1 - (age - 3.2) / 2.8;
}

export function AtmosphereDriver() {
  useFrame(({ scene }) => {
    const j = journey.j;
    const { i, t } = segment(j);
    const a = KEYS[i];
    const b = KEYS[i + 1];
    const ca = parsed[i];
    const cb = parsed[i + 1];
    const mix = (f: Colors, out: Color) => out.copy(ca[f]).lerp(cb[f], t);
    const num = (f: keyof Key) => lerp(a[f] as number, b[f] as number, t);

    mix("zenith", shared.uSkyZenith.value);
    mix("mid", shared.uSkyMid.value);
    mix("horizon", shared.uSkyHorizon.value);
    mix("sun", shared.uSunColor.value);
    mix("skyAmbient", shared.uSkyAmbient.value);
    mix("groundAmbient", shared.uGroundAmbient.value);
    shared.uOvercast.value = num("overcast");
    shared.uWet.value = num("wet");
    shared.uNight.value = 0;

    // The snow's gust parts the whiteout for a few seconds.
    const clearing = gustEnvelope(shared.uTime.value - landFx.gust) * band(j, 2.95, 3.1) * (1 - band(j, 3.9, 4.0));
    atmosphere.clearing = clearing;

    // With volumetric fog on, it carries much of the lands' haze (by height and in banks).
    const density =
      num("fogDensity") * (journey.holding ? 1.4 : 1) * (1 - clearing * 0.72) * (1 - landPost.volumetric * 0.5);
    mix("fog", fogColor);
    if (scene.fog instanceof FogExp2) {
      scene.fog.color.copy(fogColor);
      scene.fog.density = density;
    }

    // Inside the cloud veil even the sky turns to mist (the camera cuts there).
    shared.uVeil.value = band(j, 1.22, VEIL_CUT) * (1 - band(j, VEIL_CUT, 1.66));
    shared.uVeilColor.value.copy(fogColor);

    atmosphere.precip = num("precip");
    atmosphere.fall = num("fall");
    atmosphere.streak = num("streak");
    atmosphere.width = num("width");
    atmosphere.glow = num("pglow");
    atmosphere.flutter = num("flutter");
    mix("tint", tintColor);
    atmosphere.tint.set(tintColor.r, tintColor.g, tintColor.b);
    const gustBoost = 1 + clearing * 1.6;
    atmosphere.driftX = num("driftX") * gustBoost;
    atmosphere.driftZ = num("driftZ") * gustBoost;
    atmosphere.gust = num("gust") * gustBoost;
    atmosphere.islandGlow = num("glow");
    atmosphere.wet = shared.uWet.value;
    atmosphere.fogDensity = density;

    // A land's own light (the fire nearest the ronin) past the veil; the
    // stone lantern on the island side (written by the island's driver).
    if (j >= VEIL_CUT && j < ISLAND_AGAIN) {
      shared.uLanternPos.value.copy(landLight.position);
      shared.uLanternColor.value.copy(landLight.color);
      shared.uLanternIntensity.value = landLight.intensity;
      shared.uLanternFalloff.value = landLight.falloff;
    } else {
      shared.uLanternPos.value.copy(LANTERN_LIGHT);
      shared.uLanternColor.value.copy(islandLanternColor);
      shared.uLanternFalloff.value = 1.35;
    }

    const grade = inkGrade.effect;
    if (grade) {
      grade.saturation = num("sat");
      grade.contrast = num("contrast");
      grade.flash = shared.uFlash.value;
    }
  }, -1);
  return null;
}
