"use client";

import type { ReactNode } from "react";
import { useUi } from "@/lib/experience-store";
import { setSound } from "@/lib/audio/audio-controller";

/** Nav sound switch. Icons are server-rendered and passed in. */
export function SoundToggle({ iconOn, iconOff }: { iconOn: ReactNode; iconOff: ReactNode }) {
  const soundOn = useUi((s) => s.soundOn);
  return (
    <button
      type="button"
      aria-pressed={soundOn}
      onClick={() => void setSound(!soundOn)}
      className="group inline-flex h-11 items-center gap-2.5 rounded-full px-3 text-[0.8125rem] tracking-wide text-petal/80 transition-colors duration-300 hover:text-petal"
    >
      <span className="relative grid size-8 place-items-center rounded-full border border-petal/20 transition-colors duration-300 group-hover:border-petal/50">
        {soundOn ? iconOn : iconOff}
      </span>
      <span>
        Sound<span className="sr-only">: {soundOn ? "on" : "off"}</span>
        <span aria-hidden="true" className="ml-1.5 font-mono text-[0.6875rem] uppercase text-petal/50">
          {soundOn ? "on" : "off"}
        </span>
      </span>
    </button>
  );
}
