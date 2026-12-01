# Zense — credits and asset provenance

Zense is a concept piece: an interactive study in stillness. It is not a company, product or place.

| Asset | Source | Licence |
| --- | --- | --- |
| Island, rocks, raked sand, sakura tree, blossoms, petals, water, sky, stone lantern | Procedural geometry and GLSL shaders in `src/three` (seeded, generated at runtime) | Original work |
| The journey: the ronin; the storm's bamboo, rain and lightning; the pass, its rocks, torii and peaks; the burning valley's banners, fires, smoke, embers and spider lilies; the ash plain's dead trees; the shared ground, sky, weather and ink grade | Procedural geometry and GLSL shaders in `src/three` (`ronin`, `journey`, `lands/*`, `weather`, `post`) | Original work |
| The lands' ground, rock, bark and skies. Storm: `mud_forest`, `brown_mud_02`, sky `overcast_soil_puresky`. Pass: `snow_02`, `cliff_side`, sky `snow_field_puresky`. Valley: `burned_ground_01`, sky `kloppenheim_07_puresky`. Plain: `mud_cracked_dry_03`, `dry_ground_01`, `sakura_bark`, sky `kloppenheim_01_puresky` (skies in greyscale) | [Poly Haven](https://polyhaven.com), fetched by `scripts/fetch-assets.mjs`, resized to WebP by `scripts/build-assets.py` (`public/assets/lands`; list in `scripts/land-assets.json`) | [CC0](https://polyhaven.com/license) |
| Ambient occlusion in the lands | [n8ao](https://github.com/N8python/n8ao) | CC0 |
| Haiku | Japanese originals by Matsuo Bashō (1644–1694) and Kobayashi Issa (1763–1828); English versions written for Zense (`src/content/journey.ts`) | Originals in the public domain; English versions original work |
| ZENSE 3D wordmark | Cormorant Garamond Light (`public/fonts`), rendered with troika-three-text | SIL OFL 1.1 (`public/fonts/OFL-cormorant-garamond.txt`) |
| Hero and land posters (`src/assets/posters`) | Frames captured from this scene by `scripts/capture-posters.mjs` | Original work |
| Sound: island wind, drones, chimes, reverb; storm rain, droplets, bamboo wind, thunder; blizzard howl and gusts; fire roar, crackles and embers; the ash's drone; the katana; footsteps on each ground | Synthesised live with the Web Audio API (`src/lib/audio/zen-audio.ts`) | Original work |
| Typefaces: Cormorant Garamond, Shippori Mincho, Geist, Geist Mono | Google Fonts via `next/font` | SIL OFL 1.1 |
| Interface icons | [Solar](https://www.figma.com/community/file/1166831539721848736) by 480 Design, via Iconify | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| GLSL hash functions | After Dave Hoskins, "Hash without Sine" | MIT |

## Rebuilding the land assets

```sh
node scripts/fetch-assets.mjs          # CC0 sources from Poly Haven into assets-src/ (git-ignored)
python scripts/build-assets.py         # WebP per quality tier into public/assets/lands/
```

## Regenerating the posters

The posters stand in for the live world: before WebGL is ready, under `prefers-reduced-motion`, without WebGL or JavaScript, and after context loss. After changing a scene:

```sh
pnpm dev
node scripts/capture-posters.mjs http://localhost:3000          # all
node scripts/capture-posters.mjs http://localhost:3000 snow     # one target: hero, rain, snow, fire, ash, arrival
```
