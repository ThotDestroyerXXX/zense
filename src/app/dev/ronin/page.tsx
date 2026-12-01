import { notFound } from "next/navigation";
import { RoninPreview } from "@/components/dev/ronin-preview";

/**
 * Dev only: the ronin on a turntable, for checking the sculpt. Query:
 * `view` (front, back, side, three, face, feet), `cape` (1 or 0), `pose`
 * (rest, stance). Not part of the site: production builds return a 404.
 */
export default function RoninPreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <RoninPreview />;
}
