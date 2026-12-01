"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, advance, useFrame, useThree } from "@react-three/fiber";
import { PerformanceMonitor } from "@react-three/drei";
import { Bloom, EffectComposer, Noise, ToneMapping, Vignette } from "@react-three/postprocessing";
import { DepthOfFieldEffect, ToneMappingMode } from "postprocessing";
import { N8AOPostPass } from "n8ao";
import { gsap } from "gsap";
import { FogExp2, HalfFloatType, MathUtils, NoToneMapping, SRGBColorSpace, type PerspectiveCamera } from "three";
import { palette } from "@/content/site";
import { getAudio } from "@/lib/audio/audio-controller";
import { captureTarget, type CaptureTarget } from "@/lib/capture";
import { getUi, hasEntered, live, onceEntered, useUi } from "@/lib/experience-store";
import { VEIL_CUT, band } from "@/lib/journey";
import { markStage } from "@/lib/loading";
import { buildSakuraTree } from "./geometry/sakura-tree";
import { Island } from "./island";
import { AtmosphereDriver, ISLAND_AGAIN } from "./journey/atmosphere";
import { Director } from "./journey/director";
import { LandEnvironment } from "./journey/environment";
import { JourneyDriver } from "./journey/driver";
import { IslandGlow } from "./journey/island-glow";
import { journey, lands } from "./journey/state";
import { LandStreamer } from "./journey/streamer";
import { IslandLand } from "./lands/island-land";
import { Lantern } from "./lantern";
import { framing } from "./lib/framing";
import { forcedTier, initialTier, stepDown, type QualityTier } from "./lib/quality";
import { Petals } from "./petals";
import { InkGradeEffect, inkGrade } from "./post/ink-grade";
import { landPost } from "./post/land-post";
import { VolumetricFogEffect } from "./post/volumetric-fog";
import { ripples } from "./ripples";
import { Ronin } from "./ronin/ronin";
import { SakuraTree } from "./sakura-tree";
import { Sky } from "./sky";
import { Water } from "./water";
import { Weather } from "./weather/weather";
import { Wordmark } from "./wordmark";
import { FOG, SUN_DIR, shared } from "./world";

declare global {
  interface Window {
    __zenseReady?: boolean;
  }
}

export type SceneProps = {
  onReady: () => void;
  onFail: () => void;
};

const CAPTURE_TIME = 16.5;

/** Ascending in-sen phrase, one chime per letter as Z·E·N·S·E breaks the water. */
const LETTER_NOTES = [0, 2, 3, 4, 6];

/**
 * One rAF for the whole page: GSAP's ticker drives Lenis, ScrollTrigger and
 * this canvas. Rendering pauses offscreen, in hidden tabs, and while the
 * warmed-up scene waits behind the loader's gate.
 */
function useSharedTicker() {
  useEffect(() => {
    const tick = (time: number) => {
      if (document.hidden || !live.worldInView || live.holdRender) return;
      advance(time);
    };
    gsap.ticker.add(tick);
    return () => gsap.ticker.remove(tick);
  }, []);
}

/** Per-frame world uniforms: time, wind, lantern flicker, the sun's intro. */
function WorldDriver({ capture }: { capture: boolean }) {
  const time = useRef(capture ? CAPTURE_TIME : 0);
  useFrame((_, delta) => {
    const dt = Math.min(delta, 1 / 20);
    if (!capture) time.current += dt;
    const t = time.current;
    shared.uTime.value = t;

    const k = 1 - Math.exp(-dt * 3);
    const wind = shared.uWind.value;
    const tx = capture ? 0 : live.wind.x;
    const ty = capture ? 0 : -live.wind.y * 0.6;
    wind.x += (tx - wind.x) * k;
    wind.y += (ty - wind.y) * k;
    shared.uWindStrength.value += ((capture ? 0 : live.wind.strength) - shared.uWindStrength.value) * k;

    const flicker =
      0.88 + Math.sin(t * 7.3) * 0.05 + Math.sin(t * 12.9 + 1.7) * 0.035 + Math.sin(t * 3.1) * 0.03;
    // The stone lantern belongs to the island; past the veil a land may light its own.
    const j = journey.j;
    if (j < VEIL_CUT) shared.uLanternIntensity.value = live.intro.lantern * flicker * 1.5;
    else if (j >= ISLAND_AGAIN) shared.uLanternIntensity.value = band(j, ISLAND_AGAIN, 6.4) * flicker * 1.1;

    // The sun settles onto the horizon during the intro.
    const sunY = MathUtils.lerp(0.13, SUN_DIR.y, live.intro.sun);
    shared.uSunDir.value.set(SUN_DIR.x, sunY, SUN_DIR.z).normalize();
  });
  return null;
}

/** Compiles shaders, waits for the wordmark and a couple of frames, then reports ready. */
function ReadySignal({ wordmarkReady, onReady }: { wordmarkReady: boolean; onReady: () => void }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const [compiled, setCompiled] = useState(false);
  const frames = useRef(0);
  const done = useRef(false);

  useEffect(() => {
    let cancelled = false;
    gl.compileAsync(scene, camera)
      .catch(() => undefined)
      .then(() => {
        if (cancelled) return;
        markStage("shaders");
        setCompiled(true);
      });
    return () => {
      cancelled = true;
    };
  }, [gl, scene, camera]);

  useFrame(() => {
    if (done.current || !compiled || !wordmarkReady) return;
    frames.current += 1;
    if (frames.current > 3) {
      done.current = true;
      markStage("frames");
      onReady();
    }
  });
  return null;
}

/**
 * `full`: the composed intro (camera swing, letters rising, lantern), played
 * as the loader parts. `settled`: jump to the final state, for poster capture
 * and for a scene that finishes loading after the visitor already entered
 * (it then fades in over the poster, which shows the same settled frame).
 */
function playIntro(mode: "full" | "settled", bloom: { value: number }) {
  const s = live.intro;
  if (mode === "settled") {
    s.camera = s.petals = s.lantern = s.sun = 1;
    s.letters.fill(1);
    bloom.value = 1;
    return null;
  }
  const tl = gsap.timeline();
  tl.to(s, { camera: 1, duration: 4.4, ease: "power3.out" }, 0)
    .to(s, { sun: 1, duration: 4, ease: "power2.out" }, 0)
    .to(bloom, { value: 1, duration: 2.8, ease: "power2.out" }, 0.25)
    .to(s, { petals: 1, duration: 2.6, ease: "power1.out" }, 1.1)
    .to(s, { lantern: 1, duration: 1.4, ease: "power2.inOut" }, 1.5);
  s.letters.forEach((_, i) => {
    const proxy = { v: 0 };
    const at = 0.6 + i * 0.16;
    tl.to(
      proxy,
      {
        v: 1,
        duration: 2.8,
        ease: "power3.out",
        onUpdate: () => {
          s.letters[i] = proxy.v;
        },
      },
      at,
    );
    // With sound, each letter rings as it breaks the surface.
    tl.call(
      () => {
        if (getUi().soundOn) getAudio()?.chime(0.26, 0, LETTER_NOTES[i]);
      },
      [],
      at + 0.25,
    );
  });
  return tl;
}

function resetIntro() {
  const s = live.intro;
  s.camera = s.petals = s.lantern = s.sun = 0;
  s.letters.fill(0);
}

/** The ink grade, registered so the atmosphere driver can write it each frame. */
function InkGrade() {
  const effect = useMemo(() => new InkGradeEffect(), []);
  useEffect(() => {
    inkGrade.effect = effect;
    return () => {
      if (inkGrade.effect === effect) inkGrade.effect = null;
      effect.dispose();
    };
  }, [effect]);
  return <primitive object={effect} dispose={null} />;
}

/** Ambient occlusion for the lands (registered; <LandEnvironment> switches it on there). */
function LandAO() {
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const pass = useMemo(() => {
    const p = new N8AOPostPass(scene, camera, size.width, size.height);
    Object.assign(p.configuration, {
      aoRadius: 0.9,
      distanceFalloff: 0.6,
      intensity: 1.6,
      halfRes: true,
      aoSamples: 16,
      denoiseSamples: 8,
      gammaCorrection: false,
    });
    return p;
    // The composer resizes it; only a new scene or camera needs a new pass.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, camera]);
  useEffect(() => {
    landPost.ao = pass;
    return () => {
      if (landPost.ao === pass) landPost.ao = null;
      pass.dispose();
    };
  }, [pass]);
  return <primitive object={pass} dispose={null} />;
}

/** Volumetric height fog for the lands. */
function LandFog({ steps }: { steps: number }) {
  const camera = useThree((s) => s.camera);
  const effect = useMemo(() => new VolumetricFogEffect(steps, camera as PerspectiveCamera), [steps, camera]);
  useEffect(() => {
    landPost.fog = effect;
    return () => {
      if (landPost.fog === effect) landPost.fog = null;
      effect.dispose();
    };
  }, [effect]);
  return <primitive object={effect} dispose={null} />;
}

/** A shallow depth of field held on the ronin. */
function LandDOF() {
  const camera = useThree((s) => s.camera);
  const effect = useMemo(
    () => new DepthOfFieldEffect(camera, { focusDistance: 6, focusRange: 5, bokehScale: 0, resolutionScale: 0.5 }),
    [camera],
  );
  useEffect(() => {
    landPost.dof = effect;
    return () => {
      if (landPost.dof === effect) landPost.dof = null;
      effect.dispose();
    };
  }, [effect]);
  return <primitive object={effect} dispose={null} />;
}

function Post({ tier }: { tier: QualityTier }) {
  const effects = [
    tier.ao ? <LandAO key="ao" /> : null,
    tier.fogSteps > 0 ? <LandFog key="fog" steps={tier.fogSteps} /> : null,
    tier.ao ? <LandDOF key="dof" /> : null,
    tier.bloom ? (
      <Bloom
        key="bloom"
        mipmapBlur
        intensity={0.8}
        luminanceThreshold={0.95}
        luminanceSmoothing={0.3}
        radius={0.72}
      />
    ) : null,
    <ToneMapping key="tone" mode={ToneMappingMode.NEUTRAL} />,
    <InkGrade key="ink" />,
    <Vignette key="vignette" offset={0.3} darkness={0.6} />,
    <Noise key="grain" opacity={0.026} />,
  ].filter((e) => e !== null);

  return (
    <EffectComposer multisampling={tier.msaa} frameBufferType={HalfFloatType}>
      {effects}
    </EffectComposer>
  );
}

function World({
  tier,
  target,
  onReady,
}: {
  tier: QualityTier;
  target: CaptureTarget | null;
  onReady: () => void;
}) {
  const capture = target !== null;
  const tree = useMemo(() => buildSakuraTree(), []);
  const bloom = useMemo(() => ({ value: 0 }), []);
  const [wordmarkReady, setWordmarkReady] = useState(false);
  const size = useThree((s) => s.size);
  const aspect = size.width / Math.max(1, size.height);
  const wordmarkScale = useMemo(() => {
    const f = framing(aspect);
    const visible = (f.dist + 38) * f.tanH * 2 * 0.92;
    return Math.min(1, visible / 54);
  }, [aspect]);

  useEffect(() => () => tree.branches.dispose(), [tree]);

  const onWordmarkReady = useCallback(() => {
    setWordmarkReady(true);
    markStage("type");
  }, []);

  const [sceneReady, setSceneReady] = useState(false);
  const handleReady = useCallback(() => {
    setSceneReady(true);
    onReady();
  }, [onReady]);

  // The intro waits for the visitor to enter. Ready before that: hold on the
  // intro's first frame behind the gate (no GPU work) and play it in full as
  // the loader parts. Ready only after that: appear settled instead.
  useEffect(() => {
    if (!sceneReady) return;
    if (capture) {
      playIntro("settled", bloom);
      return;
    }
    const settled = hasEntered();
    if (!settled) live.holdRender = true;
    let tl: gsap.core.Timeline | null = null;
    const off = onceEntered(() => {
      live.holdRender = false;
      tl = playIntro(settled ? "settled" : "full", bloom);
    });
    return () => {
      off();
      tl?.kill();
      live.holdRender = false;
    };
  }, [sceneReady, capture, bloom]);

  return (
    <>
      <JourneyDriver capture={capture} />
      <AtmosphereDriver />
      <WorldDriver capture={capture} />
      <Director capture={capture} />
      <LandEnvironment shadows={tier.shadowSize > 0} shadowSize={Math.max(512, tier.shadowSize)} />
      <Sky />
      <IslandLand>
        <Water reflectionScale={tier.reflection} />
        <Island />
        <SakuraTree tree={tree} blossoms={tier.blossoms} alphaToCoverage={tier.msaa > 0} bloom={bloom} />
        <Lantern />
        <Petals tree={tree} ambient={tier.petals} burstCount={tier.burstPetals} capture={capture} />
        <Wordmark scale={wordmarkScale} onReady={onWordmarkReady} />
      </IslandLand>
      <Ronin capture={capture} />
      <Weather count={tier.rain} capture={capture} />
      <IslandGlow />
      <LandStreamer tier={tier} capture={target && target !== "hero" ? target : null} />
      <ReadySignal wordmarkReady={wordmarkReady} onReady={handleReady} />
    </>
  );
}

export default function ZenScene({ onReady, onFail }: SceneProps) {
  const [target] = useState<CaptureTarget | null>(captureTarget);
  const capture = target !== null;
  const [eventSource] = useState(() => document.querySelector<HTMLElement>("[data-app]") ?? undefined);
  const [tier, setTier] = useState<QualityTier>(() => initialTier());
  const [ready, setReady] = useState(false);
  const entered = useUi(hasEntered);
  // R3F force-loses the context when the canvas unmounts; that is not a failure.
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useSharedTicker();

  useEffect(() => {
    resetIntro();
    ripples.reset();
    if (capture) {
      // Poster frames: hide the HTML layer and freeze a few rings on the lake.
      document.documentElement.dataset.capture = "";
      ripples.tryAdd(-3.9, 2.6, CAPTURE_TIME - 1.6, 0.8, 0);
      ripples.tryAdd(4.6, 1.2, CAPTURE_TIME - 2.8, 0.7, 0);
      ripples.tryAdd(2.4, 5.2, CAPTURE_TIME - 0.9, 0.6, 0);
    }
    return () => {
      resetIntro();
      ripples.reset();
      delete document.documentElement.dataset.capture;
    };
  }, [capture]);

  const handleReady = useCallback(() => {
    setReady(true);
    onReady();
    if (capture) {
      // Let a few extra frames settle (reflection, bloom, a streamed land) before screenshots.
      const settle = () => {
        if (target && target !== "hero" && lands[target] !== "ready") {
          setTimeout(settle, 200);
          return;
        }
        setTimeout(() => {
          window.__zenseReady = true;
        }, 900);
      };
      settle();
    }
  }, [onReady, capture, target]);

  return (
    <Canvas
      frameloop="never"
      dpr={tier.dpr}
      flat
      eventSource={eventSource}
      eventPrefix="client"
      gl={{
        antialias: false,
        alpha: false,
        stencil: false,
        powerPreference: "high-performance",
        preserveDrawingBuffer: capture,
      }}
      camera={{ fov: 34, near: 0.1, far: 1200, position: [0, 2.4, 14] }}
      style={{ touchAction: "pan-y" }}
      onCreated={({ gl, scene }) => {
        gl.setClearColor(palette.ink);
        gl.toneMapping = NoToneMapping;
        gl.outputColorSpace = SRGBColorSpace;
        scene.fog = new FogExp2(FOG.color.getHex(), FOG.density);
        gl.domElement.addEventListener(
          "webglcontextlost",
          (e) => {
            if (!alive.current) return;
            e.preventDefault();
            onFail();
          },
          { once: true },
        );
      }}
    >
      {/* Only judge performance once shaders are compiled and the intro is playing. */}
      {ready && entered && !capture && !forcedTier() ? (
        <PerformanceMonitor
          flipflops={2}
          onDecline={() =>
            setTier((t) => {
              if (process.env.NODE_ENV !== "production") console.info(`[zense] quality: ${t.name} → ${stepDown(t).name}`);
              return stepDown(t);
            })
          }
          onFallback={() =>
            setTier((t) => {
              if (process.env.NODE_ENV !== "production") console.info(`[zense] quality fallback: ${t.name} → low`);
              return stepDown(stepDown(t));
            })
          }
        />
      ) : null}
      <Suspense fallback={null}>
        <World tier={tier} target={target} onReady={handleReady} />
        <Post tier={tier} />
      </Suspense>
    </Canvas>
  );
}
