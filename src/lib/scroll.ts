"use client";

import type Lenis from "lenis";

/** The single Lenis instance (null under reduced motion or before mount). */
let instance: Lenis | null = null;

export function setLenis(lenis: Lenis | null) {
  instance = lenis;
}

export function getLenis() {
  return instance;
}

/** Scroll to a position or element with Lenis when present, natively otherwise. */
export function scrollToTarget(target: number | HTMLElement, opts: { duration?: number } = {}) {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (instance && !reduced) {
    instance.scrollTo(target, { duration: opts.duration ?? 1.8 });
    return;
  }
  const top =
    typeof target === "number" ? target : target.getBoundingClientRect().top + window.scrollY;
  window.scrollTo({ top, behavior: reduced ? "auto" : "smooth" });
}
