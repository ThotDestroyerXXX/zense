"use client";

import { useEffect } from "react";
import Lenis from "lenis";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { loaderActive, subscribeUi } from "@/lib/experience-store";
import { setLenis } from "@/lib/scroll";
import { useReducedMotion } from "@/lib/use-media-query";

/**
 * The site's only smooth-scroll engine (Lenis), driven by GSAP's ticker so
 * Lenis, ScrollTrigger and the WebGL scene share a single animation frame.
 * Not initialised at all under `prefers-reduced-motion: reduce`.
 */
export function SmoothScroll() {
  const reduced = useReducedMotion();

  useEffect(() => {
    if (reduced) return;
    gsap.registerPlugin(ScrollTrigger);

    const lenis = new Lenis({
      autoRaf: false,
      lerp: 0.085,
      wheelMultiplier: 0.9,
      anchors: true,
    });
    setLenis(lenis);

    const offScroll = lenis.on("scroll", ScrollTrigger.update);
    const tick = (time: number) => lenis.raf(time * 1000);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);

    // Held at the top while the loader covers the page; released as it parts.
    let locked = loaderActive();
    if (locked) {
      lenis.scrollTo(0, { immediate: true, force: true });
      lenis.stop();
    }
    const offUi = subscribeUi(() => {
      const next = loaderActive();
      if (next === locked) return;
      locked = next;
      if (locked) {
        lenis.stop();
      } else {
        lenis.start();
        ScrollTrigger.refresh();
      }
    });

    let cancelled = false;
    document.fonts?.ready.then(() => {
      if (!cancelled) ScrollTrigger.refresh();
    });

    return () => {
      cancelled = true;
      offUi();
      gsap.ticker.remove(tick);
      gsap.ticker.lagSmoothing(500, 33);
      offScroll();
      lenis.destroy();
      setLenis(null);
    };
  }, [reduced]);

  return null;
}
