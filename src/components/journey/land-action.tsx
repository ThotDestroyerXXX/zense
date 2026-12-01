"use client";

import type { ReactNode } from "react";
import { landAction } from "@/lib/experience-store";
import type { LandId } from "@/lib/journey";

/**
 * The keyboard and touch equivalent of each land's moment: lightning in the
 * storm, the wind that clears the whiteout, a burst of embers, the katana.
 */
export function LandAction({ land, label, icon }: { land: LandId; label: string; icon?: ReactNode }) {
  return (
    <button
      type="button"
      onClick={() => landAction(land, "button")}
      className="group inline-flex h-11 items-center gap-2.5 rounded-full border border-petal/25 bg-ink-deep/30 pl-4 pr-5 text-[0.875rem] tracking-[0.01em] text-petal/85 backdrop-blur-[2px] transition-[border-color,color,scale] duration-300 ease-out hover:border-petal/55 hover:text-petal active:scale-[0.98]"
    >
      {icon ? (
        <span className="grid size-5 place-items-center transition-transform duration-500 ease-out group-hover:-rotate-6">
          {icon}
        </span>
      ) : (
        <span aria-hidden="true" className="h-px w-4 bg-petal/60 transition-[width] duration-500 ease-out group-hover:w-6" />
      )}
      {label}
    </button>
  );
}
