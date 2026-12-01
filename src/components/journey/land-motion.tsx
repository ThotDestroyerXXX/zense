"use client";

import { useRef, type ReactNode } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import { useGSAP } from "@gsap/react";
import { useUi } from "@/lib/experience-store";
import { LAND_SCREENS } from "@/lib/journey";
import { useReducedMotion } from "@/lib/use-media-query";

gsap.registerPlugin(useGSAP, ScrollTrigger, SplitText);

/**
 * Scrubbed choreography for a land's text, tied to the scroll like the
 * ronin's steps (so it reverses when scrolling back). In land progress,
 * from `enter` (e):
 *
 *   e−0.12 to e+0.20   the kanji drifts in, the title, the Japanese column
 *                      by column, the English word by word, the poet, the
 *                      action
 *   release (+0.08)    everything lifts away; the rest of the land is image
 *                      alone (the last land's text stays: release null)
 *
 * Under reduced motion, or without a live world, everything renders final.
 */
export function LandMotion({
  enter,
  release,
  screens,
  children,
}: {
  enter: number;
  release: number | null;
  /** Screens of scrolling the section takes (the choreography keeps its pace in a longer land). */
  screens: number;
  children: ReactNode;
}) {
  const scope = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const still = useUi((s) => s.scenePlan === "still");

  useGSAP(
    () => {
      const root = scope.current;
      const section = root?.closest<HTMLElement>("[data-land]");
      if (!root || !section || reduced || still) return;
      const q = gsap.utils.selector(root);
      // Timeline position for a point in the land's own progress, relative
      // to `enter` (land progress 0 = section top at the viewport top, 1 =
      // section bottom there; negative while it is still entering). The
      // timeline spans the section's whole travel, from entering at the
      // bottom to leaving at the top: screens + 1 screens.
      // Offsets are written for a land of LAND_SCREENS; a longer land plays
      // them over the same scroll distance.
      const k = LAND_SCREENS / screens;
      const at = (l: number) => ((enter + l * k) * screens + 1) / (screens + 1);
      // A duration expressed in land progress.
      const span = (dl: number) => (dl * k * screens) / (screens + 1);

      const en = q("[data-land-en]")[0];
      const split = en ? SplitText.create(en, { type: "words", mask: "words", wordsClass: "split-word", aria: "auto" }) : null;
      const ja = q("[data-land-ja] > span:not(.sr-only)");
      const all = [
        ...q("[data-land-kanji]"),
        ...q("[data-land-title]"),
        ...q("[data-land-ja]"),
        ...(en ? [en] : []),
        ...q("[data-land-caption]"),
      ];
      // autoAlpha: the button is also hidden from focus while invisible.
      const action = q("[data-land-action]");

      const tl = gsap.timeline({
        defaults: { ease: "none" },
        scrollTrigger: { trigger: section, start: "top bottom", end: "bottom top", scrub: 0.6 },
      });
      tl.fromTo(q("[data-land-scrim]"), { opacity: 0 }, { opacity: 1, duration: span(0.1) }, at(-0.12))
        .fromTo(
          q("[data-land-kanji]"),
          { opacity: 0, yPercent: 14 },
          { opacity: 1, yPercent: 0, duration: span(0.18), ease: "power2.out" },
          at(-0.12),
        )
        .fromTo(
          q("[data-land-title]"),
          { opacity: 0, y: 14 },
          { opacity: 1, y: 0, duration: span(0.05) },
          at(-0.06),
        )
        .fromTo(
          ja,
          { opacity: 0, y: -12 },
          { opacity: 1, y: 0, duration: span(0.05), stagger: span(0.018) },
          at(-0.03),
        );
      if (split) {
        tl.fromTo(
          split.words,
          { yPercent: 150 },
          { yPercent: 0, duration: span(0.05), stagger: span(0.008), ease: "power2.out" },
          at(0),
        );
      }
      tl.fromTo(q("[data-land-caption]"), { opacity: 0 }, { opacity: 1, duration: span(0.04) }, at(0.13))
        .fromTo(action, { autoAlpha: 0, y: 10 }, { autoAlpha: 1, y: 0, duration: span(0.05) }, at(0.15));
      if (release !== null) {
        // Release: the words lift away and the land carries on in silence.
        const r = (release - enter) / k;
        tl.to(
          all,
          { opacity: 0, y: -36, duration: span(0.08), ease: "power1.in", stagger: span(0.003) },
          at(r),
        )
          .to(action, { autoAlpha: 0, y: -36, duration: span(0.08), ease: "power1.in" }, at(r))
          .to(q("[data-land-scrim]"), { opacity: 0, duration: span(0.08) }, at(r));
      }
      tl.set({}, {}, 1);

      return () => {
        split?.revert();
      };
    },
    { scope, dependencies: [reduced, still, enter, release, screens], revertOnUpdate: true },
  );

  return (
    <div ref={scope} className="contents">
      {children}
    </div>
  );
}
