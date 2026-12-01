import { ISLAND, TREE_BASE } from "../world";

/**
 * Analytic petal motion. The GPU evaluates these formulas in the petal
 * vertex shader; the CPU mirrors them (without the interactive wind terms)
 * to know where and when petals touch the water, so ripples appear exactly
 * where petals land.
 */

export const SAND_LAND_RADIUS = ISLAND.sandRadius - 0.08;
export const SAND_FLOOR = ISLAND.topY + 0.012;
export const WATER_FLOOR = 0.015;

export function drift(sx: number, sz: number, age: number, seed: number): [number, number] {
  let ox = sx - TREE_BASE.x + 1e-3;
  let oz = sz - TREE_BASE.z + 1e-3;
  const l = Math.hypot(ox, oz);
  ox /= l;
  oz /= l;
  return [
    Math.sin(age * 0.7 + seed * 6.2831) * 0.45 + ox * age * 0.09,
    Math.cos(age * 0.6 + seed * 4.0) * 0.3 + oz * age * 0.09,
  ];
}

export function floorAt(x: number, z: number) {
  return Math.hypot(x, z) < SAND_LAND_RADIUS ? SAND_FLOOR : WATER_FLOOR;
}

/** Ambient petal timing, mirrored in GLSL. */
export function ambientTiming(spawn: [number, number, number], speed: number, seed: number) {
  const fall0 = (spawn[1] - WATER_FLOOR) / speed;
  const d0 = drift(spawn[0], spawn[2], fall0, seed);
  const floorY = floorAt(spawn[0] + d0[0], spawn[2] + d0[1]);
  const fallT = (spawn[1] - floorY) / speed;
  const rest = 5 + seed * 5;
  const d = drift(spawn[0], spawn[2], fallT, seed);
  return {
    fallT,
    cycle: fallT + rest,
    floorY,
    landX: spawn[0] + d[0],
    landZ: spawn[2] + d[1],
  };
}

export const petalMotionGLSL = /* glsl */ `
uniform vec2 uTreeXZ;
const float SAND_LAND_RADIUS = ${SAND_LAND_RADIUS.toFixed(4)};
const float SAND_FLOOR = ${SAND_FLOOR.toFixed(4)};
const float WATER_FLOOR = ${WATER_FLOOR.toFixed(4)};

vec2 petalDrift(vec2 s, float age, float seed) {
  vec2 o = normalize(s - uTreeXZ + vec2(1e-3));
  return vec2(sin(age * 0.7 + seed * 6.2831) * 0.45, cos(age * 0.6 + seed * 4.0) * 0.3) + o * age * 0.09;
}
float petalFloor(vec2 xz) {
  return length(xz) < SAND_LAND_RADIUS ? SAND_FLOOR : WATER_FLOOR;
}
mat3 rotAxis(vec3 axis, float a) {
  float s = sin(a);
  float c = cos(a);
  float oc = 1.0 - c;
  return mat3(
    oc * axis.x * axis.x + c, oc * axis.x * axis.y + axis.z * s, oc * axis.z * axis.x - axis.y * s,
    oc * axis.x * axis.y - axis.z * s, oc * axis.y * axis.y + c, oc * axis.y * axis.z + axis.x * s,
    oc * axis.z * axis.x + axis.y * s, oc * axis.y * axis.z - axis.x * s, oc * axis.z * axis.z + c
  );
}
`;

/** Burst motion, mirrored in GLSL: outward puff, then a slow fall. */
export function burstPosition(
  spawn: [number, number, number],
  seed: number,
  speed: number,
  age: number,
): [number, number, number] {
  let ox = spawn[0] - TREE_BASE.x;
  let oy = 0.6;
  let oz = spawn[2] - TREE_BASE.z;
  const l = Math.hypot(ox, oy, oz) || 1;
  ox /= l;
  oy /= l;
  oz /= l;
  const v = BURST_SPEED + seed * BURST_SPEED_VAR;
  const e = (1 - Math.exp(-age * BURST_DRAG)) / BURST_DRAG;
  const d = drift(spawn[0], spawn[2], age, seed);
  const x = spawn[0] + ox * v * e + d[0] * 0.5;
  const z = spawn[2] + oz * v * e + d[1] * 0.5;
  const y = spawn[1] + oy * v * e - speed * Math.max(age - 0.3, 0);
  return [x, Math.max(y, floorAt(x, z)), z];
}

export const BURST_STAGGER = 0.35;
export const BURST_SPEED = 1.5;
export const BURST_SPEED_VAR = 1.3;
export const BURST_DRAG = 1.6;
export const burstLife = (seed: number) => 8 + seed * 4;
