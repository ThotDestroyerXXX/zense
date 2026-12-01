import { getIconData, iconToSVG, replaceIDs } from "@iconify/utils";
import solar from "@iconify-json/solar/icons.json";

type IconSet = Parameters<typeof getIconData>[0];

/**
 * Solar icons (480 Design, CC BY 4.0) via Iconify, rendered to inline SVG on
 * the server: no client JavaScript and no runtime icon fetch.
 */
export function SolarIcon({
  name,
  className,
  size = "1.25em",
}: {
  name: string;
  className?: string;
  size?: string;
}) {
  const data = getIconData(solar as IconSet, name);
  if (!data) throw new Error(`Unknown Solar icon: ${name}`);
  const svg = iconToSVG(data, { height: size });
  return (
    <svg
      {...svg.attributes}
      className={className}
      aria-hidden="true"
      focusable="false"
      dangerouslySetInnerHTML={{ __html: replaceIDs(svg.body) }}
    />
  );
}
