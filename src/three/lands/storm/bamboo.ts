import {
  BufferAttribute,
  CanvasTexture,
  CylinderGeometry,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  SRGBColorSpace,
  Sphere,
  Vector2,
  Vector3,
} from "three";
import { createRng } from "../../lib/random";
import { SEAM_Z, groundHeight, pathOffset } from "../../journey/path";
import { decl, noise } from "../../shaders/chunks";
import { JOURNEY_ORIGIN, shared } from "../../world";

/**
 * The bamboo grove, physically lit: wet culms with node rings and a waxy
 * bloom under each node (clear-coated, so the rain sheen catches the sky and
 * the lightning), and sprays of leaves on alpha-tested cards drawn into a
 * small atlas at load. Both are instanced and share one wind bend, so a
 * spray always stays on its node.
 */

/** Storm wind shared by every stalk and leaf (world xz, strength baked in). */
export const bambooUniforms = { uStormWind: { value: new Vector2(1.2, 0.4) } };

/**
 * One bend for the whole grove, shared by stalks and their leaves so a leaf
 * always stays on its node: lean, the storm's push in gusts, and sway.
 */
const bend = /* glsl */ `
  uniform vec2 uStormWind;
  vec3 bambooOffset(vec3 root, vec4 shape, float t) {
    float h = shape.x;
    vec2 lean = vec2(cos(shape.z), sin(shape.z)) * 0.045 * h;
    float ph = shape.w * 6.2831;
    float gust = 0.55 + 0.45 * sin(uTime * 0.85 + root.x * 0.06 + root.z * 0.045);
    vec2 push = (uStormWind * gust + uWind * 2.2) * h * 0.045;
    float sw = 0.6 + length(uStormWind);
    vec2 sway = vec2(sin(uTime * 1.6 + ph), cos(uTime * 1.25 + ph * 1.7)) * h * 0.011 * sw;
    vec2 off = (lean + push + sway) * t * t;
    return vec3(off.x, -dot(off, off) * 0.5 / max(h, 1.0), off.y);
  }
`;

type Grove = {
  roots: Float32Array;
  shapes: Float32Array;
  count: number;
};

/** Seeded grove: dense either side of the path, leaving the way open. */
function plantGrove(target: number): Grove {
  const rng = createRng(1301);
  const roots = new Float32Array(target * 3);
  const shapes = new Float32Array(target * 4);
  let count = 0;
  let guard = 0;
  while (count < target && guard < target * 30) {
    guard++;
    const x = rng.range(-50, 50);
    const z = rng.range(SEAM_Z.snow - 4, JOURNEY_ORIGIN.z + 52);
    const off = pathOffset(x, z);
    // Keep the way (and the camera's line above it) clear of stalks and leaves.
    if (off < 2.9 + rng.next() * 1.8) continue;
    // Thicker groves away from the path, the odd clearing; the grove thins
    // out as the foothills climb toward the snow.
    const thin = Math.min(1, Math.max(0, (z - SEAM_Z.snow) / 22));
    const keep = Math.min(1, 0.35 + off * 0.09) * thin;
    if (rng.next() > keep) continue;
    const height = rng.range(7.5, 15.5);
    const radius = 0.045 + (height - 7.5) * 0.0075 + rng.next() * 0.02;
    roots.set([x, groundHeight(x, z) - 0.05, z], count * 3);
    shapes.set([height, radius, rng.range(0, Math.PI * 2), rng.next()], count * 4);
    count++;
  }
  return { roots, shapes, count };
}

/**
 * Two sprays of bamboo leaves (narrow, pointed, drooping from a thin twig),
 * drawn once into a 1024×512 atlas: greyscale, with a paler midrib and
 * alpha for the cut-out.
 */
function createLeafAtlas() {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const rng = createRng(4242);
  for (let v = 0; v < 2; v++) {
    const ox = v * 512;
    // The twig runs from the bottom centre (the node) out to the tip.
    const tw = { x: ox + 256, y: 500 };
    const tip = { x: ox + 256 + rng.range(-60, 60), y: 60 };
    ctx.strokeStyle = "rgba(70,72,66,1)";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(tw.x, tw.y);
    ctx.quadraticCurveTo(ox + 256 + rng.range(-40, 40), 280, tip.x, tip.y);
    ctx.stroke();
    const count = 9 + v * 2;
    for (let i = 0; i < count; i++) {
      const t = 0.18 + (i / count) * 0.82;
      const bx = tw.x + (tip.x - tw.x) * t + rng.range(-8, 8);
      const by = tw.y + (tip.y - tw.y) * t;
      const side = i % 2 === 0 ? 1 : -1;
      const ang = (-Math.PI / 2) + side * rng.range(0.45, 1.15) + rng.range(-0.15, 0.15);
      const len = rng.range(150, 230) * (1 - t * 0.35);
      const wid = len * rng.range(0.11, 0.15);
      const tone = Math.round(rng.range(78, 128));
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(ang + Math.PI / 2);
      // Lanceolate blade: widest a third of the way, to a fine point.
      const g = ctx.createLinearGradient(-wid, 0, wid, 0);
      g.addColorStop(0, `rgb(${tone - 22},${tone - 18},${tone - 26})`);
      g.addColorStop(0.5, `rgb(${tone + 26},${tone + 30},${tone + 20})`);
      g.addColorStop(1, `rgb(${tone - 22},${tone - 18},${tone - 26})`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(wid, -len * 0.18, wid * 0.9, -len * 0.55, 0, -len);
      ctx.bezierCurveTo(-wid * 0.9, -len * 0.55, -wid, -len * 0.18, 0, 0);
      ctx.fill();
      ctx.restore();
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Shared instancing code for stalks and sprays. */
const vertexPars = /* glsl */ `
  ${decl}
  ${bend}
  attribute vec3 iRoot;
  attribute vec4 iShape;
`;

export function createBamboo(stalkCount: number, leavesPerStalk: number) {
  const grove = plantGrove(stalkCount);
  const bounds = new Sphere(new Vector3(0, 8, JOURNEY_ORIGIN.z - 4), 100);

  // Stalks: a unit cylinder 0..1 in y, scaled per instance.
  const base = new CylinderGeometry(1, 1, 1, 9, 24, true).translate(0, 0.5, 0);
  const stalks = new InstancedBufferGeometry();
  stalks.index = base.index;
  stalks.setAttribute("position", base.attributes.position);
  stalks.setAttribute("normal", base.attributes.normal);
  stalks.setAttribute("iRoot", new InstancedBufferAttribute(grove.roots.slice(0, grove.count * 3), 3));
  stalks.setAttribute("iShape", new InstancedBufferAttribute(grove.shapes.slice(0, grove.count * 4), 4));
  stalks.instanceCount = grove.count;
  stalks.boundingSphere = bounds;

  // Sprays: cards hanging from the upper nodes.
  const rng = createRng(1777);
  const leafCount = grove.count * leavesPerStalk;
  const leafRoot = new Float32Array(leafCount * 3);
  const leafShape = new Float32Array(leafCount * 4);
  const leafParams = new Float32Array(leafCount * 4);
  for (let i = 0; i < grove.count; i++) {
    for (let k = 0; k < leavesPerStalk; k++) {
      const n = i * leavesPerStalk + k;
      leafRoot.set(grove.roots.subarray(i * 3, i * 3 + 3), n * 3);
      leafShape.set(grove.shapes.subarray(i * 4, i * 4 + 4), n * 4);
      // Height along the stalk (crowded toward the crown), yaw, size, tone/variant.
      const t = 0.42 + Math.pow(rng.next(), 0.55) * 0.58;
      leafParams.set([t, rng.range(0, Math.PI * 2), rng.range(0.55, 1.0), rng.next()], n * 4);
    }
  }
  const leaves = new InstancedBufferGeometry();
  leaves.setAttribute(
    "position",
    new BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3),
  );
  leaves.setAttribute("normal", new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
  leaves.setAttribute("uv", new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  leaves.setIndex([0, 1, 2, 0, 2, 3]);
  leaves.setAttribute("iRoot", new InstancedBufferAttribute(leafRoot, 3));
  leaves.setAttribute("iShape", new InstancedBufferAttribute(leafShape, 4));
  leaves.setAttribute("iLeaf", new InstancedBufferAttribute(leafParams, 4));
  leaves.instanceCount = leafCount;
  leaves.boundingSphere = bounds;

  // Culms: clear-coated for the rain sheen.
  const stalkMaterial = new MeshPhysicalMaterial({
    name: "ZenBambooStalk",
    roughness: 0.5,
    metalness: 0,
    clearcoat: 0.5,
    clearcoatRoughness: 0.25,
  });
  stalkMaterial.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, bambooUniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        ${vertexPars}
        varying float vBY;
        varying float vBAround;
        varying vec4 vBShape;`,
      )
      .replace(
        "#include <beginnormal_vertex>",
        `vec3 objectNormal = normalize(vec3(position.x, 0.0, position.z));`,
      )
      .replace(
        "#include <begin_vertex>",
        `float bh = iShape.x;
        float br = iShape.y * (1.0 - position.y * 0.32);
        vec3 transformed = iRoot + vec3(position.x * br, position.y * bh, position.z * br) + bambooOffset(iRoot, iShape, position.y);
        vBY = position.y * bh;
        vBAround = atan(position.z, position.x);
        vBShape = iShape;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        ${decl}
        ${noise}
        varying float vBY;
        varying float vBAround;
        varying vec4 vBShape;
        float bNode;
        float bBloom;`,
      )
      .replace(
        "#include <map_fragment>",
        `// Internodes with fine vertical streaks; a dark node ridge and the
        // pale waxy bloom just below it; weathered patches low down.
        float spacing = 0.38 + vBShape.w * 0.2 + vBY * 0.012;
        float seg = fract(vBY / spacing);
        bNode = smoothstep(0.93, 0.975, seg) * (1.0 - smoothstep(0.975, 1.0, seg));
        bBloom = smoothstep(0.72, 0.9, seg) * (1.0 - smoothstep(0.9, 0.95, seg));
        float streak = zNoise2(vec2(vBAround * 6.0, vBY * 0.9)) * 0.6 + zNoise2(vec2(vBAround * 22.0, vBY * 3.0)) * 0.4;
        float weather = smoothstep(0.55, 0.8, zFbm2(vec2(vBAround * 2.0 + vBShape.w * 40.0, vBY * 0.7))) * (1.0 - smoothstep(1.0, 4.0, vBY));
        // Culms vary from green-black to pale (old ones bleach); the grove's
        // depths stay darker than the edge of the path.
        float tone = mix(0.08, 0.3, pow(vBShape.w, 1.6));
        vec3 bAlb = vec3(tone) * (0.86 + 0.24 * streak);
        bAlb = mix(bAlb, bAlb * 0.45, bNode);
        bAlb = mix(bAlb, bAlb * 1.45 + 0.04, bBloom * 0.7);
        bAlb = mix(bAlb, vec3(0.1), weather * 0.6);
        bAlb *= 1.0 - uWet * 0.28;
        diffuseColor.rgb = bAlb;`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `float roughnessFactor = mix(0.55, 0.35, uWet) + bBloom * 0.3;`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        // The lightning catches every wet culm.
        totalEmissiveRadiance += vec3(0.6, 0.63, 0.72) * uFlash * uWet * 0.05;`,
      );
  };
  stalkMaterial.customProgramCacheKey = () => "zen-bamboo-stalk-2";

  const atlas = createLeafAtlas();
  const leafMaterial = new MeshStandardMaterial({
    name: "ZenBambooLeaf",
    map: atlas,
    alphaTest: 0.45,
    side: DoubleSide,
    roughness: 0.55,
    metalness: 0,
  });
  leafMaterial.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, bambooUniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        ${vertexPars}
        attribute vec4 iLeaf;
        vec3 lWorld;
        vec3 lNormal;
        float lVariant;
        void bambooSpray() {
          float t = iLeaf.x;
          float yaw = iLeaf.y;
          float len = 0.55 + iLeaf.z * 0.75;
          vec3 anchor = iRoot + vec3(0.0, t * iShape.x, 0.0) + bambooOffset(iRoot, iShape, t);
          float flutter = sin(uTime * 6.0 + iLeaf.w * 40.0 + anchor.y) * (0.12 + length(uStormWind) * 0.1);
          // Sprays reach out and droop; the storm pushes them downwind.
          vec3 dir = normalize(vec3(cos(yaw), -0.25 - iLeaf.w * 0.55 + flutter * 0.25, sin(yaw)));
          dir.xz += uStormWind * 0.16;
          dir = normalize(dir);
          vec3 side = normalize(cross(dir, vec3(0.0, 1.0, 0.0)) + vec3(0.0, flutter * 0.3, 0.0));
          lWorld = anchor + dir * position.y * len + side * position.x * len * 0.62;
          lNormal = normalize(cross(side, dir));
          lVariant = step(0.5, fract(iLeaf.w * 7.0));
        }`,
      )
      .replace("#include <beginnormal_vertex>", "bambooSpray();\nvec3 objectNormal = lNormal;")
      .replace("#include <begin_vertex>", "vec3 transformed = lWorld;")
      .replace(
        "#include <uv_vertex>",
        `#include <uv_vertex>
        vMapUv = vec2(uv.x * 0.5 + lVariant * 0.5, uv.y);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        ${decl}`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        diffuseColor.rgb *= 1.0 - uWet * 0.2;`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        // Thin leaves glow a little with the sky behind them.
        totalEmissiveRadiance += diffuseColor.rgb * uSkyAmbient * 0.12 + vec3(0.7, 0.72, 0.8) * uFlash * 0.04;`,
      );
  };
  leafMaterial.customProgramCacheKey = () => "zen-bamboo-leaf-2";

  return {
    stalks,
    leaves,
    stalkMaterial,
    leafMaterial,
    count: grove.count,
    dispose: () => {
      base.dispose();
      stalks.dispose();
      leaves.dispose();
      stalkMaterial.dispose();
      leafMaterial.dispose();
      atlas?.dispose();
    },
  };
}
