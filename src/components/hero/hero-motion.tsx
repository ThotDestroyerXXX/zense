"use client";

import { useRef, type ReactNode } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import { useGSAP } from "@gsap/react";
import { getUi, onceEntered } from "@/lib/experience-store";
import { useReducedMotion } from "@/lib/use-media-query";

gsap.registerPlugin(useGSAP, ScrollTrigger, SplitText);

/** How long after the loader starts to part the text begins to arrive. */
const AFTER_LOADER = 0.4;

/**
 * HTML choreography for the hero: header, kicker, the tagline word by word,
 * supporting copy, CTA and meta. Built paused on hydration and played as the
 * loader parts (at once when there is no loader). On scroll the copy lifts
 * away as the journey begins. Under reduced motion nothing animates and
 * everything renders final.
 */
export function HeroMotion({ children }: { children: ReactNode }) {
  const scope = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();

  useGSAP(
    () => {
      const root = scope.current;
      const hero = root?.closest<HTMLElement>("[data-hero]");
      if (!root || !hero) return;
      const header = document.querySelector<HTMLElement>('[data-intro="header"]');
      const q = gsap.utils.selector(root);

      if (reduced) {
        const targets = [header, ...q("[data-intro]")].filter((el): el is HTMLElement => !!el);
        gsap.set(targets, { clearProps: "opacity,transform" });
        return;
      }

      // The copy lifts away as the camera starts to pull back from the island.
      const fade = { trigger: hero, start: "top top", end: "38% top", scrub: true };
      gsap.to(q("[data-overlay]"), { opacity: 0, y: -56, ease: "none", scrollTrigger: fade });
      const scrim = hero.querySelector("[data-scrim]");
      if (scrim) gsap.to(scrim, { opacity: 0, ease: "none", scrollTrigger: fade });

      const tagline = q("[data-split]")[0];
      const split = tagline
        ? SplitText.create(tagline, { type: "words", mask: "words", wordsClass: "split-word", aria: "auto" })
        : null;

      // The loader has already decided (its layout effect runs first): a lead-in
      // only when it is about to part, none when it was skipped.
      const lead = getUi().loader === "skipped" ? 0 : AFTER_LOADER;
      const tl = gsap.timeline({ paused: true, defaults: { ease: "expo.out" } });
      if (header) tl.fromTo(header, { opacity: 0, y: -10 }, { opacity: 1, y: 0, duration: 1.2 }, lead);
      tl.fromTo(q('[data-intro="kicker"]'), { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 1.1 }, lead + 0.1);
      if (tagline && split) {
        tl.set(tagline, { opacity: 1 }, lead + 0.15);
        tl.fromTo(split.words, { yPercent: 150 }, { yPercent: 0, duration: 1.3, stagger: 0.07 }, lead + 0.15);
      }
      tl.fromTo(q('[data-intro="support"]'), { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 1.1 }, lead + 0.55)
        .fromTo(q('[data-intro="cta"]'), { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 1.1 }, lead + 0.65)
        .fromTo(
          q('[data-intro="meta"]'),
          { opacity: 0 },
          { opacity: 1, duration: 1.4, ease: "power2.out" },
          lead + 0.8,
        );

      const off = onceEntered(() => {
        // Hydration arrived after the CSS failsafe had already shown the page.
        if (getUi().introMode === "final") tl.progress(1);
        else tl.play();
      });

      return () => {
        off();
        split?.revert();
      };
    },
    { scope, dependencies: [reduced], revertOnUpdate: true },
  );

  return (
    <div ref={scope} className="contents">
      {children}
    </div>
  );
}
