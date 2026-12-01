"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { getUi, live, setUi, useUi } from "@/lib/experience-store";
import { markStage, setScenePlan } from "@/lib/loading";
import { useReducedMotion } from "@/lib/use-media-query";
import type { SceneProps } from "@/three/scene";

function SceneUnavailable() {
  return null;
}

// The scene chunk (three.js, R3F, shaders) is the loader's largest stage. If
// it fails to download, the page falls back to its posters instead of waiting.
const ZenScene = dynamic<SceneProps>(
  () =>
    import("@/three/scene").then(
      (m) => {
        markStage("code");
        return m.default;
      },
      () => {
        setUi({ sceneStatus: "fallback" });
        return SceneUnavailable;
      },
    ),
  { ssr: false, loading: () => null },
);

let webglSupport: boolean | null = null;
function detectWebGL() {
  if (webglSupport !== null) return webglSupport;
  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("webgl2");
    webglSupport = !!ctx;
    (ctx?.getExtension("WEBGL_lose_context") as { loseContext?: () => void } | null)?.loseContext?.();
  } catch {
    webglSupport = false;
  }
  return webglSupport;
}

function saveData() {
  const c = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return !!c?.saveData;
}

const noop = () => () => {};
function useCapable() {
  return useSyncExternalStore(
    noop,
    () => detectWebGL() && !saveData(),
    () => false,
  );
}
function useMounted() {
  return useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
}

/**
 * The one WebGL world behind the whole journey: a fixed, full-viewport canvas
 * under every section's HTML. Removed entirely under reduced motion, without
 * WebGL or Save-Data, and after context loss; the sections then show their
 * posters instead (`html[data-world="static"]`).
 */
export function WorldStage() {
  const reduced = useReducedMotion();
  const capable = useCapable();
  const mounted = useMounted();
  const status = useUi((s) => s.sceneStatus);
  const live3d = capable && !reduced && status !== "fallback";
  const ready = status === "ready" && live3d;

  useEffect(() => {
    if (!live3d) return;
    setUi({ sceneStatus: "loading" });
    return () => {
      // A failed scene stays failed; otherwise return to idle (e.g. reduced motion switched on).
      if (getUi().sceneStatus !== "fallback") setUi({ sceneStatus: "idle" });
    };
  }, [live3d]);

  // Tell the loader and the CSS which world this is. Only after mount: during
  // hydration the capability checks still report their server values.
  useEffect(() => {
    if (!mounted) return;
    setScenePlan(live3d ? "live" : "still");
    document.documentElement.dataset.world = live3d ? "live" : "static";
  }, [mounted, live3d]);

  // Render only while some part of the journey is on screen.
  useEffect(() => {
    const el = document.querySelector("[data-journey]");
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => {
      live.worldInView = entry.isIntersecting;
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const onReady = useCallback(() => setUi({ sceneStatus: "ready" }), []);
  const onFail = useCallback(() => setUi({ sceneStatus: "fallback" }), []);

  if (!live3d) return null;
  return (
    <div
      aria-hidden="true"
      data-world-stage
      className="fixed inset-0 z-[1] transition-opacity duration-[900ms] ease-out"
      style={{ opacity: ready ? 1 : 0 }}
    >
      <ZenScene onReady={onReady} onFail={onFail} />
    </div>
  );
}
