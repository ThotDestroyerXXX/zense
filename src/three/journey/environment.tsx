"use client";

import { useEffect } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  CanvasTexture,
  Color,
  DirectionalLight,
  EquirectangularReflectionMapping,
  HemisphereLight,
  Object3D,
  PCFShadowMap,
  PMREMGenerator,
  PointLight,
  SRGBColorSpace,
  Vector3,
  type Texture,
  type WebGLRenderer,
} from "three";
import { AT, LANDS, SEAM, VEIL_CUT, band, type LandId } from "@/lib/journey";
import { landPost } from "../post/land-post";
import { skyPhoto } from "../sky";
import { shared } from "../world";
import { ISLAND_AGAIN, atmosphere } from "./atmosphere";
import { pathFrame } from "./path";
import { journey, landLight } from "./state";

/**
 * The real light of the lands: a key light (sun, moon or storm light) with
 * soft shadows that follow the ronin, a sky/ground hemisphere, and image-based
 * lighting from each land's photographed sky (Poly Haven, in greyscale). The
 * same photo is the land's sky dome. The stylised island ignores all of it
 * (its materials have their own lighting), so this only shapes the lands.
 */

type LandSky = { sky: Texture; env: Texture };
const skies: Partial<Record<LandId, LandSky>> = {};

/**
 * Every environment is prefiltered from the same small size, so swapping one
 * land's light for another never changes the shader programs (and never
 * recompiles every lit material mid-journey).
 */
const ENV_WIDTH = 512;

function prefilter(gl: WebGLRenderer, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = ENV_WIDTH;
  canvas.height = ENV_WIDTH / 2;
  const ctx = canvas.getContext("2d");
  if (ctx) draw(ctx, canvas.width, canvas.height);
  const source = new CanvasTexture(canvas);
  source.colorSpace = SRGBColorSpace;
  source.mapping = EquirectangularReflectionMapping;
  const pmrem = new PMREMGenerator(gl);
  const env = pmrem.fromEquirectangular(source).texture;
  pmrem.dispose();
  source.dispose();
  return env;
}

/** A plain grey sky, bound until a land's own arrives. */
let fallbackEnv: Texture | null = null;
function fallback(gl: WebGLRenderer) {
  fallbackEnv ??= prefilter(gl, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#9a9a9a");
    g.addColorStop(0.5, "#7a7a7a");
    g.addColorStop(1, "#2a2a2a");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
  return fallbackEnv;
}

/** Called by a land once its sky has loaded; returns the unregister function. */
export function registerLandSky(land: LandId, sky: Texture, gl: WebGLRenderer) {
  const image = sky.image as CanvasImageSource;
  const env = prefilter(gl, (ctx, w, h) => ctx.drawImage(image, 0, 0, w, h));
  skies[land] = { sky, env };
  return () => {
    if (skies[land]?.sky === sky) delete skies[land];
    env.dispose();
  };
}

/**
 * Per land: key light direction (toward the light), its strength, the
 * hemisphere and image-based light strengths, and the sky photo's exposure.
 */
type LandLight = {
  dir: [number, number, number];
  key: number;
  hemi: number;
  env: number;
  skyGain: number;
  /** Volumetric fog: how fast it thins with height, and how strongly it scatters the light. */
  falloff: number;
  scatter: number;
};
const LIGHT: Record<LandId, LandLight> = {
  // Under the storm: light from high above, soft and grey; tall mist among the stalks.
  rain: { dir: [-0.35, 1, 0.45], key: 1.0, hemi: 0.85, env: 1.5, skyGain: 0.7, falloff: 0.1, scatter: 0.7 },
  snow: { dir: [0.5, 0.9, 0.2], key: 0.9, hemi: 0.7, env: 1.0, skyGain: 1, falloff: 0.05, scatter: 0.5 },
  // Night over the burning valley: a cold moon, the sky lit from below by the fires.
  fire: { dir: [0.2, 1, 0.6], key: 0.3, hemi: 0.32, env: 0.7, skyGain: 0.45, falloff: 0.18, scatter: 0.3 },
  ash: { dir: [0.11, 0.25, -1], key: 1.1, hemi: 0.5, env: 0.8, skyGain: 0.9, falloff: 0.07, scatter: 1.6 },
  // Home at dawn: the low sun beyond the island (only the ronin is lit by this rig there).
  arrival: { dir: [0.11, 0.35, -1], key: 0.9, hemi: 0.75, env: 0, skyGain: 1, falloff: 0.1, scatter: 1 },
};

const dofTarget = new Vector3();

const SHADOW_SPAN = 14;

const keyDir = new Vector3();
const tmpDir = new Vector3();
const feet = new Vector3();
const ahead = new Vector3();
const keyColor = new Color();
const WHITE = new Color(1, 1, 1);

/** The two lands to blend at journey time j, and how far into the second. */
function landPair(j: number): [LandId, LandId, number] {
  const k = Math.max(0, Math.min(LANDS.length - 1, Math.floor(j - AT.rain)));
  const a = LANDS[k];
  const local = j - AT.rain - k;
  if (local > 1 - SEAM && k < LANDS.length - 1) return [a, LANDS[k + 1], band(local, 1 - SEAM, 1 + SEAM)];
  if (local < SEAM && k > 0) return [LANDS[k - 1], a, band(local, -SEAM, SEAM)];
  return [a, a, 0];
}

/** One rig for the page (there is one world). */
const rig = (() => {
  const key = new DirectionalLight(0xffffff, 0);
  const target = new Object3D();
  key.target = target;
  const hemi = new HemisphereLight(0xffffff, 0x222222, 0);
  // A land's own fire (the nearest one in the burning valley), as real light.
  const fire = new PointLight(0xff6a2a, 0, 0, 2);
  return { key, target, hemi, fire, shadowSize: -1 };
})();

function configureShadows(gl: WebGLRenderer, shadows: boolean, size: number) {
  const { key } = rig;
  key.castShadow = shadows;
  key.shadow.mapSize.set(size, size);
  const cam = key.shadow.camera;
  cam.left = cam.bottom = -SHADOW_SPAN;
  cam.right = cam.top = SHADOW_SPAN;
  cam.near = 1;
  cam.far = 90;
  cam.updateProjectionMatrix();
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.03;
  key.shadow.radius = 4;
  key.shadow.map?.dispose();
  key.shadow.map = null;
  gl.shadowMap.enabled = shadows;
  // Soft filtering comes from shadow.radius (PCFSoftShadowMap was removed from three).
  gl.shadowMap.type = PCFShadowMap;
  gl.shadowMap.needsUpdate = true;
  rig.shadowSize = shadows ? size : 0;
}

export function LandEnvironment({ shadows, shadowSize }: { shadows: boolean; shadowSize: number }) {
  const scene = useThree((s) => s.scene);

  useEffect(() => {
    scene.add(rig.key, rig.target, rig.hemi, rig.fire);
    return () => {
      scene.remove(rig.key, rig.target, rig.hemi, rig.fire);
      rig.key.shadow.map?.dispose();
      rig.key.shadow.map = null;
      rig.shadowSize = -1;
    };
  }, [scene]);

  useFrame((state) => {
    const want = shadows ? shadowSize : 0;
    if (rig.shadowSize !== want) configureShadows(state.gl, shadows, shadowSize);

    const j = journey.j;
    const inLands = j >= VEIL_CUT && j < ISLAND_AGAIN + 0.2;
    const [a, b, t] = landPair(j);
    const la = LIGHT[a];
    const lb = LIGHT[b];
    const lerp = (x: number, y: number) => x + (y - x) * t;
    // Lights fade in through the cloud veil and stay with him to the end (on
    // the island only his materials use them); the lands' own light, sky and
    // passes hand over to the island at dawn.
    const lit = band(j, VEIL_CUT, VEIL_CUT + 0.12);
    const presence = lit * (1 - band(j, ISLAND_AGAIN - 0.08, ISLAND_AGAIN + 0.2));

    // Key light: from the land's direction, or from the lightning while it flashes.
    keyDir.set(...la.dir).normalize();
    tmpDir.set(...lb.dir).normalize();
    keyDir.lerp(tmpDir, t).normalize();
    const flash = shared.uFlash.value;
    if (flash > 0.01) {
      const fd = shared.uFlashDir.value;
      tmpDir.set(fd.x, Math.max(0.5, fd.y), fd.z).normalize();
      keyDir.lerp(tmpDir, Math.min(1, flash * 1.5)).normalize();
    }
    pathFrame(journey.d, feet, ahead);
    rig.target.position.copy(feet);
    rig.key.position.copy(feet).addScaledVector(keyDir, 50);
    keyColor.copy(shared.uSunColor.value).lerp(WHITE, 0.5);
    rig.key.color.copy(keyColor);
    rig.key.intensity = j >= VEIL_CUT ? (lerp(la.key, lb.key) + flash * 4) * lit * Math.PI : 0;
    // Lights stay in the scene (intensity 0 when unused): adding or removing
    // one would recompile every lit material mid-journey.

    rig.hemi.color.copy(shared.uSkyAmbient.value);
    rig.hemi.groundColor.copy(shared.uGroundAmbient.value);
    rig.hemi.intensity = j >= VEIL_CUT ? (lerp(la.hemi, lb.hemi) + flash * 0.8) * lit * Math.PI : 0;

    // The land's fire: the nearest blaze lights the ground, the lilies and him.
    rig.fire.position.copy(landLight.position);
    rig.fire.color.copy(landLight.color);
    rig.fire.intensity = landLight.intensity * 40 * presence;

    // Image-based light and the photographed sky.
    const sa = skies[a];
    const sb = skies[b];
    const near = t < 0.5 ? (sa ?? sb) : (sb ?? sa);
    // Always bound (a land's sky, or a neutral one): see ENV_WIDTH.
    state.scene.environment = near?.env ?? fallback(state.gl);
    state.scene.environmentIntensity = lerp(la.env, lb.env) * presence * (1 + flash);

    const photo = skyPhoto;
    photo.uPhotoA.value = sa?.sky ?? sb?.sky ?? null;
    photo.uPhotoB.value = sb?.sky ?? sa?.sky ?? null;
    photo.uPhotoMix.value = t;
    const amountA = sa ? 1 : 0;
    const amountB = sb ? 1 : 0;
    photo.uPhoto.value = (amountA + (amountB - amountA) * t) * band(j, VEIL_CUT, VEIL_CUT + 0.02) * (1 - band(j, 5.9, 6.06));
    photo.uPhotoGain.value = lerp(la.skyGain, lb.skyGain);

    // The cinematic passes: only in the lands.
    const live = inLands ? presence : 0;
    const post = landPost;
    if (post.ao) post.ao.enabled = live > 0.01;
    if (post.fog) {
      const f = post.fog;
      // Hands back to the plain fog before the coast (the island keeps its own look).
      const amount = live * (1 - band(j, 5.8, 6.04));
      f.amount = amount;
      const fog = state.scene.fog;
      if (fog) f.fogColor.copy(fog.color);
      f.density = atmosphere.fogDensity * 1.25;
      f.falloff = lerp(la.falloff, lb.falloff);
      f.base = feet.y - 1.2;
      f.noise = 0.75;
      f.scatter = lerp(la.scatter, lb.scatter) + flash * 5;
      f.lightDir.copy(keyDir);
      f.lightColor.copy(keyColor).multiplyScalar(lerp(la.key, lb.key) + flash * 3);
      f.drift.set(0.04 + atmosphere.driftX * 0.012, 0.01 + atmosphere.driftZ * 0.012);
      f.time = shared.uTime.value;
      f.maxDist = 150;
      post.volumetric = amount;
    } else {
      post.volumetric = 0;
    }
    if (post.dof) {
      post.dof.target = dofTarget.copy(feet).setY(feet.y + 1.25);
      post.dof.cocMaterial.focusRange = 9;
      post.dof.bokehScale = live * 1.3;
    }
  });

  return null;
}
