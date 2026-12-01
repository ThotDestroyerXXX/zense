export type QualityTier = {
  name: "high" | "medium" | "low";
  dpr: [number, number];
  blossoms: number;
  petals: number;
  burstPetals: number;
  /** Planar reflection resolution scale; 0 = fake sky reflection, no second render. */
  reflection: number;
  bloom: boolean;
  msaa: number;
  /** Weather particles (rain now; snow, embers and ash later). */
  rain: number;
  /** The lands' key light casts soft shadows (map size; 0 = none). */
  shadowSize: number;
  /** Screen-space ambient occlusion in the lands. */
  ao: boolean;
  /** Volumetric fog raymarch steps in the lands (0 = plain exponential fog). */
  fogSteps: number;
};

export const TIERS: Record<QualityTier["name"], QualityTier> = {
  high: {
    name: "high",
    dpr: [1, 1.5],
    blossoms: 8000,
    petals: 420,
    burstPetals: 300,
    reflection: 0.5,
    bloom: true,
    msaa: 4,
    rain: 14000,
    shadowSize: 2048,
    ao: true,
    fogSteps: 6,
  },
  medium: {
    name: "medium",
    dpr: [1, 1.5],
    blossoms: 5200,
    petals: 300,
    burstPetals: 220,
    reflection: 0.35,
    bloom: true,
    msaa: 2,
    rain: 9000,
    shadowSize: 1024,
    ao: false,
    fogSteps: 4,
  },
  low: {
    name: "low",
    dpr: [1, 1],
    blossoms: 3000,
    petals: 170,
    burstPetals: 140,
    reflection: 0,
    bloom: false,
    msaa: 0,
    rain: 5000,
    shadowSize: 0,
    ao: false,
    fogSteps: 0,
  },
};

export const TIER_ORDER: QualityTier["name"][] = ["low", "medium", "high"];

/** Dev only: a tier forced with ?tier=high|medium|low (testing and captures); it also holds the tier steady. */
export function forcedTier(): QualityTier | null {
  if (process.env.NODE_ENV === "production" || typeof window === "undefined") return null;
  const forced = new URLSearchParams(window.location.search).get("tier");
  return forced && forced in TIERS ? TIERS[forced as QualityTier["name"]] : null;
}

export function initialTier(): QualityTier {
  if (typeof window === "undefined") return TIERS.medium;
  const forced = forcedTier();
  if (forced) return forced;
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const small = Math.min(window.innerWidth, window.innerHeight) < 700;
  const cores = navigator.hardwareConcurrency ?? 4;
  if (coarse || small) return cores >= 8 ? TIERS.medium : TIERS.low;
  return cores >= 6 ? TIERS.high : TIERS.medium;
}

export function stepDown(tier: QualityTier): QualityTier {
  const i = TIER_ORDER.indexOf(tier.name);
  return TIERS[TIER_ORDER[Math.max(0, i - 1)]];
}
