"use client";

import { setUi } from "@/lib/experience-store";
import type { ZenAudio } from "./zen-audio";

let engine: ZenAudio | null = null;
let pending: Promise<ZenAudio> | null = null;

async function ensureEngine() {
  if (engine) return engine;
  pending ??= import("./zen-audio").then(({ ZenAudio }) => {
    engine = new ZenAudio();
    return engine;
  });
  return pending;
}

/**
 * Warm the audio module while the loader waits at its gate, so the first
 * "Enter with sound" press starts instantly. Only the code is fetched: no
 * AudioContext exists until a real user gesture.
 */
export function prefetchAudio() {
  void import("./zen-audio").catch(() => undefined);
}

/** Must be called from a user gesture the first time (autoplay policy). */
export async function setSound(on: boolean) {
  setUi({ soundOn: on });
  if (on) {
    const e = await ensureEngine();
    await e.start();
  } else {
    engine?.stop();
  }
}

export function getAudio() {
  return engine;
}

export function disposeAudio() {
  engine?.dispose();
  engine = null;
  pending = null;
  setUi({ soundOn: false });
}
