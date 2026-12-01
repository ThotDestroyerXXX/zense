import type { ReactNode } from "react";
import type { Chapter } from "@/content/journey";
import { SolarIcon } from "@/components/ui/solar-icon";
import { LAND_SCREENS } from "@/lib/journey";
import { LandAction } from "./land-action";
import { LandMotion } from "./land-motion";

/**
 * One land of the journey: a tall scroll track whose sticky stage holds the
 * chapter's kanji, its haiku (Japanese original, English version, poet) and
 * its action. The world canvas renders the land behind it; without a live
 * world the poster stands in and the section collapses to one screen.
 */
export function LandSection({ chapter, poster }: { chapter: Chapter; poster?: ReactNode }) {
  const right = chapter.side === "right";
  const titleId = `${chapter.id}-title`;
  return (
    <section
      id={chapter.id}
      data-segment={chapter.id}
      data-land={chapter.id}
      aria-labelledby={titleId}
      className="relative"
    >
      {/* Above the fixed world canvas (sticky is its own stacking context). */}
      <div className="sticky top-0 z-[2] h-svh overflow-hidden">
        <div data-land-poster className="absolute inset-0 bg-ink-deep">
          {poster}
        </div>

        <LandMotion
          enter={chapter.text?.enter ?? 0}
          release={chapter.text ? chapter.text.release : 0.47}
          screens={chapter.screens ?? LAND_SCREENS}
        >
          {/* Legibility over the storm, on the text side only. */}
          <div
            aria-hidden="true"
            data-land-scrim
            className={`pointer-events-none absolute inset-0 z-[2] from-[#0c0b0f]/70 via-[#0c0b0f]/25 to-transparent ${
              right ? "bg-gradient-to-l" : "bg-gradient-to-r"
            }`}
          />

          {/*
            Phones: the text sits high (the ronin walks the lower half) and
            keeps clear of the chapter rail on the right edge.
          */}
          <div
            data-land-overlay
            className={`pointer-events-none relative z-10 flex h-full items-start pl-5 pr-16 pt-[20svh] sm:pl-8 md:items-center md:px-14 md:pt-0 ${
              right ? "justify-end md:pr-24" : "justify-start"
            }`}
          >
            <div className="relative max-w-[42rem]">
              <p
                lang="ja"
                aria-hidden="true"
                data-land-kanji
                className="pointer-events-none absolute -top-[0.32em] -left-[0.08em] -z-10 select-none font-jp text-[clamp(12rem,34vh,22rem)] leading-none text-petal/[0.07]"
              >
                {chapter.kanji}
              </p>

              <h2
                id={titleId}
                data-land-title
                className="font-mono text-[0.6875rem] uppercase tracking-[0.28em] text-petal/60"
              >
                <span lang="ja" className="mr-3 font-jp text-[0.95rem] normal-case tracking-normal text-sakura">
                  {chapter.kanji}
                </span>{" "}
                {chapter.title}
              </h2>

              <figure className="mt-7 flex items-start gap-6 sm:gap-9">
                <blockquote
                  lang="ja"
                  data-land-ja
                  className="writing-vertical shrink-0 font-jp text-[clamp(1rem,1.5vw,1.2rem)] leading-[2.1] tracking-[0.32em] text-petal/80"
                >
                  {chapter.haiku.ja.map((line, i) => (
                    <span key={i} className="block">
                      {line}
                    </span>
                  ))}
                  <span className="sr-only" lang="en">
                    ({chapter.haiku.reading})
                  </span>
                </blockquote>

                {/* The English version and the poet caption the Japanese original. */}
                <figcaption>
                  <p
                    lang="en"
                    data-land-en
                    className="font-display text-[clamp(1.75rem,3.1vw,3rem)] font-light italic leading-[1.1] tracking-[-0.01em] text-petal"
                  >
                    {/* Trailing spaces keep the lines apart in the accessible name. */}
                    {chapter.haiku.en.map((line, i) => (
                      <span key={i} className="block">
                        {line}{" "}
                      </span>
                    ))}
                  </p>
                  <p
                    data-land-caption
                    className="mt-5 font-mono text-[0.6875rem] uppercase tracking-[0.22em] text-petal/55"
                  >
                    {chapter.haiku.poet}
                  </p>
                </figcaption>
              </figure>

              <div data-land-action data-requires-js className="pointer-events-auto mt-9 flex flex-wrap items-center gap-x-4 gap-y-2">
                <LandAction
                  land={chapter.id}
                  label={chapter.action.label}
                  icon={chapter.action.icon ? <SolarIcon name={chapter.action.icon} size="1.15rem" /> : undefined}
                />
                <span className="text-[0.8125rem] text-petal/55">{chapter.action.hint}</span>
              </div>
            </div>
          </div>
        </LandMotion>
      </div>
    </section>
  );
}
