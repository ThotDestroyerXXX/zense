import { MathUtils, Quaternion, Vector3, type Object3D } from "three";
import { band } from "@/lib/journey";
import { bracePose, emptyPose, mixPose, walkPose } from "./gait";
import type { Rig } from "./ronin";

/**
 * Poses the ronin for one frame from a plain description of the moment (so
 * the dev preview can freeze any moment and the scene and preview share one
 * motion). Legs and spine are driven directly; the arms that must reach
 * something (his left hand to the hilt, his right to his face in the
 * blizzard, to the sand to lay the sword down, to his thighs when seated)
 * are solved with two-bone IK in the torso's frame.
 */

export type PoseInput = {
  /** Gait phase (cycles); 0.5 per step. */
  phase: number;
  /** 0 standing, 1 walking. */
  walk: number;
  /** Seconds (breathing, idle sway). */
  time: number;
  /** Journey time: which land he is in, and the arrival's sequence. */
  j: number;
  /** 0..1: lifting his head toward the lightning. */
  lookUp: number;
  /** 0..1: the snow land's gust has torn the whiteout open. */
  clearing: number;
  /** Base wind (leans him into it). */
  gust: number;
  /** Rain and sleet (bows his head). */
  precip: number;
  /** Seconds since he began to draw the katana (large: not drawing). */
  drawAge: number;
  /** Poster capture: a settled, readable pose. */
  capture: boolean;
};

export type PoseResult = { drawing: boolean; drawn: boolean; drawAge: number };

/**
 * The draw, in seconds since it began: arm (shoulder x, z; elbow) and torso
 * twist (positive turns his chest to his left).
 */
export const DRAW_KEYS: { t: number; sx: number; sz: number; el: number; tw: number }[] = [
  { t: 0, sx: 0.06, sz: 0.1, el: 0.3, tw: 0 },
  // Reach across to the hilt at his left hip (the hand is placed by IK)…
  { t: 0.12, sx: 0.9, sz: -0.5, el: 1.45, tw: 0.3 },
  // …the cut: out of the scabbard in one sweep round to his right, the arm
  // at full reach out to the side at chest height (the trail's arc)…
  { t: 0.3, sx: 0.9, sz: 1.2, el: 0.1, tw: -0.3 },
  // …the chiburi: the blade flicked down to his right side and held there,
  // point low (zanshin)…
  { t: 0.48, sx: 0.5, sz: 0.75, el: 0.15, tw: -0.2 },
  { t: 0.78, sx: 0.48, sz: 0.72, el: 0.18, tw: -0.16 },
  // …the blade back into the scabbard at his hip (IK again)…
  { t: 0.98, sx: 0.9, sz: -0.5, el: 1.45, tw: 0.2 },
  // …and the hand back to rest.
  { t: 1.25, sx: 0.06, sz: 0.1, el: 0.3, tw: 0 },
];
/** While the drawn blade is in his hand. */
const DRAWN_FROM = 0.12;
const DRAWN_TO = 0.97;
const WRIST_UP = 0.3;
const ramp = (x: number, a: number, b: number) => MathUtils.clamp((x - a) / (b - a), 0, 1);
export const DRAW_END = DRAW_KEYS[DRAW_KEYS.length - 1].t;

function drawPose(age: number) {
  let i = 0;
  while (i < DRAW_KEYS.length - 2 && age >= DRAW_KEYS[i + 1].t) i++;
  const a = DRAW_KEYS[i];
  const b = DRAW_KEYS[i + 1];
  const k = MathUtils.clamp((age - a.t) / (b.t - a.t), 0, 1);
  const e = k * k * (3 - 2 * k);
  return { sx: a.sx + (b.sx - a.sx) * e, sz: a.sz + (b.sz - a.sz) * e, el: a.el + (b.el - a.el) * e, tw: a.tw + (b.tw - a.tw) * e };
}

const mixf = (a: number, b: number, t: number) => a + (b - a) * t;

/* ------------------------------------------------------------- IK */

const UPPER = 0.3;
const LOWER = 0.3;
const _to = new Vector3();
const _p = new Vector3();
const _e = new Vector3();
const _pole = new Vector3();
const _q1 = new Quaternion();
const _q2 = new Quaternion();
const _fk = new Quaternion();
const _ik = new Quaternion();

/**
 * Two-bone IK for an arm: the shoulder turns and the elbow (a hinge about
 * its local x) bends so the palm reaches `target` (in the shoulder's parent
 * frame, the torso), the elbow pointing toward `pole`. Blended over the
 * arm's current (FK) pose by `weight`.
 */
function reach(shoulder: Object3D, elbow: Object3D, target: Vector3, pole: Vector3, weight: number) {
  if (weight <= 0.001) return;
  _to.subVectors(target, shoulder.position);
  const d = MathUtils.clamp(_to.length(), 0.12, UPPER + LOWER - 0.002);
  _to.normalize();
  const inner = Math.acos(MathUtils.clamp((UPPER * UPPER + LOWER * LOWER - d * d) / (2 * UPPER * LOWER), -1, 1));
  const flex = Math.PI - inner;
  // Where the palm is in the shoulder's own frame with that bend.
  _p.set(0, -UPPER - LOWER * Math.cos(flex), -LOWER * Math.sin(flex)).normalize();
  _q1.setFromUnitVectors(_p, _to);
  // Turn about the reach so the elbow points toward the pole.
  _e.set(0, -UPPER, 0).applyQuaternion(_q1);
  _e.addScaledVector(_to, -_e.dot(_to));
  _pole.copy(pole).addScaledVector(_to, -pole.dot(_to));
  let twist = 0;
  if (_e.lengthSq() > 1e-8 && _pole.lengthSq() > 1e-8) {
    _e.normalize();
    _pole.normalize();
    twist = Math.atan2(_to.dot(_e.clone().cross(_pole)), _e.dot(_pole));
  }
  _q2.setFromAxisAngle(_to, twist);
  _ik.copy(_q2).multiply(_q1);
  _fk.copy(shoulder.quaternion);
  shoulder.quaternion.copy(_fk).slerp(_ik, weight);
  elbow.rotation.x = mixf(elbow.rotation.x, flex, weight);
}

/* ------------------------------------------------------------- pose */

const walk = emptyPose();
const brace = emptyPose();
const pose = emptyPose();
const hiltWorld = new Vector3();
const target = new Vector3();
const POLE_L = new Vector3(-1, -0.35, 0.45);
const POLE_R = new Vector3(1, -0.35, 0.45);
const POLE_SHIELD = new Vector3(1, -0.6, -0.1);
const THIGH_L = new Vector3(-0.12, 0.05, -0.27);
const THIGH_R = new Vector3(0.12, 0.05, -0.27);
const FACE = new Vector3(0.05, 0.72, -0.2);
const POLE_DRAW = new Vector3(1, -0.2, 0.6);
const GRIP = new Vector3(0, 0, -0.1);

export function applyPose(r: Rig, p: PoseInput): PoseResult {
  const j = p.j;
  // How much each land shapes him right now.
  const snowW = band(j, 2.98, 3.14) * (1 - band(j, 3.88, 4.02));
  const fireW = band(j, 4.0, 4.12) * (1 - band(j, 4.92, 5.05));
  // The ash's weariness lifts at dawn.
  const ashW = band(j, 5.0, 5.15) * (1 - band(j, 6.15, 6.45));
  // Home: calm, then kneel, lay down the sword, sit.
  const calm = band(j, 6.46, 6.54);
  const kneel = band(j, 6.53, 6.59);
  const place = band(j, 6.58, 6.66);
  const settle = band(j, 6.65, 6.71);
  const lay = Math.sin(place * Math.PI);

  // The gait, shaped by the land: deep snow lifts the knees and shortens the
  // stride; the ash makes it heavy and short.
  Object.assign(walk, walkPose(p.phase));
  walk.kneeL *= 1 + 0.4 * snowW;
  walk.kneeR *= 1 + 0.4 * snowW;
  walk.thighL *= 1 - 0.15 * snowW - 0.25 * ashW;
  walk.thighR *= 1 - 0.15 * snowW - 0.25 * ashW;
  walk.hipsY *= 1 - 0.3 * ashW;
  walk.armR *= 1 - 0.6 * ashW;
  walk.ankleL *= 1 - 0.4 * ashW;
  walk.ankleR *= 1 - 0.4 * ashW;
  Object.assign(brace, bracePose(p.time));
  mixPose(brace, walk, p.walk, pose);
  // A calm stand at the tree replaces the braced stance.
  pose.lean *= 1 - calm;
  pose.thighL = mixf(pose.thighL, 0.03, calm);
  pose.thighR = mixf(pose.thighR, -0.03, calm);
  pose.kneeL = mixf(pose.kneeL, -0.03, calm);
  pose.kneeR = mixf(pose.kneeR, -0.03, calm);
  pose.ankleL *= 1 - calm;
  pose.ankleR *= 1 - calm;

  // Legs, and kneeling (seiza): knees on the sand, shins flat behind, feet
  // flat with the soles up, sitting back on his heels.
  r.hips.position.y = mixf(0.92 + pose.hipsY, 0.38, kneel);
  r.hips.rotation.set(0, pose.hipsTwist * (1 - kneel), 0);
  r.thighL.rotation.set(mixf(pose.thighL, 1.08, kneel), 0, mixf(0, -0.06, kneel));
  r.thighR.rotation.set(mixf(pose.thighR, 1.08, kneel), 0, mixf(0, 0.06, kneel));
  r.kneeL.rotation.x = mixf(pose.kneeL, -2.62, kneel);
  r.kneeR.rotation.x = mixf(pose.kneeR, -2.62, kneel);
  r.footL.rotation.x = mixf(pose.ankleL, -1.38, kneel);
  r.footR.rotation.x = mixf(pose.ankleR, -1.38, kneel);

  // Spine: leans into the weather (negative leans forward), the shoulders
  // turn against the hips as he walks; laying the sword down is a deep bow.
  let twist = -pose.hipsTwist * 1.5 * (1 - kneel);
  const lean =
    pose.lean - 0.1 * snowW - 0.1 * ashW - p.gust * 0.04 * (1 - calm) - 0.5 * lay + 0.05 * settle;
  const rainBow = p.precip * (1 - snowW) * (1 - ashW) * (1 - fireW) * 0.16;

  // Right arm: swings with the stride (or hangs easy).
  let sx = pose.armR;
  let sz = 0.1;
  let el = pose.elbowR;

  // The katana: one cut through the ash, then back into the scabbard.
  const drawing = p.drawAge >= 0 && p.drawAge < DRAW_END;
  let drawn = false;
  if (drawing) {
    const d = drawPose(p.drawAge);
    const w = Math.min(1, p.drawAge / 0.08) * Math.min(1, (DRAW_END - p.drawAge) / 0.25);
    sx = mixf(sx, d.sx, w);
    sz = mixf(sz, d.sz, w);
    el = mixf(el, d.el, w);
    twist = mixf(twist, d.tw, w);
    drawn = p.drawAge > DRAWN_FROM && p.drawAge < DRAWN_TO;
  }
  r.torso.rotation.set(lean + pose.breathe * 0.012, twist, 0);
  r.shoulderR.rotation.set(sx, 0, sz);
  r.elbowR.rotation.x = el;
  r.katanaWorn.visible = place < 0.5;
  r.katanaLaid.visible = place >= 0.5;
  r.sword.visible = drawn;
  r.hilt.visible = !drawn;
  // The wrist: the point rises through the cut, then falls with the chiburi.
  const wrist = drawing ? ramp(p.drawAge, 0.14, 0.26) * (1 - ramp(p.drawAge, 0.32, 0.48)) : 0;
  r.sword.rotation.z = WRIST_UP * wrist;

  // Head: bowed by rain, snow and weariness, lifted by lightning, looking up
  // at the blossoms when he sits; kept nearer level than the leaning spine.
  r.head.rotation.set(
    -lean * 0.45 -
      rainBow -
      0.16 * snowW * (1 - p.clearing) -
      0.22 * ashW -
      0.08 * fireW -
      0.12 * lay +
      0.26 * settle +
      p.lookUp * 0.42 +
      pose.breathe * 0.01,
    -twist * 0.4,
    0,
  );

  // The reaching arms, solved in the torso's frame (after the body is placed).
  r.root.updateMatrixWorld(true);

  // Left hand on the hilt, its thumb against the guard; seated, on his thigh.
  r.shoulderL.rotation.set(0.1, 0, -0.1);
  r.elbowL.rotation.x = 0.5;
  if (place < 0.5) {
    r.hilt.getWorldPosition(hiltWorld);
    r.torso.worldToLocal(target.copy(hiltWorld));
    target.x -= 0.025;
    target.y += 0.015;
    reach(r.shoulderL, r.elbowL, target, POLE_L, 1 - lay);
  }
  reach(r.shoulderL, r.elbowL, THIGH_L, POLE_L, settle);

  // Right hand: against the blizzard (shielding his face, lowered while the
  // wind holds the whiteout open), down to the sand to lay the sword, then
  // resting on his thigh.
  const shieldSpan =
    band(j, 3.1, 3.2) * (1 - band(j, 3.55, 3.62)) + band(j, 3.7, 3.78) * (1 - band(j, 3.88, 3.95));
  const shield = (p.capture ? 0.9 : 1) * snowW * shieldSpan * (1 - p.clearing) * (drawing ? 0 : 1);
  reach(r.shoulderR, r.elbowR, FACE, POLE_SHIELD, shield);
  // Drawing and sheathing: the right hand grips the hilt just below the guard.
  if (drawing) {
    const a = p.drawAge;
    const onHilt = Math.max(ramp(a, 0.02, 0.1) * (1 - ramp(a, 0.13, 0.2)), ramp(a, 0.8, 0.95) * (1 - ramp(a, 1.0, 1.14)));
    if (onHilt > 0.001) {
      r.hilt.localToWorld(hiltWorld.copy(GRIP));
      r.torso.worldToLocal(target.copy(hiltWorld));
      reach(r.shoulderR, r.elbowR, target, POLE_DRAW, onHilt);
    }
  }
  if (lay > 0.01) {
    r.katanaLaid.getWorldPosition(hiltWorld);
    r.torso.worldToLocal(target.copy(hiltWorld));
    target.y += 0.05;
    reach(r.shoulderR, r.elbowR, target, POLE_R, lay);
  }
  reach(r.shoulderR, r.elbowR, THIGH_R, POLE_R, settle * (1 - lay));

  return { drawing, drawn, drawAge: p.drawAge };
}
