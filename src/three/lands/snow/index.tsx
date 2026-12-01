"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  Matrix4,
  type Mesh,
  PlaneGeometry,
  Quaternion,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { createNoise2D, createNoise3D } from "simplex-noise";
import { palette } from "@/content/site";
import { emitCue, onLandAction } from "@/lib/experience-store";
import { Footprints } from "../../journey/footprints";
import { createGroundSlice } from "../../journey/ground";
import { createRealGroundMaterial, groundSets } from "../../journey/ground-pbr";
import { createRealPropMaterial } from "../../journey/prop-pbr";
import { useLandAssets } from "../../journey/use-land-assets";
import { LandRoot } from "../../journey/land-root";
import { LAND_D, SEAM_Z, groundHeight, pathFrame, pathOffset } from "../../journey/path";
import { journey, landFx } from "../../journey/state";
import type { LandProps } from "../../journey/streamer";
import type { QualityTier } from "../../lib/quality";
import { buildBoulder } from "../../geometry/boulder";
import { createRng } from "../../lib/random";
import { shared } from "../../world";

/**
 * 雪 — the pass. A steep climb onto a narrow ridge in a blizzard, rock
 * breaking through the snow, a vermilion torii half-buried at the crest, and
 * far peaks that show only when the wind tears the whiteout open. Ground,
 * rock and sky are CC0 photo-scans (Poly Haven), streamed with the land.
 */

const SPACING: Record<QualityTier["name"], number> = { high: 0.75, medium: 1, low: 1.4 };
const GUST_COOLDOWN = 6;

const m4 = new Matrix4();
const q = new Quaternion();
const v = new Vector3();
const s = new Vector3();
const UP = new Vector3(0, 1, 0);

/** A torii: two pillars, the upswept kasagi on top, the nuki beam, a centre strut. */
function buildTorii() {
  const parts: BufferGeometry[] = [];
  const add = (g: BufferGeometry, at: [number, number, number], rotZ = 0) => {
    g.applyMatrix4(m4.compose(v.set(...at), q.setFromAxisAngle(new Vector3(0, 0, 1), rotZ), s.set(1, 1, 1)));
    parts.push(g.index ? g.toNonIndexed() : g);
  };
  for (const x of [-1.7, 1.7]) add(new CylinderGeometry(0.15, 0.18, 4.2, 14), [x, 2.1, 0], x * -0.012);
  // The kasagi: a long lintel whose ends sweep upward.
  const kasagi = new BoxGeometry(5.0, 0.26, 0.4, 24, 1, 1);
  const kp = kasagi.attributes.position as BufferAttribute;
  for (let i = 0; i < kp.count; i++) {
    const x = kp.getX(i);
    kp.setY(i, kp.getY(i) + Math.pow(Math.abs(x) / 2.5, 3.2) * 0.32);
  }
  kasagi.computeVertexNormals();
  add(kasagi, [0, 4.32, 0]);
  add(new BoxGeometry(4.3, 0.17, 0.3), [0, 4.06, 0]);
  add(new BoxGeometry(4.0, 0.18, 0.17), [0, 3.3, 0]);
  add(new BoxGeometry(0.2, 0.6, 0.14), [0, 3.68, 0]);
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/** Broken boulders on the ridge, sunk into the snow. */
function buildRocks(count: number) {
  const rng = createRng(611);
  const n3 = createNoise3D(createRng(612).next);
  const parts: BufferGeometry[] = [];
  let guard = 0;
  while (parts.length < count && guard++ < count * 20) {
    const d = rng.range(LAND_D.snow[0] - 4, LAND_D.snow[1] + 6);
    pathFrame(d, v, s);
    const side = rng.next() < 0.5 ? -1 : 1;
    const off = rng.range(2.4, 16);
    const x = v.x - s.z * side * off;
    const z = v.z + s.x * side * off;
    if (pathOffset(x, z) < 2.2) continue;
    const r = rng.range(0.4, 1.6) * (off > 8 ? 1.5 : 1);
    const g = buildBoulder(n3, rng, { detail: r > 1 ? 3 : 2, squash: 0.8 });
    g.applyMatrix4(
      m4.compose(
        v.set(x, groundHeight(x, z) - r * 0.25, z),
        q.setFromAxisAngle(UP, rng.range(0, Math.PI * 2)),
        s.set(r, r * rng.range(0.7, 1.3), r * rng.range(0.8, 1.2)),
      ),
    );
    parts.push(g);
  }
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Far peaks around the pass, mostly lost in the whiteout: each a cone of
 * ridged noise (sharp crests, gullies between them), dense enough to hold
 * the rock and snow textures; they show when the wind tears the cloud open.
 */
function buildPeaks(segments: number) {
  const rng = createRng(733);
  const ridge = createNoise2D(createRng(734).next);
  const parts: BufferGeometry[] = [];
  const center = new Vector3();
  pathFrame((LAND_D.snow[0] + LAND_D.snow[1]) / 2, center, s);
  const ridged = (x: number, z: number) => {
    let sum = 0;
    let amp = 0.55;
    let f = 1.2;
    for (let o = 0; o < 5; o++) {
      const n = 1 - Math.abs(ridge(x * f, z * f));
      sum += n * n * amp;
      amp *= 0.5;
      f *= 2.1;
    }
    return sum;
  };
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + rng.range(-0.25, 0.25);
    const dist = rng.range(75, 120);
    const h = rng.range(40, 78);
    const r = rng.range(34, 54);
    const ox = rng.range(-40, 40);
    const oz = rng.range(-40, 40);
    const g = new PlaneGeometry(2, 2, segments, segments).rotateX(-Math.PI / 2);
    const p = g.attributes.position as BufferAttribute;
    for (let k = 0; k < p.count; k++) {
      const x = p.getX(k);
      const z = p.getZ(k);
      const rr = Math.hypot(x, z);
      const cone = Math.pow(Math.max(0, 1 - rr), 1.35);
      const n = ridged(x * 1.6 + ox, z * 1.6 + oz);
      const y = cone * (0.55 + 0.75 * n) - Math.max(0, rr - 0.9) * 0.3;
      p.setXYZ(k, x * r, y * h, z * r);
    }
    g.computeVertexNormals();
    g.applyMatrix4(
      m4.compose(
        v.set(center.x + Math.cos(a) * dist, center.y - 26, center.z + Math.sin(a) * dist),
        q.setFromAxisAngle(UP, rng.range(0, 6.28)),
        s.set(1, 1, 1),
      ),
    );
    parts.push(g.index ? g.toNonIndexed() : g);
    g.dispose();
  }
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/** Where the torii stands: across the path at the crest, tilted, sunk deep. */
function toriiMatrix() {
  const at = new Vector3();
  const dir = new Vector3();
  pathFrame(LAND_D.snow[0] + 47, at, dir);
  const yaw = Math.atan2(dir.x, dir.z);
  const tilt = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0.07);
  const rot = new Quaternion().setFromAxisAngle(UP, yaw).multiply(tilt);
  return new Matrix4().compose(at.setY(at.y - 0.9), rot, new Vector3(1, 1, 1));
}

export default function SnowLand({ tier }: LandProps) {
  const spacing = SPACING[tier.name];
  const assets = useLandAssets("snow", tier.name, ["floor", "rock"]);
  const world = useMemo(() => {
    const ground = createGroundSlice(SEAM_Z.snow, SEAM_Z.fire, spacing);
    const rocks = buildRocks(tier.name === "low" ? 28 : 48);
    const peaks = buildPeaks(tier.name === "high" ? 84 : tier.name === "medium" ? 60 : 40);
    const torii = buildTorii();
    torii.applyMatrix4(toriiMatrix());
    const rock = groundSets.snow.rock;
    return {
      ground,
      groundMaterial: createRealGroundMaterial("snow"),
      rocks,
      rockMaterial: createRealPropMaterial({
        name: "ZenRidgeRock",
        color: "#B4B4BA",
        roughness: 0.85,
        set: rock,
        scale: 2.6,
        cap: { color: "#E9EBF1", amount: 0.6, roughness: 0.7 },
      }),
      peaks,
      peakMaterial: createRealPropMaterial({
        name: "ZenPeaks",
        color: "#A8A8AE",
        roughness: 0.9,
        set: rock,
        scale: 16,
        cap: { color: "#E4E6EC", amount: 1.35, roughness: 0.75 },
      }),
      torii,
      // Vermilion lacquer, weathered, snow on its beams: the colour stays.
      toriiMaterial: createRealPropMaterial({
        name: "ZenTorii",
        color: palette.torii,
        roughness: 0.55,
        clearcoat: 0.35,
        grain: 0.55,
        keepColor: true,
        cap: { color: "#ECEEF3", amount: 0.95, roughness: 0.7 },
      }),
    };
  }, [spacing, tier.name]);

  useEffect(
    () => () => {
      for (const value of Object.values(world)) value.dispose();
    },
    [world],
  );

  // The peaks belong to the pass: from the burning valley at night they
  // would only stand as black cut-outs against the sky.
  const peaks = useRef<Mesh>(null);
  useFrame(() => {
    if (peaks.current) peaks.current.visible = journey.j < 4.02;
  });

  // The wind: tears the whiteout open for a few seconds.
  useEffect(
    () =>
      onLandAction((land) => {
        if (land !== "snow") return;
        const now = shared.uTime.value;
        if (now - landFx.gust < GUST_COOLDOWN) return;
        landFx.gust = now;
        emitCue("gust", 1);
      }),
    [],
  );

  return (
    <LandRoot id="snow" near={[2.55, 4.45]} version={tier.name} assets={assets}>
      <mesh geometry={world.ground} material={world.groundMaterial} receiveShadow />
      <mesh geometry={world.rocks} material={world.rockMaterial} castShadow receiveShadow />
      <mesh ref={peaks} geometry={world.peaks} material={world.peakMaterial} />
      <mesh geometry={world.torii} material={world.toriiMaterial} castShadow receiveShadow />
      <Footprints from={LAND_D.snow[0] - 2} to={LAND_D.snow[1] + 4} step={0.575} hollow={0.58} rim={1.08} />
    </LandRoot>
  );
}
