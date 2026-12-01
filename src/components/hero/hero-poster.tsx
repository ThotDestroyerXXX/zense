import { getImageProps } from "next/image";
import { copy } from "@/content/site";
import desktop from "@/assets/posters/hero-desktop.jpg";
import mobile from "@/assets/posters/hero-mobile.jpg";

/**
 * Static first frame: real renders of this scene (scripts/capture-posters.mjs),
 * art-directed for landscape and portrait. Shown before WebGL is ready, and
 * permanently under reduced motion, without WebGL, or after context loss.
 * The CSS sky gradient underneath covers the moment before it decodes.
 */
export function HeroPoster() {
  const common = { alt: copy.posterAlt, sizes: "100vw", quality: 80 };
  const {
    props: { srcSet: landscapeSet },
  } = getImageProps({ ...common, src: desktop });
  const {
    props: { srcSet: portraitSet, ...img },
  } = getImageProps({ ...common, src: mobile, loading: "eager", fetchPriority: "high" });

  return (
    <picture>
      <source media="(orientation: portrait)" srcSet={portraitSet} />
      <source media="(orientation: landscape)" srcSet={landscapeSet} />
      <img {...img} alt={copy.posterAlt} className="absolute inset-0 size-full object-cover" />
    </picture>
  );
}
