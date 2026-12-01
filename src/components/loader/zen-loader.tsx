"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { gsap } from "gsap";
import { useGSAP } from "@gsap/react";
import { copy } from "@/content/site";
import { getUi, loaderActive, setUi, useUi } from "@/lib/experience-store";
import { currentStageShare, markStage } from "@/lib/loading";
import { prefetchAudio, setSound } from "@/lib/audio/audio-controller";
import { readCapture } from "@/lib/capture";
import { REDUCED_MOTION_QUERY, useReducedMotion } from "@/lib/use-media-query";
import { horizonFromTop } from "@/three/lib/framing";

gsap.registerPlugin(useGSAP);

/** Never flash: the ring always gets this long (from navigation start) to draw. */
const MIN_VISIBLE_MS = 1800;
/** After this, offer a way in with the still image while the scene keeps loading. */
const ESCAPE_AFTER_MS = 12000;
const FONT_TIMEOUT_MS = 4000;
const POSTER_TIMEOUT_MS = 8000;

type StageKey = keyof typeof copy.loader.stages;
const captionFor = (stage: string) => copy.loader.stages[stage as StageKey] ?? copy.loader.stages.fonts;

function withTimeout(p: Promise<unknown>, ms: number) {
  return Promise.race([p, new Promise<void>((resolve) => setTimeout(resolve, ms))]);
}

/**
 * Page content is inert while the loader covers it. Scrolling is held by
 * Lenis (stopped while the loader is active) and by `blockScrollKeys`.
 */
function lockPage(on: boolean) {
  const app = document.querySelector<HTMLElement>("[data-app]");
  if (app) app.inert = on;
  if (on) document.documentElement.dataset.loading = "";
  else delete document.documentElement.dataset.loading;
}

const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

function blockScrollKeys(e: KeyboardEvent) {
  if (!loaderActive() || !SCROLL_KEYS.has(e.key)) return;
  // Space still presses the focused Enter button.
  if (e.key === " " && (e.target as Element | null)?.closest?.("button")) return;
  e.preventDefault();
}

/**
 * Entry screen: an ensō progress ring around 禅 that draws with real,
 * stage-based progress (src/lib/loading.ts). At 100% the visitor chooses to
 * enter with or without sound (the click unlocks Web Audio). The screen then
 * parts along the scene's horizon while the 3D and HTML intros start.
 *
 * Server-rendered so it covers the first paint, but only shown when the `js`
 * class is present. Skipped under reduced motion. A CSS failsafe hides it if
 * the app never hydrates.
 */
export function ZenLoader({ iconSound, iconSilent }: { iconSound: ReactNode; iconSilent: ReactNode }) {
  const root = useRef<HTMLElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const arc = useRef<SVGCircleElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const kanji = useRef<HTMLSpanElement>(null);
  const counter = useRef<HTMLSpanElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const lockup = useRef<HTMLDivElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const exit = useRef<gsap.core.Timeline | null>(null);

  const phase = useUi((s) => s.loader);
  const stage = useUi((s) => s.loadStage);
  const progress = useUi((s) => s.loadProgress);
  const plan = useUi((s) => s.scenePlan);
  const reduced = useReducedMotion();
  const [slow, setSlow] = useState(false);
  const [via, setVia] = useState<"gate" | "still" | null>(null);

  // Hydration: decide whether there is a loader at all, then lock the page.
  useLayoutEffect(() => {
    const html = document.documentElement;
    history.scrollRestoration = "manual";
    window.scrollTo(0, 0);
    // Checked before `data-hydrated` switches the CSS failsafe off.
    const cs = root.current ? getComputedStyle(root.current) : null;
    const failsafeFired = !!cs && (cs.visibility === "hidden" || parseFloat(cs.opacity) < 0.01);
    html.dataset.hydrated = "";

    if (readCapture() || window.matchMedia(REDUCED_MOTION_QUERY).matches) {
      setUi({ loader: "skipped" });
      return;
    }
    if (failsafeFired) {
      // The page has been showing its final state; don't replay the intro over it.
      setUi({ loader: "skipped", introMode: "final" });
      return;
    }
    lockPage(true);
    window.addEventListener("keydown", blockScrollKeys);
    return () => {
      lockPage(false);
      window.removeEventListener("keydown", blockScrollKeys);
    };
  }, []);

  // The split follows the scene's real horizon, which moves with aspect ratio.
  // Set on <html> so the page background (behind the scrollbar gutter) agrees.
  useLayoutEffect(() => {
    const html = document.documentElement;
    const update = () => {
      const h = horizonFromTop(window.innerWidth / Math.max(1, window.innerHeight));
      html.style.setProperty("--horizon", `${(h * 100).toFixed(3)}%`);
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  // Reduced motion switched on mid-load: drop the loader at once.
  useEffect(() => {
    if (!reduced || !loaderActive()) return;
    exit.current?.kill();
    lockPage(false);
    setUi({ loader: "skipped" });
  }, [reduced]);

  // Stage: fonts. 禅 fades in once its Shippori glyph is available.
  useEffect(() => {
    let cancelled = false;
    const family = getComputedStyle(document.documentElement).getPropertyValue("--font-shippori").trim();
    const kanjiFont = family
      ? document.fonts.load(`500 64px ${family}`, "禅").catch(() => undefined)
      : Promise.resolve();
    void withTimeout(kanjiFont, FONT_TIMEOUT_MS).then(() => {
      if (!cancelled && kanji.current) {
        gsap.to(kanji.current, { opacity: 1, duration: 1.4, ease: "power2.out" });
      }
    });
    void withTimeout(Promise.all([document.fonts.ready, kanjiFont]), FONT_TIMEOUT_MS).then(() => {
      if (!cancelled) markStage("fonts");
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Stage: poster (still plan only, e.g. no WebGL or the scene failed).
  useEffect(() => {
    if (plan !== "still") return;
    let cancelled = false;
    const img = document.querySelector<HTMLImageElement>("[data-poster] img");
    const decoded = img ? img.decode().catch(() => undefined) : Promise.resolve();
    void withTimeout(decoded, POSTER_TIMEOUT_MS).then(() => {
      if (!cancelled) markStage("poster");
    });
    return () => {
      cancelled = true;
    };
  }, [plan]);

  // Slow load: offer the still image after a while.
  useEffect(() => {
    const id = setTimeout(
      () => {
        if (getUi().loader === "pending") setSlow(true);
      },
      Math.max(0, ESCAPE_AFTER_MS - performance.now()),
    );
    return () => clearTimeout(id);
  }, []);

  // Progress display. Eases toward real progress and may creep within the
  // current stage, but never shows 100 until every stage is truly done.
  useEffect(() => {
    if (!loaderActive()) return;
    const shown = { p: 0 };
    let lastStage = getUi().loadStage;
    let stageAt = performance.now();
    let lastPct = -1;

    const tick = (_time: number, deltaMs: number) => {
      const s = getUi();
      if (s.loader !== "pending" && s.loader !== "ready") return;
      const now = performance.now();
      if (s.loadStage !== lastStage) {
        lastStage = s.loadStage;
        stageAt = now;
      }
      const complete = s.loadProgress >= 1;
      const creep = complete ? 0 : currentStageShare() * 0.85 * (1 - Math.exp(-(now - stageAt) / 1600));
      const target = complete ? 1 : Math.min(0.99, s.loadProgress + creep);
      const dt = Math.min(deltaMs, 100) / 1000;
      shown.p += (target - shown.p) * (1 - Math.exp(-dt * (complete ? 5 : 3)));
      if (complete && 1 - shown.p < 0.004) shown.p = 1;

      arc.current?.setAttribute("stroke-dashoffset", (1 - shown.p).toFixed(4));
      if (tip.current) tip.current.style.transform = `rotate(${(shown.p * 360).toFixed(2)}deg)`;
      const pct = Math.round(shown.p * 100);
      if (pct !== lastPct && counter.current) {
        lastPct = pct;
        counter.current.textContent = String(pct).padStart(3, "0");
      }
      if (s.loader === "pending" && shown.p === 1 && now >= MIN_VISIBLE_MS) {
        setUi({ loader: "ready" });
      }
    };
    gsap.ticker.add(tick);
    return () => gsap.ticker.remove(tick);
  }, []);

  // Gate: reveal the two choices, focus the first, warm the audio module.
  useGSAP(
    () => {
      if (phase !== "ready") return;
      prefetchAudio();
      gsap.fromTo(
        "[data-gate] > *",
        { opacity: 0, y: 14 },
        { opacity: 1, y: 0, duration: 1, stagger: 0.09, ease: "expo.out" },
      );
      primary.current?.focus({ preventScroll: true });
    },
    { scope: root, dependencies: [phase] },
  );

  // The slow-load escape fades up quietly beneath the ring.
  useGSAP(
    () => {
      if (!slow) return;
      gsap.fromTo("[data-escape]", { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 1.2, ease: "expo.out" });
    },
    { scope: root, dependencies: [slow] },
  );

  useEffect(() => () => void exit.current?.kill(), []);

  const enter = (withSound: boolean, path: "gate" | "still") => {
    const current = getUi().loader;
    const el = root.current;
    if (!el || (current !== "ready" && current !== "pending")) return;
    // Inside the click: this user gesture is what lets Web Audio start.
    if (withSound) void setSound(true);
    setVia(path);
    setUi({ loader: "leaving" });

    const reveal = () => {
      if (getUi().loader !== "leaving") return;
      // The scrollbar stayed (tinted) under the loader; undo any stray drag.
      if (window.scrollY !== 0) window.scrollTo(0, 0);
      lockPage(false);
      const active = document.activeElement;
      if (!active || active === document.body || el.contains(active)) {
        document.getElementById("top")?.focus({ preventScroll: true });
      }
      setUi({ loader: "revealed" });
    };

    const vh = window.innerHeight;
    const toHorizon = horizonFromTop(window.innerWidth / Math.max(1, vh)) * vh - vh / 2;

    exit.current = gsap
      .timeline({
        onComplete: () => {
          if (getUi().loader === "revealed") setUi({ loader: "done" });
        },
      })
      .to(el.querySelectorAll("[data-below] > *"), {
        opacity: 0,
        y: 8,
        duration: 0.4,
        ease: "power2.in",
        stagger: 0.04,
      }, 0)
      .to(kanji.current, { opacity: 0, scale: 0.94, duration: 0.5, ease: "power2.in" }, 0.05)
      // The ensō slides to the horizon and flattens into it.
      .to(ring.current, { y: toHorizon, scaleX: 1.9, scaleY: 0.01, duration: 0.75, ease: "expo.inOut" }, 0.2)
      .to(ring.current, { opacity: 0, duration: 0.3, ease: "power1.in" }, 0.68)
      .fromTo(line.current, { scaleX: 0, opacity: 1 }, { scaleX: 1, duration: 1, ease: "expo.out" }, 0.55)
      .call(reveal, [], 0.85)
      // The screen parts along the horizon.
      .to(top.current, { yPercent: -100, duration: 1.5, ease: "expo.inOut" }, 0.85)
      .to(bottom.current, { yPercent: 100, duration: 1.5, ease: "expo.inOut" }, 0.85)
      .to(line.current, { opacity: 0, duration: 0.8, ease: "power2.out" }, 1.35)
      .to(lockup.current, { opacity: 0, duration: 0.8, ease: "power2.out" }, 1.3);
  };

  if (phase === "done" || phase === "skipped") return null;

  const leaving = phase === "leaving" || phase === "revealed";
  const atGate = phase === "ready" || leaving;
  const showGate = phase === "ready" || (leaving && via === "gate");
  const showEscape = slow && (phase === "pending" || (leaving && via === "still"));
  const pct = Math.round(progress * 100);
  // "Ready" belongs to the gate; while the counter is still catching up, keep
  // the last stage's name (both plans end on "Stilling the water").
  const caption = captionFor(atGate ? "ready" : stage === "ready" ? "frames" : stage);

  return (
    <section
      ref={root}
      data-loader
      aria-label={copy.loader.regionLabel}
      className={`fixed inset-0 z-[60] ${phase === "revealed" ? "pointer-events-none" : ""}`}
    >
      {/* Two halves of one dusk surface, meeting at the horizon. */}
      <div ref={top} data-loader-panel="top" aria-hidden="true" className="absolute inset-x-0 top-0" />
      <div ref={bottom} data-loader-panel="bottom" aria-hidden="true" className="absolute inset-x-0 bottom-0" />
      <div
        ref={line}
        aria-hidden="true"
        data-loader-line
        className="absolute inset-x-0 h-px"
        style={{ transform: "scaleX(0)" }}
      />

      {/* Same position as the header lockup, so the two crossfade in place. */}
      <div
        ref={lockup}
        aria-hidden="true"
        className="absolute inset-x-0 top-0 flex items-center justify-between px-5 pt-4 sm:px-8 md:px-10 md:pt-6"
      >
        <span className="inline-flex items-baseline gap-2.5 py-2 pr-3 text-petal">
          <span className="font-jp text-[1.35rem] leading-none text-sakura">禅</span>
          <span className="font-display text-[1.6rem] italic leading-none tracking-[0.04em]">zense</span>
        </span>
        <span className="h-11" />
      </div>

      <div className="absolute inset-0 grid place-items-center">
        <div className="relative">
          <div
            ref={ring}
            role="progressbar"
            aria-label={copy.loader.progressLabel}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
            aria-valuetext={`${caption}, ${pct}%`}
            className="relative grid size-[clamp(9.5rem,24vmin,12.5rem)] place-items-center"
          >
            <svg
              viewBox="0 0 100 100"
              aria-hidden="true"
              className={`absolute inset-0 size-full -rotate-90 overflow-visible ${
                phase === "ready" ? "animate-[zen-breathe_4.5s_ease-in-out_infinite]" : ""
              }`}
            >
              <circle cx="50" cy="50" r="49" fill="none" strokeWidth="0.55" className="stroke-petal/12" />
              <circle
                ref={arc}
                cx="50"
                cy="50"
                r="49"
                fill="none"
                strokeWidth="0.8"
                pathLength={1}
                strokeDasharray="1 1"
                strokeDashoffset={1}
                className="stroke-sakura"
              />
            </svg>
            <div ref={tip} aria-hidden="true" className="absolute inset-0" style={{ transform: "rotate(0deg)" }}>
              <span className="absolute left-1/2 top-[1%] size-[5px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-coral shadow-[0_0_10px_2px_rgba(255,138,92,0.55)]" />
            </div>
            <span
              ref={kanji}
              data-loader-kanji
              lang="ja"
              aria-hidden="true"
              className="font-jp text-[clamp(2.5rem,7vmin,3.25rem)] leading-none text-sakura"
            >
              禅
            </span>
          </div>

          <div
            data-below
            className="absolute left-1/2 top-full mt-9 flex w-max -translate-x-1/2 flex-col items-center"
          >
            <p
              aria-hidden="true"
              className="flex items-center gap-3 font-mono text-[0.6875rem] uppercase tracking-[0.22em] text-petal/60"
            >
              <span>{caption}</span>
              <span className="text-petal/30">·</span>
              <span ref={counter} className="tabular-nums text-petal/85">
                000
              </span>
            </p>

            {showGate ? (
              <div data-gate className="mt-8 flex flex-col items-center gap-3 sm:flex-row">
                <button
                  ref={primary}
                  type="button"
                  onClick={() => enter(true, "gate")}
                  className="group inline-flex h-12 items-center gap-3 rounded-full bg-petal pl-5 pr-6 text-[0.9375rem] font-medium tracking-[0.01em] text-ink transition-[scale,background-color] duration-300 ease-out hover:bg-white active:scale-[0.98]"
                >
                  <span className="grid size-6 place-items-center transition-transform duration-500 ease-out group-hover:rotate-[-8deg]">
                    {iconSound}
                  </span>
                  <span>{copy.loader.enterSound}</span>
                </button>
                <button
                  type="button"
                  onClick={() => enter(false, "gate")}
                  className="inline-flex h-12 items-center gap-3 rounded-full border border-petal/25 pl-5 pr-6 text-[0.9375rem] tracking-[0.01em] text-petal/80 transition-[border-color,color,scale] duration-300 ease-out hover:border-petal/55 hover:text-petal active:scale-[0.98]"
                >
                  <span className="grid size-6 place-items-center">{iconSilent}</span>
                  <span>{copy.loader.enterSilent}</span>
                </button>
              </div>
            ) : null}

            {showEscape ? (
              <button
                type="button"
                data-escape
                onClick={() => enter(false, "still")}
                className="mt-7 rounded-full px-3 py-2 font-mono text-[0.6875rem] uppercase tracking-[0.2em] text-petal/55 underline decoration-petal/25 underline-offset-[6px] transition-colors duration-300 hover:text-petal hover:decoration-petal/60"
              >
                {copy.loader.enterStill}
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <p role="status" className="sr-only">
        {phase === "ready" ? copy.loader.srReady : leaving ? "" : copy.loader.srLoading}
      </p>
    </section>
  );
}
