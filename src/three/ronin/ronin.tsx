"use client";

import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  LatheGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Skeleton,
  SkinnedMesh,
  SphereGeometry,
  Vector2,
  Vector3,
  type Material,
  type Object3D,
} from "three";
import { emitFootfall } from "@/lib/experience-store";
import { VEIL_CUT, band } from "@/lib/journey";
import { atmosphere } from "../journey/atmosphere";
import { cut } from "../journey/fx";
import { pathFrame } from "../journey/path";
import { journey, landFx } from "../journey/state";
import { shared } from "../world";
import { CYCLE_LENGTH, MAX_CADENCE } from "./gait";
import { applyPose } from "./pose";
import { createBodyMaterial, createBones, loadRoninBody, type RoninBodyData } from "./body";
import { createRoninMaterial, roninUniforms } from "./materials";

/**
 * The ronin: a body sculpted in code (scripts/build-ronin.mjs: head, ink
 * kimono, the red obi, wide pleated hakama, sleeves and hands, tabi and
 * straw sandals) skinned to a small skeleton, with a straw kasa, the obi's
 * tails, and a katana in his obi with his left hand on the hilt. Posed every
 * frame (src/three/ronin/pose.ts) from the gait, the weather and the lands'
 * moments:
 *
 * - rain: the hat bows; lightning lifts his head;
 * - snow: shorter, high steps; the right arm raised against the blizzard
 *   (lowered to look when the wind clears the whiteout);
 * - fire: the hat dips against the heat;
 * - ash: a weary walk; the katana drawn in one cut and sheathed again;
 * - home: he straightens at dawn, kneels beneath the sakura, lays the katana
 *   down on the sand before him and sits (all scrubbed with the scroll).
 */

export type Rig = {
  root: Group;
  hips: Object3D;
  torso: Object3D;
  thighL: Object3D;
  thighR: Object3D;
  kneeL: Object3D;
  kneeR: Object3D;
  footL: Object3D;
  footR: Object3D;
  shoulderR: Object3D;
  elbowR: Object3D;
  shoulderL: Object3D;
  elbowL: Object3D;
  head: Object3D;
  hilt: Group;
  katanaWorn: Group;
  katanaLaid: Group;
  sword: Group;
  trail: Mesh;
  dispose: () => void;
};

/** A crescent ribbon in front of him at chest height: the path of the cut. */
function slashGeometry() {
  const segs = 40;
  const inner = 0.85;
  const outer = 1.25;
  const pos: number[] = [];
  const along: number[] = [];
  const across: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    // From his left (θ = π) round the front to his right (θ = 0).
    const th = Math.PI - 0.25 - t * (Math.PI - 0.5);
    for (const [r, a] of [
      [inner, 0],
      [outer, 1],
    ] as const) {
      pos.push(Math.cos(th) * r, -0.08 * Math.sin(t * Math.PI), -Math.sin(th) * r);
      along.push(t);
      across.push(a);
    }
    if (i < segs) {
      const k = i * 2;
      index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("aAlong", new BufferAttribute(new Float32Array(along), 1));
  g.setAttribute("aAcross", new BufferAttribute(new Float32Array(across), 1));
  g.setIndex(index);
  return g;
}

/** The kasa: a wide, shallow cone of woven straw, a little convex, with a rolled rim. */
function kasaGeometry() {
  const profile: [number, number][] = [
    [0.001, 0.205],
    [0.03, 0.198],
    [0.07, 0.178],
    [0.12, 0.146],
    [0.18, 0.106],
    [0.24, 0.068],
    [0.3, 0.033],
    [0.34, 0.012],
    [0.356, 0.002],
    [0.358, -0.006],
    [0.35, -0.004],
  ];
  return new LatheGeometry(
    profile.map(([r, y]) => new Vector2(r, y)),
    64,
  );
}

/**
 * A short travelling cape over his shoulders and back, open in front, its
 * hem ragged (the material tears it). Heavier folds toward the hem; uv.y is
 * 1 at the collar and 0 at the hem, where the cloth moves most.
 */
function capeGeometry() {
  const cols = 56;
  const rows = 20;
  const th0 = -2.05;
  const th1 = 2.05;
  const top = 1.435;
  const bottom = 0.99;
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    const y = top - v * (top - bottom);
    const spread = Math.pow(v, 0.7);
    const rx = 0.205 + spread * 0.16;
    const rz = 0.135 + spread * 0.11;
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const th = th0 + u * (th1 - th0);
      const fold = Math.sin(th * 7.5 + Math.sin(th * 2.3) * 1.4) * 0.016 * v + Math.sin(th * 17) * 0.004 * v;
      // Over the shoulders it lies on them; down the back it hangs free.
      const sx = Math.sin(th);
      const cz = Math.cos(th);
      pos.push(sx * (rx + fold), y - (1 - v) * 0.02 * Math.abs(sx), cz * (rz + fold) + 0.012);
      uv.push(u, 1 - v);
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * (cols + 1) + c;
      const b = a + cols + 1;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

export function buildRonin(data: RoninBodyData, opts: { cape?: boolean } = {}): Rig {
  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];
  const geo = <T extends BufferGeometry>(g: T) => {
    geometries.push(g);
    return g;
  };
  const mat = <T extends Material>(m: T) => {
    materials.push(m);
    return m;
  };

  const cloth = mat(createRoninMaterial("cloth"));
  const solid = mat(createRoninMaterial("solid"));
  const straw = mat(createRoninMaterial("straw"));
  const sashKnot = mat(createRoninMaterial("red", { sway: 0 }));
  const sashTail = mat(createRoninMaterial("red", { sway: 1 }));
  const lacquer = mat(createRoninMaterial("lacquer"));
  const steel = mat(createRoninMaterial("steel"));

  const mesh = (g: BufferGeometry, m: Material, at?: [number, number, number]) => {
    const o = new Mesh(g, m);
    if (at) o.position.set(...at);
    return o;
  };
  const joint = (at: [number, number, number]) => {
    const g = new Group();
    g.position.set(...at);
    return g;
  };

  const root = new Group();
  root.name = "ronin";

  // The sculpted body (scripts/build-ronin.mjs), skinned to his joints.
  const bones = createBones(data.header);
  const b = bones.byName;
  root.add(bones.root);
  const body = new SkinnedMesh(data.geometry, mat(createBodyMaterial()));
  body.name = "ronin-body";
  root.add(body);
  root.updateMatrixWorld(true);
  body.bind(new Skeleton(bones.list));

  const hips = b.hips;
  const torso = b.torso;
  const head = b.head;
  const shoulderR = b.shoulderR;
  const elbowR = b.elbowR;
  const shoulderL = b.shoulderL;
  const elbowL = b.elbowL;

  // The kasa, riding on his head.
  const kasa = mesh(geo(kasaGeometry()), straw, [0, 0.165, -0.004]);
  kasa.rotation.x = -0.05;
  head.add(kasa);

  // A short travelling cape over the shoulders: off (the kimono, the obi and
  // its tails read better from behind); kept as an option for the preview.
  if (opts.cape === true) {
    const cape = mesh(geo(capeGeometry()), cloth, [0, -0.92, 0]);
    torso.add(cape);
  }

  // The obi's knot at the back, and its two tails: the one red you can
  // follow through every storm, even from behind.
  const knot = mesh(geo(new SphereGeometry(0.045, 14, 10)), sashKnot, [-0.085, 0.05, 0.152]);
  knot.scale.set(1.25, 0.8, 0.55);
  torso.add(knot);
  const tailGeo = geo(new PlaneGeometry(0.075, 0.48, 1, 10).translate(0, -0.24, 0));
  for (const [x, rot, z] of [
    [-0.07, 0.1, 0.158],
    [-0.115, -0.08, 0.152],
  ] as const) {
    const tail = mesh(tailGeo, sashTail, [x, 0.03, z]);
    tail.rotation.set(-0.12, 0, rot);
    torso.add(tail);
  }

  // The drawn katana, held in the right hand (hidden until he draws).
  const sword = joint([0, -0.3, -0.01]);
  const grip = mesh(geo(new CylinderGeometry(0.019, 0.019, 0.24, 8)), solid, [0, 0.02, 0]);
  const guard = mesh(geo(new CylinderGeometry(0.044, 0.044, 0.01, 18)), lacquer, [0, -0.1, 0]);
  const bladeGeo = geo(new BoxGeometry(0.008, 0.74, 0.028, 1, 16, 1).translate(0, -0.48, 0));
  const bp = bladeGeo.attributes.position as BufferAttribute;
  for (let i = 0; i < bp.count; i++) {
    const t = (-bp.getY(i) - 0.11) / 0.74;
    // A gentle curve (sori), and a point.
    bp.setZ(i, bp.getZ(i) * (1 - Math.max(0, t - 0.9) * 8) - t * t * 0.05);
  }
  bladeGeo.computeVertexNormals();
  sword.add(grip, guard, mesh(bladeGeo, steel));
  sword.visible = false;
  elbowR.add(sword);

  // The katana through the obi on his left: scabbard trailing back and down, hilt forward.
  const katana = joint([-0.175, 0.06, -0.06]);
  katana.rotation.set(0.38, 0.16, 0);
  const sayaGeo = geo(new CylinderGeometry(0.019, 0.016, 0.78, 10));
  const saya = mesh(sayaGeo, lacquer, [0, 0, 0.39]);
  saya.rotation.x = Math.PI / 2;
  saya.scale.set(1, 1, 1.35);
  const hilt = new Group();
  const tsukaGeo = geo(new CylinderGeometry(0.018, 0.018, 0.25, 10));
  const tsuka = mesh(tsukaGeo, solid, [0, 0, -0.145]);
  tsuka.rotation.x = Math.PI / 2;
  const tsubaGeo = geo(new CylinderGeometry(0.042, 0.042, 0.01, 18));
  const tsuba = mesh(tsubaGeo, lacquer, [0, 0, -0.015]);
  tsuba.rotation.x = Math.PI / 2;
  hilt.add(tsuka, tsuba);
  katana.add(saya, hilt);
  hips.add(katana);

  // The same katana, laid on the sand across his path beneath the tree.
  const laid = joint([-0.3, 0.03, -0.5]);
  laid.rotation.set(0, Math.PI / 2, 0);
  const laidSaya = mesh(sayaGeo, lacquer, [0, 0, 0.39]);
  laidSaya.rotation.x = Math.PI / 2;
  laidSaya.scale.set(1, 1, 1.35);
  const laidTsuka = mesh(tsukaGeo, solid, [0, 0, -0.145]);
  laidTsuka.rotation.x = Math.PI / 2;
  const laidTsuba = mesh(tsubaGeo, lacquer, [0, 0, -0.015]);
  laidTsuba.rotation.x = Math.PI / 2;
  laid.add(laidSaya, laidTsuka, laidTsuba);
  laid.visible = false;
  root.add(laid);

  // The cut's trail, at chest height in front of him.
  const trailMat = mat(
    new ShaderMaterial({
      name: "ZenSlash",
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: AdditiveBlending,
      uniforms: { uSweep: { value: 0 }, uAlpha: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute float aAlong;
        attribute float aAcross;
        varying float vAlong;
        varying float vAcross;
        void main() {
          vAlong = aAlong;
          vAcross = aAcross;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uSweep;
        uniform float uAlpha;
        varying float vAlong;
        varying float vAcross;
        void main() {
          // Bright at the leading edge, thinning to a tail behind it.
          float lead = uSweep - vAlong;
          if (lead < 0.0) discard;
          float tail = exp(-lead * 3.5);
          float edge = smoothstep(0.0, 0.35, vAcross) * (1.0 - smoothstep(0.55, 1.0, vAcross));
          float a = tail * edge * uAlpha;
          gl_FragColor = vec4(vec3(0.95, 0.97, 1.0) * a * 1.6, a);
        }
      `,
    }),
  );
  const trail = mesh(geo(slashGeometry()), trailMat, [0, 1.22, 0]);
  trail.visible = false;
  root.add(trail);

  root.traverse((o) => {
    o.frustumCulled = false;
    // He casts a shadow on the lands' ground (the trail and drawn blade are too thin to matter).
    if ((o as Mesh).isMesh && o !== trail) o.castShadow = true;
  });

  return {
    root,
    hips,
    torso,
    thighL: b.thighL,
    thighR: b.thighR,
    kneeL: b.kneeL,
    kneeR: b.kneeR,
    footL: b.footL,
    footR: b.footR,
    shoulderR,
    elbowR,
    shoulderL,
    elbowL,
    head,
    hilt,
    katanaWorn: katana,
    katanaLaid: laid,
    sword,
    trail,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

// Scratch (one ronin per page).
const feet = new Vector3();
const ahead = new Vector3();
const rightV = new Vector3();

export function Ronin({ capture }: { capture: boolean }) {
  const holder = useRef<Group>(null);
  const rig = useRef<Rig | null>(null);
  const sim = useRef({ phase: 0.18, lastD: 0, walk: 0, look: 0, lastFlash: 0, step: 0, cutDone: -1 });

  useEffect(() => {
    let r: Rig | null = null;
    let cancelled = false;
    void loadRoninBody().then((data) => {
      if (cancelled) return;
      r = buildRonin(data);
      rig.current = r;
      holder.current?.add(r.root);
    });
    return () => {
      cancelled = true;
      if (r) {
        r.root.removeFromParent();
        r.dispose();
      }
      rig.current = null;
    };
  }, []);

  useFrame((_, delta) => {
    const r = rig.current;
    if (!r) return;
    const dt = Math.min(delta, 0.1);
    const s = sim.current;
    const j = journey.j;
    const visible = j >= VEIL_CUT;
    r.root.visible = visible;
    if (!visible) {
      s.lastD = journey.d;
      return;
    }

    pathFrame(journey.d, feet, ahead);
    r.root.position.copy(feet);
    r.root.rotation.y = Math.atan2(-ahead.x, -ahead.z);

    // Gait phase follows the distance walked, within a believable cadence.
    // Deep snow and weariness both shorten the stride.
    const snowW = band(j, 2.98, 3.14) * (1 - band(j, 3.88, 4.02));
    const ashW = band(j, 5.0, 5.15) * (1 - band(j, 6.15, 6.45));
    const cycle = CYCLE_LENGTH - 0.35 * snowW - 0.2 * ashW;
    const dd = journey.d - s.lastD;
    s.lastD = journey.d;
    const maxStep = MAX_CADENCE * dt;
    if (!capture) s.phase += Math.max(-maxStep, Math.min(maxStep, dd / cycle));
    const target = capture ? 1 : Math.min(1, Math.max(0, (Math.abs(journey.speed) - 0.08) / 0.8));
    s.walk += (target - s.walk) * (1 - Math.exp(-dt * (target > s.walk ? 6 : 2.5)));

    // Footfalls: each time a foot passes under him while walking.
    const step = Math.floor(s.phase * 2);
    if (step !== s.step) {
      s.step = step;
      if (s.walk > 0.4 && !capture) emitFootfall(s.walk, Math.max(0, -feet.y));
    }

    // Lightning makes him lift his head toward the sky, then settle.
    const flash = shared.uFlash.value;
    if (flash > s.lastFlash + 0.25) s.look = 1;
    s.lastFlash = flash;
    s.look = Math.max(0, s.look - dt * 0.55);

    const t = shared.uTime.value;
    const drawAge = capture ? 100 : t - landFx.draw;
    const result = applyPose(r, {
      phase: s.phase,
      walk: s.walk,
      time: t,
      j,
      lookUp: Math.sin(Math.min(1, s.look) * Math.PI * 0.5),
      clearing: atmosphere.clearing,
      gust: atmosphere.gust,
      precip: atmosphere.precip,
      drawAge,
      capture,
    });

    // The cut itself: the trail sweeps, and the ash is thrown aside.
    if (result.drawing) {
      const sweep = Math.min(1, Math.max(0, (drawAge - 0.13) / 0.17));
      const trailMat = r.trail.material as ShaderMaterial;
      trailMat.uniforms.uSweep.value = sweep * 1.15;
      trailMat.uniforms.uAlpha.value = drawAge < 0.3 ? 1 : Math.max(0, 1 - (drawAge - 0.3) / 0.28);
      r.trail.visible = drawAge > 0.12 && drawAge < 0.6;
      if (drawAge > 0.2 && s.cutDone !== landFx.draw) {
        s.cutDone = landFx.draw;
        cut.position.copy(feet).addScaledVector(ahead, 1.0);
        cut.position.y += 1.2;
        cut.time = t;
      }
    } else {
      r.trail.visible = false;
    }

    // Shared cloth uniforms: stride, and the wind in his own frame.
    rightV.set(-ahead.z, 0, ahead.x);
    const wx = shared.uWind.value.x * 3 + atmosphere.gust * 1.3 + atmosphere.driftX * 0.12;
    const wz = shared.uWind.value.y * 3 + atmosphere.gust * 0.5 + atmosphere.driftZ * 0.12;
    roninUniforms.uWindLocal.value.set(wx * rightV.x + wz * rightV.z, -(wx * ahead.x + wz * ahead.z));
    // Even a gale streams the cloth rather than turning it into a sail.
    const windLen = roninUniforms.uWindLocal.value.length();
    if (windLen > 1.6) roninUniforms.uWindLocal.value.multiplyScalar(1.6 / windLen);
    roninUniforms.uPhase.value = s.phase;
    roninUniforms.uWalk.value = s.walk;
  });

  return <group ref={holder} />;
}
