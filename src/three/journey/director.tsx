"use client";

import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { MathUtils, PerspectiveCamera, Vector3 } from "three";
import { live } from "@/lib/experience-store";
import { VEIL_CUT, band } from "@/lib/journey";
import { framing } from "../lib/framing";
import { shared } from "../world";
import { PATH_END_D, pathFrame, walkHeight } from "./path";
import { journey } from "./state";

/**
 * Camera choreography for the whole journey. GSAP and the scroll only write
 * progress values (`live.intro.camera`, journey time); the director is the
 * single writer of the camera transform. It composes:
 *
 * - the hero: intro swing and resting frame (unchanged from the hero build);
 * - the pull-back: away from the island across the water and up into the
 *   storm deck, where a cut inside the cloud veil carries it to the ronin;
 * - the lands: a calm follow from behind him, keyframed in his own frame
 *   (over a shoulder, or pulled back to show the land ahead), eased so the
 *   scroll never jolts it;
 * - damped pointer parallax (fine pointers) or a slow drift (touch).
 */

type V3 = [number, number, number];
/**
 * A shot: camera offset and look target in a frame on the ronin's path. By
 * default that frame moves with him; `at` pins it to a fixed distance along
 * the path (the camera stays put while he walks through it). `hero` is the
 * hero's own frame of the island, in the world (the journey ends where it
 * began, with him home in it).
 */
type Shot = { j: number; pos: V3; look: V3; at?: number; hero?: boolean };

/** Island side, relative to the hero frame (x, height above it, distance behind it). */
const PULL_BACK: Shot[] = [
  { j: 0.6, pos: [0, 2.6, 16], look: [0, 2.4, -14] },
  { j: 1.0, pos: [0, 8.5, 62], look: [0, 4.5, -32] },
  { j: 1.24, pos: [0, 25, 112], look: [0, 21, -40] },
  { j: VEIL_CUT, pos: [0, 44, 152], look: [0, 45, 0] },
];

/**
 * The lands, in the ronin's frame: [right, up, back]; negative z looks ahead
 * of him. One calm camera language for the whole walk: always behind him,
 * a little to one side, over his shoulder or pulled back to show the land
 * ahead; never in front of him, never round his side. Shots change slowly
 * (a few per land, far apart) and only drift: distance, height, and which
 * shoulder. The landmarks (the torii, the coast, the island) come into view
 * ahead of him rather than the camera flying round to meet them.
 */
const STORM: Shot[] = [
  // 雨 — down through the clouds into the bamboo, settling in behind him.
  { j: VEIL_CUT, pos: [0, 34, 30], look: [0, 4, -24] },
  { j: 1.72, pos: [0.3, 21, 15], look: [0, 0.8, -6] },
  { j: 1.9, pos: [0.4, 6.5, 9.5], look: [0, 1.3, -8] },
  { j: 2.1, pos: [-0.9, 2.6, 6.4], look: [0.2, 1.5, -10] },
  { j: 2.5, pos: [0.9, 2.3, 5.6], look: [-0.2, 1.5, -10] },
  { j: 2.85, pos: [0.3, 3.4, 8.5], look: [0, 2.6, -16] },
  // 雪 — up onto the ridge; the torii rises ahead and he walks through it.
  { j: 3.15, pos: [0.8, 3.2, 8], look: [0, 3.2, -16] },
  { j: 3.5, pos: [-0.7, 2.3, 6], look: [0.2, 2.0, -12] },
  { j: 3.82, pos: [0.3, 2.3, 6.5], look: [0, 2.4, -12] },
  { j: 3.97, pos: [0.4, 3.2, 8], look: [0, 0, -26] },
  // 火 — down off the pass into the burning valley.
  { j: 4.2, pos: [0.8, 2.8, 7.5], look: [0, 1.2, -14] },
  { j: 4.55, pos: [-0.9, 2.1, 5.6], look: [0.2, 1.4, -10] },
  { j: 4.88, pos: [0.6, 2.4, 6.8], look: [0, 1.4, -16] },
  // 灰 — the dead plain under falling ash, the smothered sun ahead.
  { j: 5.15, pos: [0.6, 3.2, 8.5], look: [0, 1.8, -18] },
  { j: 5.5, pos: [-0.8, 2.3, 6.2], look: [0.2, 1.6, -12] },
  { j: 5.78, pos: [-0.6, 4.6, 11], look: [0, 2.6, -40] },
  { j: 5.94, pos: [0, 4.0, 12], look: [0, 3.0, -40] },
  // 島 — the coast at dawn, the shallows, the island.
  { j: 6.06, pos: [0.8, 4.2, 10.5], look: [0, 0.8, -28] },
  { j: 6.22, pos: [0.6, 1.5, 5.8], look: [0, 1.1, -20] },
  { j: 6.36, pos: [-0.5, 1.2, 5.0], look: [0.1, 1.0, -12] },
  { j: 6.46, pos: [0.4, 2.2, 6.8], look: [0, 1.6, -9] },
  // At the tree: he stops, kneels, lays down the sword, sits (still from behind).
  { j: 6.54, pos: [-1.0, 1.5, 4.2], look: [0.2, 1.1, -1.0], at: PATH_END_D },
  { j: 6.64, pos: [1.0, 1.4, 3.8], look: [-0.1, 0.8, -0.8], at: PATH_END_D },
  { j: 6.72, pos: [-0.4, 1.9, 6.4], look: [0.1, 1.6, -3], at: PATH_END_D },
  // And the camera lets him be: back to the very first frame, the island at
  // dawn with ZENSE beyond, and him beneath the blossoms.
  { j: 6.86, pos: [0, 0, 0], look: [0, 0, 0], hero: true },
  { j: 7.0, pos: [0, 0, 0], look: [0, 0, 0], hero: true },
];

const smooth = (t: number) => t * t * (3 - 2 * t);

function sample(shots: Shot[], j: number, pos: Vector3, look: Vector3) {
  if (j <= shots[0].j) {
    pos.fromArray(shots[0].pos);
    look.fromArray(shots[0].look);
    return;
  }
  let i = 0;
  while (i < shots.length - 2 && j >= shots[i + 1].j) i++;
  const a = shots[i];
  const b = shots[i + 1];
  const t = smooth(Math.min(1, Math.max(0, (j - a.j) / (b.j - a.j))));
  pos.set(
    a.pos[0] + (b.pos[0] - a.pos[0]) * t,
    a.pos[1] + (b.pos[1] - a.pos[1]) * t,
    a.pos[2] + (b.pos[2] - a.pos[2]) * t,
  );
  look.set(
    a.look[0] + (b.look[0] - a.look[0]) * t,
    a.look[1] + (b.look[1] - a.look[1]) * t,
    a.look[2] + (b.look[2] - a.look[2]) * t,
  );
}

// Scratch vectors (one director per page; nothing is allocated per frame).
const introPos = new Vector3();
const introTgt = new Vector3();
const heroPos = new Vector3();
const heroTgt = new Vector3();
const shotPos = new Vector3();
const shotLook = new Vector3();
const pos = new Vector3();
const tgt = new Vector3();
const feet = new Vector3();
const ahead = new Vector3();
const UP = new Vector3(0, 1, 0);
const frameFeet = new Vector3();
const frameAhead = new Vector3(0, 0, -1);
const viewDir = new Vector3();
const camRight = new Vector3();

const posA = new Vector3();
const posB = new Vector3();
const lookA = new Vector3();
const lookB = new Vector3();
const pinFeet = new Vector3();
const pinAhead = new Vector3();
const shotRight = new Vector3();

/** A shot's camera position and target in the world. Negative z is ahead of him. */
function shotWorld(shot: Shot, widen: number, lift: number, outPos: Vector3, outLook: Vector3) {
  if (shot.hero) {
    outPos.copy(heroPos);
    outLook.copy(heroTgt);
    return;
  }
  let base = frameFeet;
  let fwd = frameAhead;
  if (shot.at !== undefined) {
    pathFrame(shot.at, pinFeet, pinAhead);
    base = pinFeet;
    fwd = pinAhead;
  }
  shotRight.crossVectors(fwd, UP).normalize();
  outPos
    .copy(base)
    .addScaledVector(shotRight, shot.pos[0] * widen)
    .addScaledVector(UP, shot.pos[1] * lift)
    .addScaledVector(fwd, -shot.pos[2] * widen);
  outLook
    .copy(base)
    .addScaledVector(shotRight, shot.look[0])
    .addScaledVector(UP, shot.look[1])
    .addScaledVector(fwd, -shot.look[2]);
}

export function Director({ capture }: { capture: boolean }) {
  const motion = useRef({ px: 0, py: 0, aspect: 0, fov: 0, pos: new Vector3(), tgt: new Vector3(), ready: false });

  useFrame((state, delta) => {
    const camera = state.camera as PerspectiveCamera;
    const m = motion.current;
    const dt = Math.min(delta, 0.1);
    const aspect = state.size.width / Math.max(1, state.size.height);
    const frame = framing(aspect);
    const p = frame.portrait;
    const d = frame.dist;
    const j = journey.j;

    // Hero frame and intro (as built for the hero).
    heroPos.set(0, frame.height, d);
    heroTgt.set(0, frame.height + Math.tan(frame.pitch) * (d + 6), -6);
    introPos.set(-5.2, 0.9, d + 10);
    introTgt.set(0, 2.2, -2);
    const intro = capture ? 1 : live.intro.camera;
    pos.lerpVectors(introPos, heroPos, intro);
    tgt.lerpVectors(introTgt, heroTgt, intro);

    let fov = frame.fov;
    let reach = d;

    if (j >= VEIL_CUT) {
      // The lands: shots in the ronin's frame (smoothed so turns don't
      // jitter) or pinned to a place on his path, blended in world space.
      pathFrame(journey.d, feet, ahead);
      const kf = 1 - Math.exp(-dt * 4);
      frameFeet.lerp(feet, frameFeet.lengthSq() === 0 || capture ? 1 : kf);
      frameAhead.lerp(ahead, capture ? 1 : kf).normalize();
      const widen = 1 + p * 0.5;
      const lift = 1 + p * 0.25;
      let i = 0;
      while (i < STORM.length - 2 && j >= STORM[i + 1].j) i++;
      const a = STORM[i];
      const b = STORM[i + 1];
      const t = j <= a.j ? 0 : smooth(Math.min(1, (j - a.j) / (b.j - a.j)));
      shotWorld(a, widen, lift, posA, lookA);
      shotWorld(b, widen, lift, posB, lookB);
      pos.lerpVectors(posA, posB, t);
      tgt.lerpVectors(lookA, lookB, t);
      // Never inside a hill: keep the lens clear of the ground wherever it is.
      const floor = walkHeight(pos.x, pos.z) + 0.7;
      if (pos.y < floor) pos.y = floor;
      // Home: the lens narrows back to the hero's as the camera returns to its frame.
      fov = MathUtils.lerp(48 + p * 14, frame.fov, band(j, 6.7, 6.84));
      reach = pos.distanceTo(frameFeet);
    } else if (j > 0.12) {
      // Island side: retreat across the water and rise into the storm deck.
      const k = band(j, 0.12, PULL_BACK[0].j);
      sample(PULL_BACK, j, shotPos, shotLook);
      shotPos.set(shotPos.x, frame.height + shotPos.y, d + shotPos.z);
      if (j < PULL_BACK[0].j) {
        shotPos.lerpVectors(pos, shotPos, k);
        shotLook.lerpVectors(tgt, shotLook, k);
      }
      pos.copy(shotPos);
      tgt.copy(shotLook);
      fov = MathUtils.lerp(frame.fov, 48 + p * 14, band(j, 0.9, VEIL_CUT));
      reach = d + shotPos.z;
    }

    if (Math.abs(fov - m.fov) > 0.01 || aspect !== m.aspect) {
      m.aspect = aspect;
      m.fov = fov;
      camera.fov = fov;
      camera.near = 0.1;
      camera.far = 1200;
      camera.updateProjectionMatrix();
    }

    // Pointer parallax (fine pointers) or a slow breathing drift (touch),
    // scaled to how far the camera is from what it frames.
    let px = 0;
    let py = 0;
    if (!capture) {
      if (live.coarsePointer) {
        const t = shared.uTime.value;
        px = Math.sin(t * 0.13) * 0.5;
        py = Math.sin(t * 0.09) * 0.3;
      } else if (live.pointer.active) {
        px = live.pointer.x;
        py = live.pointer.y;
      }
    }
    const k = 1 - Math.exp(-dt * 2.4);
    m.px += (px - m.px) * k;
    m.py += (py - m.py) * k;
    const amount = Math.min(1, reach / 18);
    viewDir.subVectors(tgt, pos).normalize();
    camRight.crossVectors(viewDir, UP).normalize();
    pos.addScaledVector(camRight, m.px * 0.75 * amount);
    pos.y += m.py * 0.32 * amount;
    tgt.addScaledVector(camRight, m.px * 0.22 * amount);
    tgt.y += m.py * 0.12 * amount;

    // In the lands the camera eases toward its shot (about a third of a
    // second behind), so quick flicks of the scroll never jolt it; long
    // jumps (the rail, the cut in the veil) still cut straight there.
    if (j >= VEIL_CUT && !capture && m.ready) {
      const far = pos.distanceToSquared(m.pos) > 30 * 30;
      const e = far ? 1 : 1 - Math.exp(-dt * 3.2);
      m.pos.lerp(pos, e);
      m.tgt.lerp(tgt, e);
    } else {
      m.pos.copy(pos);
      m.tgt.copy(tgt);
    }
    m.ready = true;

    camera.position.copy(m.pos);
    camera.lookAt(m.tgt);
  });

  return null;
}
