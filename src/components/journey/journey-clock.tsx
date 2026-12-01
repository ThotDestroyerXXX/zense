"use client";

import { useEffect } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { getUi, live, setUi } from "@/lib/experience-store";
import { captureTarget } from "@/lib/capture";
import { SEGMENTS, clamp01 } from "@/lib/journey";

/** Journey time used for the dev poster capture of each land. */
const CAPTURE_J = { hero: 0, rain: 2.05, snow: 3.79, fire: 4.9, ash: 5.3, arrival: 6.76 } as const;

/**
 * Turns the scroll position into journey time (`live.journey`): the index of
 * the segment in view plus its local progress. Segments are measured from the
 * DOM (`[data-segment]`) and re-measured on every ScrollTrigger refresh, so
 * the world stays in step with the page at any viewport size.
 */
export function JourneyClock() {
  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger);
    const capture = captureTarget();
    if (capture) {
      live.journey = CAPTURE_J[capture];
      return;
    }

    let starts: number[] = [];
    let spans: number[] = [];
    const measure = () => {
      const els = SEGMENTS.map((id) => document.querySelector<HTMLElement>(`[data-segment="${id}"]`));
      const tops = els.map((el) => (el ? el.getBoundingClientRect().top + window.scrollY : 0));
      starts = tops;
      spans = tops.map((top, i) => {
        const next = tops[i + 1];
        const own = els[i]?.offsetHeight ?? 0;
        return Math.max(1, (next ?? top + own) - top);
      });
    };

    const tick = () => {
      if (starts.length === 0) return;
      const y = window.scrollY;
      let k = 0;
      while (k < starts.length - 1 && y >= starts[k + 1]) k++;
      const local = clamp01((y - starts[k]) / spans[k]);
      live.journey = k + local;
      const id = SEGMENTS[k];
      if (getUi().segment !== id) setUi({ segment: id });
    };

    measure();
    tick();
    const onRefresh = () => {
      measure();
      tick();
    };
    ScrollTrigger.addEventListener("refresh", onRefresh);
    window.addEventListener("resize", onRefresh);
    gsap.ticker.add(tick);
    return () => {
      ScrollTrigger.removeEventListener("refresh", onRefresh);
      window.removeEventListener("resize", onRefresh);
      gsap.ticker.remove(tick);
    };
  }, []);

  return null;
}
