"use client";

import { useEffect, useRef } from "react";
import { gsap } from "gsap";
import { live, useUi } from "@/lib/experience-store";
import { AT, clamp01 } from "@/lib/journey";

export type RailMark = {
  /** Segment this mark stands for. */
  segment: string;
  href: string;
  kanji: string;
  label: string;
};

/**
 * The journey's chapter rail: a slim column of kanji on the right edge. Marks
 * fill as the ronin passes them, the current one is `aria-current="step"`,
 * and each is a link (Lenis smooth-scrolls to it). Hidden on the hero itself,
 * where the island speaks for itself.
 */
export function ChapterRail({ marks, label }: { marks: RailMark[]; label: string }) {
  const nav = useRef<HTMLElement>(null);
  const segment = useUi((s) => s.segment);
  const onHero = segment === "hero";

  // Progress fill without React renders: journey time → a CSS variable.
  useEffect(() => {
    const el = nav.current;
    if (!el) return;
    const tick = () => {
      el.style.setProperty("--journey", clamp01(live.journey / AT.end).toFixed(4));
    };
    gsap.ticker.add(tick);
    return () => gsap.ticker.remove(tick);
  }, []);

  // The current mark: the last one whose segment the journey has reached.
  const order = ["hero", "passage", ...marks.map((m) => m.segment)];
  const reached = order.indexOf(segment);
  const currentIndex = marks.reduce(
    (acc, m, i) => (order.indexOf(m.segment) <= reached ? i : acc),
    0,
  );

  return (
    <nav
      ref={nav}
      aria-label={label}
      inert={onHero}
      className={`fixed right-3 top-1/2 z-20 -translate-y-1/2 transition-opacity duration-700 ease-out sm:right-5 ${
        onHero ? "opacity-0" : "opacity-100"
      }`}
    >
      <ol className="relative flex flex-col items-center gap-7 py-2">
        <span aria-hidden="true" className="absolute inset-y-3 left-1/2 w-px -translate-x-1/2 bg-petal/15" />
        <span
          aria-hidden="true"
          className="absolute left-1/2 top-3 w-px origin-top -translate-x-1/2 bg-sakura/70"
          style={{ height: "calc((100% - 1.5rem) * var(--journey, 0))" }}
        />
        {marks.map((m, i) => {
          const current = i === currentIndex;
          return (
            <li key={m.href} className="relative">
              <a
                href={m.href}
                aria-current={current ? "step" : undefined}
                className={`group relative grid size-9 place-items-center rounded-full bg-ink-deep/60 font-jp text-[0.95rem] backdrop-blur-[2px] transition-colors duration-300 ${
                  current ? "text-sakura" : "text-petal/55 hover:text-petal"
                }`}
              >
                <span aria-hidden="true">{m.kanji}</span>
                <span className="sr-only">{m.label}</span>
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute right-full mr-3 whitespace-nowrap font-mono text-[0.625rem] uppercase tracking-[0.2em] text-petal/70 opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-focus-visible:opacity-100"
                >
                  {m.label}
                </span>
              </a>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
