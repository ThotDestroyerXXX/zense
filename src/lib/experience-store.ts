"use client";

import { useSyncExternalStore } from "react";
import type { LandId } from "./journey";

/**
 * Tiny shared store bridging the HTML layer, the WebGL scene and the audio
 * engine.
 *
 * - `ui` holds the few values React renders from (read via
 *   `useSyncExternalStore`).
 * - `live` holds mutable per-frame values (pointer, scroll, intro progress).
 *   The render loop reads them directly so it never triggers React renders.
 */

export type SceneStatus = "idle" | "loading" | "ready" | "fallback";

/**
 * Loader phases:
 * pending → ready (gate shown) → leaving (exit choreography) → revealed
 * (intros start) → done (loader gone). `skipped` when there is no loader
 * (reduced motion, dev capture, or the CSS failsafe fired before hydration).
 */
export type LoaderPhase = "pending" | "ready" | "leaving" | "revealed" | "done" | "skipped";

/** What the loader waits for: the live WebGL scene, or the still poster. */
export type ScenePlan = "pending" | "live" | "still";

type UiState = {
  soundOn: boolean;
  sceneStatus: SceneStatus;
  scenePlan: ScenePlan;
  loader: LoaderPhase;
  /** `final` skips the intro choreography (hydration arrived after the failsafe). */
  introMode: "full" | "final";
  /** Real, stage-based progress 0..1 over the active plan. */
  loadProgress: number;
  /** The first unfinished stage of the active plan (`ready` when all are done). */
  loadStage: string;
  /** The journey segment in view (hero, passage, rain, …), for the chapter rail. */
  segment: string;
};

let ui: UiState = {
  soundOn: false,
  sceneStatus: "idle",
  scenePlan: "pending",
  loader: "pending",
  introMode: "full",
  loadProgress: 0,
  loadStage: "fonts",
  segment: "hero",
};
const SERVER_UI: UiState = ui;

const uiListeners = new Set<() => void>();

function emitUi() {
  for (const l of uiListeners) l();
}

export function setUi(patch: Partial<UiState>) {
  let changed = false;
  for (const key of Object.keys(patch) as (keyof UiState)[]) {
    if (ui[key] !== patch[key]) {
      changed = true;
      break;
    }
  }
  if (!changed) return;
  ui = { ...ui, ...patch };
  emitUi();
}

export function getUi() {
  return ui;
}

export function subscribeUi(listener: () => void) {
  uiListeners.add(listener);
  return () => {
    uiListeners.delete(listener);
  };
}

/** True once the visitor is past the loader (or there never was one). */
export function hasEntered(s: UiState = ui) {
  return s.loader === "revealed" || s.loader === "done" || s.loader === "skipped";
}

/** True while the loader covers the page. */
export function loaderActive(s: UiState = ui) {
  return s.loader === "pending" || s.loader === "ready" || s.loader === "leaving";
}

/** Runs `cb` once the intros may start; immediately if they already may. */
export function onceEntered(cb: () => void) {
  if (hasEntered()) {
    cb();
    return () => {};
  }
  const off = subscribeUi(() => {
    if (!hasEntered()) return;
    off();
    cb();
  });
  return off;
}

export function useUi<T>(selector: (s: UiState) => T): T {
  return useSyncExternalStore(
    subscribeUi,
    () => selector(ui),
    () => selector(SERVER_UI),
  );
}

/** Mutable values read every frame. Never replace these objects. */
export const live = {
  /** Normalised pointer, -1..1 on both axes (y up). */
  pointer: { x: 0, y: 0, active: false },
  /** Smoothed pointer speed, 0..1, feeds wind for scene and audio. */
  wind: { x: 0, y: 0, strength: 0 },
  /**
   * Journey time from scroll: segment index + local progress (hero 0–1,
   * passage 1–2, rain 2–3, …). Everything in the world is keyframed on it.
   */
  journey: 0,
  /** Intro choreography, written by GSAP, read by the scene. */
  intro: {
    camera: 0,
    letters: [0, 0, 0, 0, 0],
    petals: 0,
    lantern: 0,
    sun: 0,
  },
  coarsePointer: false,
  /** True while any part of the journey (the world canvas) is in view. */
  worldInView: true,
  /** The scene is warmed up and waiting behind the loader gate: skip rendering. */
  holdRender: false,
};

type BurstListener = (origin: "tree" | "button") => void;
const burstListeners = new Set<BurstListener>();

/** Release a burst of petals (tree click, CTA or keyboard). */
export function burst(origin: "tree" | "button" = "button") {
  for (const l of burstListeners) l(origin);
}

export function onBurst(listener: BurstListener) {
  burstListeners.add(listener);
  return () => {
    burstListeners.delete(listener);
  };
}

export type ActionOrigin = "pointer" | "button" | "ambient";
type LandActionListener = (land: LandId, origin: ActionOrigin) => void;
const landActionListeners = new Set<LandActionListener>();

/**
 * A land's moment: lightning in the storm, a gust that clears the whiteout,
 * a burst of embers, the katana drawn in the ash. From a click on the world,
 * the chapter's button, or (for lightning) on its own.
 */
export function landAction(land: LandId, origin: ActionOrigin = "button") {
  for (const l of landActionListeners) l(land, origin);
}

export function onLandAction(listener: LandActionListener) {
  landActionListeners.add(listener);
  return () => {
    landActionListeners.delete(listener);
  };
}

/**
 * Sound cues from the lands' moments (the scene decides when they really
 * happen). "rise": a letter of the wordmark breaks the surface (strength is
 * the letter's index).
 */
export type Cue = "gust" | "flare" | "draw" | "rise";
type CueListener = (cue: Cue, strength: number) => void;
const cueListeners = new Set<CueListener>();

export function emitCue(cue: Cue, strength = 1) {
  for (const l of cueListeners) l(cue, strength);
}

export function onCue(listener: CueListener) {
  cueListeners.add(listener);
  return () => {
    cueListeners.delete(listener);
  };
}

/** A lightning bolt was drawn: `distance` in world units drives the thunder delay. */
type ThunderListener = (distance: number, strength: number) => void;
const thunderListeners = new Set<ThunderListener>();

export function emitThunder(distance: number, strength: number) {
  for (const l of thunderListeners) l(distance, strength);
}

export function onThunder(listener: ThunderListener) {
  thunderListeners.add(listener);
  return () => {
    thunderListeners.delete(listener);
  };
}

/** The ronin's foot touched the ground (`depth`: how deep the water is there, 0 on land). */
type FootfallListener = (strength: number, depth: number) => void;
const footfallListeners = new Set<FootfallListener>();

export function emitFootfall(strength: number, depth = 0) {
  for (const l of footfallListeners) l(strength, depth);
}

export function onFootfall(listener: FootfallListener) {
  footfallListeners.add(listener);
  return () => {
    footfallListeners.delete(listener);
  };
}

type RippleListener = (x: number, z: number, strength: number) => void;
const rippleListeners = new Set<RippleListener>();

/** Fired by the scene when a petal touches the water. */
export function emitRipple(x: number, z: number, strength: number) {
  for (const l of rippleListeners) l(x, z, strength);
}

export function onRipple(listener: RippleListener) {
  rippleListeners.add(listener);
  return () => {
    rippleListeners.delete(listener);
  };
}
