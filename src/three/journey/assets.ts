import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  RGBAFormat,
  SRGBColorSpace,
  TextureLoader,
  type Texture,
} from "three";
import type { LandId } from "@/lib/journey";
import type { QualityTier } from "../lib/quality";

/**
 * The lands' CC0 photo-scanned assets (Poly Haven), built by
 * scripts/build-assets.py into public/assets/lands/<land>/<tier>/. Each land
 * loads its own when its chunk mounts, so they stream with the land and are
 * released when it unloads. Textures are cached per URL while in use.
 */

export type TextureKind = "alb" | "nor" | "arm";

const loader = new TextureLoader();
const cache = new Map<string, { texture: Promise<Texture>; users: number }>();

export function landAssetUrl(land: LandId, tier: QualityTier["name"], file: string) {
  return `/assets/lands/${land === "rain" ? "storm" : land}/${tier}/${file}`;
}

function configure(texture: Texture, kind: TextureKind | "sky", anisotropy: number) {
  texture.colorSpace = kind === "alb" || kind === "sky" ? SRGBColorSpace : NoColorSpace;
  if (kind !== "sky") {
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.anisotropy = anisotropy;
  }
  texture.minFilter = kind === "sky" ? LinearFilter : LinearMipmapLinearFilter;
  texture.generateMipmaps = kind !== "sky";
  texture.needsUpdate = true;
  return texture;
}

/** Load (or share) a texture; call the returned release() when the land unloads. */
export function acquireTexture(url: string, kind: TextureKind | "sky", anisotropy = 8) {
  let entry = cache.get(url);
  if (!entry) {
    entry = { texture: loader.loadAsync(url).then((t) => configure(t, kind, anisotropy)), users: 0 };
    cache.set(url, entry);
  }
  entry.users += 1;
  const held = entry;
  let released = false;
  return {
    texture: held.texture,
    release() {
      if (released) return;
      released = true;
      held.users -= 1;
      if (held.users <= 0) {
        cache.delete(url);
        void held.texture.then((t) => t.dispose()).catch(() => undefined);
      }
    },
  };
}

/** A texture set: albedo, normal and ARM (AO, roughness, metalness). */
export type TextureSet = { alb: Texture; nor: Texture; arm: Texture };

export function acquireSet(land: LandId, tier: QualityTier["name"], slot: string, anisotropy = 8) {
  const kinds: TextureKind[] = ["alb", "nor", "arm"];
  const held = kinds.map((k) => acquireTexture(landAssetUrl(land, tier, `${slot}_${k}.webp`), k, anisotropy));
  return {
    set: Promise.all(held.map((h) => h.texture)).then(([alb, nor, arm]) => ({ alb, nor, arm }) as TextureSet),
    release: () => held.forEach((h) => h.release()),
  };
}

function solid(r: number, g: number, b: number, srgb: boolean) {
  const t = new DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, RGBAFormat);
  t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = t.minFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Stand-ins bound until a land's textures arrive (mid grey, flat, rough). */
export const PLACEHOLDER: TextureSet = {
  alb: solid(110, 110, 110, true),
  nor: solid(128, 128, 255, false),
  arm: solid(255, 230, 0, false),
};
