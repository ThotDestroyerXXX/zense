import { copy } from "@/content/site";
import { SolarIcon } from "@/components/ui/solar-icon";
import { HeroCta } from "./hero-cta";
import { HeroMotion } from "./hero-motion";
import { HeroPoster } from "./hero-poster";
import { HeroStage } from "./hero-stage";
import { SceneStatus } from "./scene-status";

/**
 * The hero: a 200svh scroll track with a sticky full-viewport stage, and the
 * first segment of the journey (the camera starts pulling back from the
 * island as it scrolls). The stage holds the sky gradient and poster under
 * the fixed world canvas, then the semantic HTML overlay above it. The overlay
 * ignores the pointer except on its controls, so clicks reach the blossoms.
 */
export function Hero() {
  return (
    <section
      id="top"
      data-hero
      data-segment="hero"
      tabIndex={-1}
      aria-labelledby="hero-title"
      className="relative h-[200svh]"
    >
      {/*
        Sticky creates a stacking context, so the whole stage sits above the
        fixed world canvas (z-1). Everything in it is transparent while the
        world is live: the sky gradient is hidden and the poster fades out.
      */}
      <div className="sticky top-0 z-[2] h-svh overflow-hidden">
        <div
          aria-hidden="true"
          data-hero-sky
          className="absolute inset-0"
          style={{ background: "var(--sky-gradient)" }}
        />

        <HeroStage poster={<HeroPoster />} />

        {/* Above the fixed world canvas (z-1), below the copy, for legibility. */}
        <div
          aria-hidden="true"
          data-scrim
          className="pointer-events-none absolute inset-x-0 bottom-0 z-[2] h-[55%] bg-gradient-to-t from-ink-deep/80 via-ink-deep/35 to-transparent"
        />

        <HeroMotion>
          <div
            data-overlay
            className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-end px-5 pb-7 sm:px-8 md:px-10 md:pb-10"
          >
            <h1 id="hero-title" className="sr-only">
              {copy.title}
            </h1>

            <div className="flex items-end justify-between gap-10">
              <div className="max-w-[36rem]">
                <p
                  data-intro="kicker"
                  className="flex items-center gap-2.5 whitespace-nowrap font-mono text-[0.6875rem] uppercase tracking-[0.14em] text-petal/65 sm:tracking-[0.22em]"
                >
                  <span lang="ja" className="font-jp text-[0.875rem] normal-case tracking-normal text-sakura">
                    禅
                  </span>
                  <span aria-hidden="true" className="h-px w-6 bg-petal/30" />
                  <span>
                    <span className="hidden sm:inline">{copy.kickerIndex} — </span>
                    {copy.kicker}
                  </span>
                </p>

                <p
                  data-intro="tagline"
                  data-split
                  className="mt-4 max-w-[16ch] font-display text-[clamp(2.6rem,6vw,5.25rem)] font-light leading-[0.94] tracking-[-0.015em] text-petal"
                >
                  {copy.tagline}
                </p>

                <p
                  data-intro="support"
                  className="mt-5 max-w-[22rem] text-[0.9375rem] leading-relaxed text-petal/72"
                >
                  {copy.support}
                </p>

                <div data-intro="cta" className="mt-7">
                  <div data-requires-js className="pointer-events-auto inline-flex">
                    <HeroCta
                      iconSound={<SolarIcon name="headphones-round-sound-linear" size="1.25rem" />}
                      iconWind={<SolarIcon name="wind-linear" size="1.25rem" />}
                    />
                  </div>
                  <noscript>
                    <p className="max-w-[22rem] text-[0.875rem] leading-relaxed text-petal/70">
                      Zense is an interactive piece. Enable JavaScript to stir the breeze and hear the garden.
                    </p>
                  </noscript>
                </div>
              </div>

              <div
                data-intro="meta"
                className="hidden flex-col items-end gap-3 text-right font-mono text-[0.6875rem] uppercase tracking-[0.2em] text-petal/55 md:flex"
              >
                <SceneStatus />
                <p>{copy.metaPlace}</p>
                <a
                  href="#rain"
                  className="pointer-events-auto inline-flex items-center gap-2 rounded-full py-1.5 text-petal/75 transition-colors duration-300 hover:text-petal"
                >
                  {copy.metaScroll}
                  <SolarIcon name="arrow-down-linear" size="0.95rem" className="animate-bounce [animation-duration:2.4s]" />
                </a>
              </div>
            </div>

            <p
              lang="ja"
              data-intro="meta"
              className="writing-vertical absolute right-6 top-1/2 hidden -translate-y-1/2 font-jp text-[0.8125rem] tracking-[0.5em] text-petal/45 lg:block"
            >
              {copy.verticalCaption}
              <span lang="en" className="sr-only">
                ({copy.verticalCaptionGloss})
              </span>
            </p>
          </div>
        </HeroMotion>
      </div>
    </section>
  );
}
