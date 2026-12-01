/**
 * Single source of truth for Zense copy, credit and palette.
 * The palette feeds both CSS custom properties (globals.css mirrors these
 * values) and the GLSL uniforms in `src/three`, so the DOM and the scene
 * always agree on colour.
 */

export const palette = {
  ink: "#1A0B26", // sky zenith, page background
  inkDeep: "#12071C",
  violet: "#5B1A5E",
  magenta: "#E0457B", // horizon glow
  coral: "#FF8A5C", // sun + lantern
  sakura: "#F7A8C8",
  sakuraDeep: "#E86AA0",
  petal: "#FBEFF4", // primary text
  torii: "#D7263D",
  water: "#2A1036",
} as const;

/**
 * Author credit. The credit line only renders when both values are set, so
 * the piece never ships a placeholder name or a dead link.
 */
export const credit = {
  name: "",
  url: "",
} as const;

export const hasCredit = credit.name.trim() !== "" && credit.url.trim() !== "";

export const copy = {
  title: "Zense",
  kickerIndex: "No. 01",
  kicker: "An interactive study in stillness",
  tagline: "Every gesture leaves a ripple.",
  support: "Move to stir the breeze. Touch the blossoms to let them fall.",
  ctaStart: "Begin with sound",
  ctaShake: "Shake the branches",
  metaPlace: "Island of one tree · Dusk",
  metaScroll: "Scroll to drift",
  verticalCaption: "静寂の庭",
  verticalCaptionGloss: "Garden of silence",
  posterAlt:
    "A small rock island in a still dusk lake. A sakura tree in full pink bloom leans over a raked-sand garden and a glowing stone lantern, while the word ZENSE stands on the horizon behind it against a magenta and coral sunset, mirrored in the water.",
  loader: {
    /** One caption per real load stage (see src/lib/loading.ts). */
    stages: {
      fonts: "Raking the sand",
      code: "Growing the tree",
      type: "Carving the letters",
      shaders: "Lighting the lantern",
      frames: "Stilling the water",
      poster: "Stilling the water",
      ready: "The garden is ready",
    },
    enterSound: "Enter with sound",
    enterSilent: "Enter in silence",
    enterStill: "Enter now with the still image",
    srLoading: "Loading the garden…",
    srReady: "The garden is ready. Choose how to enter.",
    progressLabel: "Loading",
    regionLabel: "Entering Zense",
  },
  coda: {
    statement: "Zense is a concept piece — not a company, product or place.",
    built:
      "The island, every blossom and ripple, every stalk of bamboo, flake of snow and ember, and the ronin himself are generated in code with Three.js and hand-written GLSL; the lands' ground, rock, bark and skies are CC0 photo-scans from Poly Haven. Motion by GSAP and Lenis. Every sound, from the storm to the katana, is synthesised live with the Web Audio API.",
  },
} as const;

export const meta = {
  title: "Zense — An interactive study in stillness",
  description:
    "A procedural sakura island at dusk, built with Three.js, GLSL, GSAP and Web Audio. Move to stir the breeze, touch the blossoms to let them fall.",
} as const;
