import { copy, credit, hasCredit } from "@/content/site";
import { SolarIcon } from "@/components/ui/solar-icon";
import { SoundToggle } from "@/components/sound-toggle";

export function SiteHeader() {
  return (
    <header
      data-intro="header"
      className="fixed inset-x-0 top-0 z-30 flex items-center justify-between px-5 pt-4 sm:px-8 md:px-10 md:pt-6"
    >
      <a
        href="#top"
        className="group inline-flex items-baseline gap-2.5 rounded-full py-2 pr-3 text-petal"
        aria-label={`${copy.title} — back to the top`}
      >
        <span aria-hidden="true" className="font-jp text-[1.35rem] leading-none text-sakura">
          禅
        </span>
        <span className="font-display text-[1.6rem] italic leading-none tracking-[0.04em]">zense</span>
      </a>

      <nav aria-label="Site" className="flex items-center gap-1 sm:gap-3">
        {/* The credits live on their own page (the journey ends on the island, not a footer). */}
        <a
          href="/credits"
          className="inline-flex h-11 items-center rounded-full px-3 text-[0.8125rem] tracking-wide text-petal/60 transition-colors duration-300 hover:text-petal"
        >
          Credits
        </a>
        <div data-requires-js className="contents">
          <SoundToggle
            iconOn={<SolarIcon name="volume-loud-linear" size="1.05rem" />}
            iconOff={<SolarIcon name="volume-cross-linear" size="1.05rem" />}
          />
        </div>
        {hasCredit ? (
          <a
            href={credit.url}
            target="_blank"
            rel="noopener"
            className="hidden h-11 items-center gap-1.5 rounded-full px-3 text-[0.8125rem] tracking-wide text-petal/70 transition-colors duration-300 hover:text-petal sm:inline-flex"
          >
            by {credit.name}
            <SolarIcon name="arrow-right-up-linear" size="0.95rem" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        ) : null}
      </nav>
    </header>
  );
}
