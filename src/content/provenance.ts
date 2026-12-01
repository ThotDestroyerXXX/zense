/**
 * Asset provenance for Zense. Every visual and sound in the piece is either
 * generated in this repository or used under the licence listed here.
 * Mirrored in CREDITS.md.
 */
export const provenance = [
  {
    asset: "Island, rocks, raked sand, sakura tree, blossoms, petals, water, sky, stone lantern",
    source: "Procedural geometry and GLSL shaders in src/three (seeded, generated at runtime)",
    licence: "Original work",
  },
  {
    asset:
      "The journey: the ronin; the storm's bamboo, rain and lightning; the pass, its rocks, torii and peaks; the burning valley's banners, fires, smoke, embers and spider lilies; the ash plain's dead trees; the shared ground, sky, weather and ink grade",
    source: "Procedural geometry and GLSL shaders in src/three (ronin, journey, lands/*, weather, post)",
    licence: "Original work",
  },
  {
    asset:
      "The lands' ground, rock, bark and skies: mud_forest, brown_mud_02, snow_02, cliff_side, burned_ground_01, mud_cracked_dry_03, dry_ground_01, sakura_bark (photo-scanned textures); overcast_soil_puresky, snow_field_puresky, kloppenheim_07_puresky, kloppenheim_01_puresky (HDRIs, in greyscale)",
    source: "Poly Haven (polyhaven.com), via scripts/fetch-assets.mjs and scripts/build-assets.py (public/assets/lands)",
    licence: "CC0 — https://polyhaven.com/license",
  },
  {
    asset: "Ambient occlusion in the lands",
    source: "n8ao by N8python",
    licence: "CC0",
  },
  {
    asset: "Haiku, one for each land",
    source: "Japanese originals by Matsuo Bashō (1644–1694) and Kobayashi Issa (1763–1828); English versions written for Zense",
    licence: "Originals in the public domain; English versions original work",
  },
  {
    asset: "ZENSE 3D wordmark",
    source: "Cormorant Garamond Light (public/fonts), rendered with troika-three-text",
    licence: "SIL Open Font License 1.1 — public/fonts/OFL-cormorant-garamond.txt",
  },
  {
    asset: "Hero and land posters (src/assets/posters)",
    source: "Frames captured from this scene by scripts/capture-posters.mjs",
    licence: "Original work",
  },
  {
    asset:
      "Sound (island wind, drones, chimes, reverb; storm rain, droplets, bamboo wind, thunder; blizzard howl and gusts; fire roar, crackles and embers; the ash's drone; the katana; footsteps on each ground)",
    source: "Synthesised live with the Web Audio API in src/lib/audio/zen-audio.ts",
    licence: "Original work",
  },
  {
    asset: "Typefaces: Cormorant Garamond, Shippori Mincho, Geist, Geist Mono",
    source: "Google Fonts via next/font (self-hosted at build time)",
    licence: "SIL Open Font License 1.1",
  },
  {
    asset: "Interface icons",
    source: "Solar icon set by 480 Design, via Iconify (@iconify-json/solar)",
    licence: "CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/",
  },
  {
    asset: "GLSL hash functions",
    source: "After Dave Hoskins, “Hash without Sine”",
    licence: "MIT",
  },
] as const;
