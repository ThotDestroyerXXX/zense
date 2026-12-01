import { getImageProps, type StaticImageData } from "next/image";
import { chapters } from "@/content/journey";
import type { LandId } from "@/lib/journey";
import rainDesktop from "@/assets/posters/rain-desktop.jpg";
import rainMobile from "@/assets/posters/rain-mobile.jpg";
import snowDesktop from "@/assets/posters/snow-desktop.jpg";
import snowMobile from "@/assets/posters/snow-mobile.jpg";
import fireDesktop from "@/assets/posters/fire-desktop.jpg";
import fireMobile from "@/assets/posters/fire-mobile.jpg";
import ashDesktop from "@/assets/posters/ash-desktop.jpg";
import ashMobile from "@/assets/posters/ash-mobile.jpg";
import arrivalDesktop from "@/assets/posters/arrival-desktop.jpg";
import arrivalMobile from "@/assets/posters/arrival-mobile.jpg";

const POSTERS: Record<LandId, { desktop: StaticImageData; mobile: StaticImageData }> = {
  rain: { desktop: rainDesktop, mobile: rainMobile },
  snow: { desktop: snowDesktop, mobile: snowMobile },
  fire: { desktop: fireDesktop, mobile: fireMobile },
  ash: { desktop: ashDesktop, mobile: ashMobile },
  arrival: { desktop: arrivalDesktop, mobile: arrivalMobile },
};

/**
 * Static stand-in for a land: a true render of the scene, captured by
 * scripts/capture-posters.mjs and art-directed for landscape and portrait.
 * Shown under reduced motion, without WebGL, without JS and after context
 * loss. Lazy: with a live world it is display:none and never fetched.
 */
export function LandPoster({ land }: { land: LandId }) {
  const poster = POSTERS[land];
  const alt = chapters.find((c) => c.id === land)?.posterAlt ?? "";
  const common = { alt, sizes: "100vw", quality: 80, loading: "lazy" as const };
  const {
    props: { srcSet: landscapeSet },
  } = getImageProps({ ...common, src: poster.desktop });
  const {
    props: { srcSet: portraitSet, ...img },
  } = getImageProps({ ...common, src: poster.mobile });

  return (
    <picture>
      <source media="(orientation: portrait)" srcSet={portraitSet} />
      <source media="(orientation: landscape)" srcSet={landscapeSet} />
      <img {...img} alt={alt} className="absolute inset-0 size-full object-cover" />
    </picture>
  );
}
