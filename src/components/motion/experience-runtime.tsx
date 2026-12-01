"use client";

import { useEffect } from "react";
import { gsap } from "gsap";
import { getUi, landAction, live, onBurst, onCue, onFootfall, onThunder } from "@/lib/experience-store";
import { AT, landAt } from "@/lib/journey";
import { disposeAudio, getAudio } from "@/lib/audio/audio-controller";

/**
 * Glue that runs for the whole page:
 * - tracks the pointer (normalised) and turns pointer speed into "wind";
 * - resets everything on blur, pointer leave and coarse pointers;
 * - feeds wind, journey time, bursts, thunder and footsteps to the audio;
 * - in the lands, turns a click on the world into the land's moment.
 */
export function ExperienceRuntime() {
  useEffect(() => {
    const coarse = window.matchMedia("(pointer: coarse)");
    const syncCoarse = () => {
      live.coarsePointer = coarse.matches;
    };
    syncCoarse();
    coarse.addEventListener("change", syncCoarse);

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" && e.pointerType !== "pen") return;
      live.pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      live.pointer.y = -((e.clientY / window.innerHeight) * 2 - 1);
      live.pointer.active = true;
    };
    const reset = () => {
      live.pointer.active = false;
    };
    const onOut = (e: PointerEvent) => {
      if (!e.relatedTarget) reset();
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerout", onOut);
    window.addEventListener("blur", reset);

    // Wind: smoothed pointer velocity, computed once per shared frame.
    let px = 0;
    let py = 0;
    const tick = (_time: number, deltaMs: number) => {
      const dt = Math.max(deltaMs, 1) / 1000;
      const tx = live.pointer.active ? live.pointer.x : 0;
      const ty = live.pointer.active ? live.pointer.y : 0;
      const vx = (tx - px) / dt;
      const vy = (ty - py) / dt;
      px = tx;
      py = ty;
      const k = 1 - Math.exp(-dt * 2.2);
      const clampV = (v: number) => Math.max(-3, Math.min(3, v));
      live.wind.x += (clampV(vx) * 0.35 - live.wind.x) * k;
      live.wind.y += (clampV(vy) * 0.35 - live.wind.y) * k;
      const target = live.pointer.active ? Math.min(1, Math.hypot(vx, vy) * 0.28) : 0;
      // Rise quickly, settle slowly, like a gust.
      const rate = target > live.wind.strength ? 6 : 0.9;
      live.wind.strength += (target - live.wind.strength) * (1 - Math.exp(-dt * rate));

      const audio = getAudio();
      if (audio && getUi().soundOn) {
        audio.setWind(live.wind.strength);
        audio.setJourney(live.journey);
      }
    };
    gsap.ticker.add(tick);

    const offBurst = onBurst(() => {
      if (getUi().soundOn) getAudio()?.cascade();
    });
    const offThunder = onThunder((distance, strength) => {
      if (getUi().soundOn) getAudio()?.thunder(distance, strength);
    });
    const offFootfall = onFootfall((strength, depth) => {
      if (getUi().soundOn) getAudio()?.footstep(strength, depth);
    });
    const offCue = onCue((cue, strength) => {
      if (getUi().soundOn) getAudio()?.cue(cue, strength);
    });

    // In the lands, a click anywhere that isn't a control sets off the land's
    // moment: lightning, the wind, the embers, the katana.
    const onClick = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (target?.closest("a, button, input, footer, header, nav, [data-loader]")) return;
      const land = landAt(live.journey);
      if (!land || live.journey < 1.6 || live.journey > AT.end + 0.02) return;
      landAction(land, "pointer");
    };
    document.addEventListener("click", onClick);

    // Pause sound in background tabs, resume when the visitor returns.
    let resumeOnShow = false;
    const onVisibility = () => {
      if (document.hidden) {
        resumeOnShow = getUi().soundOn;
        if (resumeOnShow) getAudio()?.stop();
      } else if (resumeOnShow) {
        resumeOnShow = false;
        void getAudio()?.start();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      coarse.removeEventListener("change", syncCoarse);
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerout", onOut);
      window.removeEventListener("blur", reset);
      document.removeEventListener("visibilitychange", onVisibility);
      gsap.ticker.remove(tick);
      offBurst();
      offThunder();
      offFootfall();
      offCue();
      document.removeEventListener("click", onClick);
      disposeAudio();
    };
  }, []);

  return null;
}
