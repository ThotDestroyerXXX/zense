"use client";

import type { ReactNode } from "react";
import { copy } from "@/content/site";
import { burst, useUi } from "@/lib/experience-store";
import { setSound } from "@/lib/audio/audio-controller";

/**
 * Primary action. First press starts the synthesised soundscape (a user
 * gesture is required) and shakes the tree; later presses shake the tree
 * again. It is the keyboard and touch equivalent of clicking the blossoms.
 * Without a live scene it simply toggles sound.
 */
export function HeroCta({ iconSound, iconWind }: { iconSound: ReactNode; iconWind: ReactNode }) {
  const soundOn = useUi((s) => s.soundOn);
  const sceneReady = useUi((s) => s.sceneStatus === "ready");

  const label = !soundOn ? copy.ctaStart : sceneReady ? copy.ctaShake : "Pause sound";

  const onClick = () => {
    if (!soundOn) {
      void setSound(true);
      if (sceneReady) burst("button");
      return;
    }
    if (sceneReady) burst("button");
    else void setSound(false);
  };

  return (
    <button
      type="button"
      onClick={onClick}
      className="group relative inline-flex h-12 items-center gap-3 rounded-full bg-petal pl-5 pr-6 text-[0.9375rem] font-medium tracking-[0.01em] text-ink transition-[transform,background-color] duration-300 ease-out hover:bg-white active:scale-[0.98]"
    >
      <span className="grid size-6 place-items-center transition-transform duration-500 ease-out group-hover:rotate-[-8deg]">
        {soundOn && sceneReady ? iconWind : iconSound}
      </span>
      <span>{label}</span>
    </button>
  );
}
