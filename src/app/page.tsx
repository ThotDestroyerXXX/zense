import { Hero } from "@/components/hero/hero";
import { ChapterRail } from "@/components/journey/chapter-rail";
import { JourneyClock } from "@/components/journey/journey-clock";
import { LandPoster } from "@/components/journey/land-poster";
import { LandSection } from "@/components/journey/land-section";
import { ZenLoader } from "@/components/loader/zen-loader";
import { ExperienceRuntime } from "@/components/motion/experience-runtime";
import { SmoothScroll } from "@/components/motion/smooth-scroll";
import { SiteHeader } from "@/components/site-header";
import { SolarIcon } from "@/components/ui/solar-icon";
import { WorldStage } from "@/components/world-stage";
import { chapters, journeyCopy } from "@/content/journey";

export default function Home() {
  const marks = [
    { segment: "hero", href: "#top", kanji: journeyCopy.railTopKanji, label: journeyCopy.railTop },
    ...chapters.map((c) => ({ segment: c.id, href: `#${c.id}`, kanji: c.kanji, label: c.title })),
  ];

  return (
    <>
      <SmoothScroll />
      <ExperienceRuntime />
      <JourneyClock />
      <ZenLoader
        iconSound={<SolarIcon name="headphones-round-sound-linear" size="1.25rem" />}
        iconSilent={<SolarIcon name="volume-cross-linear" size="1.15rem" />}
      />
      {/* The one WebGL world, fixed behind every section of the journey. */}
      <WorldStage />
      {/* Made inert while the loader covers the page (JS only). */}
      <div data-app>
        <SiteHeader />
        <ChapterRail marks={marks} label={journeyCopy.railLabel} />
        <main data-journey>
          <Hero />
          {/* The pull-back: the camera leaves the island for the storm. Decorative. */}
          <div data-segment="passage" data-passage aria-hidden="true" />
          {chapters.map((chapter) => (
            <LandSection key={chapter.id} chapter={chapter} poster={<LandPoster land={chapter.id} />} />
          ))}
        </main>
      </div>
    </>
  );
}
