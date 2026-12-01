"use client";

import { getUi, setUi, type ScenePlan } from "./experience-store";

/**
 * Stage-based load tracking. Each stage is marked done exactly once by the
 * real event it names (fonts loaded, scene code imported, wordmark glyphs
 * built, shaders compiled, first frames drawn, or the poster decoded), so the
 * loader never claims more than has actually happened.
 */

export type LoadStage = "fonts" | "code" | "type" | "shaders" | "frames" | "poster";

const WEIGHTS: Record<LoadStage, number> = {
  fonts: 0.1,
  code: 0.35,
  type: 0.15,
  shaders: 0.3,
  frames: 0.1,
  poster: 0.9,
};

const PLANS: Record<Exclude<ScenePlan, "pending">, LoadStage[]> = {
  live: ["fonts", "code", "type", "shaders", "frames"],
  still: ["fonts", "poster"],
};

const done = new Set<LoadStage>();

function activePlan() {
  const plan = getUi().scenePlan;
  // Until HeroStage decides, assume the live plan (the common case).
  return PLANS[plan === "pending" ? "live" : plan];
}

function publish() {
  const stages = activePlan();
  const total = stages.reduce((a, s) => a + WEIGHTS[s], 0);
  const finished = stages.reduce((a, s) => a + (done.has(s) ? WEIGHTS[s] : 0), 0);
  const next = stages.find((s) => !done.has(s));
  setUi({
    loadProgress: total > 0 ? finished / total : 0,
    loadStage: next ?? "ready",
  });
}

export function markStage(stage: LoadStage) {
  if (done.has(stage)) return;
  done.add(stage);
  publish();
}

/** Switch between the live and still plans (e.g. WebGL failed mid-load). */
export function setScenePlan(plan: Exclude<ScenePlan, "pending">) {
  if (getUi().scenePlan === plan) return;
  setUi({ scenePlan: plan });
  publish();
}

/** Share of the active plan owned by the current (unfinished) stage. */
export function currentStageShare() {
  const stages = activePlan();
  const total = stages.reduce((a, s) => a + WEIGHTS[s], 0);
  const next = stages.find((s) => !done.has(s));
  return next && total > 0 ? WEIGHTS[next] / total : 0;
}
