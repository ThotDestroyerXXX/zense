import {
  Bone,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  MeshPhysicalMaterial,
  Sphere,
  Vector3,
} from "three";
import { palette } from "@/content/site";
import { decl, noise } from "../shaders/chunks";
import { shared } from "../world";

/**
 * The ronin's body, sculpted in code by scripts/build-ronin.mjs and loaded
 * from public/models/ronin.bin: a skinned mesh (head, kimono and obi,
 * hakama, sleeves and hands, tabi and sandals) with its skeleton, whose
 * joints are the ones his animation drives.
 */

type Layout = Record<string, { offset: number; length: number; type: string }>;
type Header = {
  version: number;
  vertexCount: number;
  indexCount: number;
  bones: { name: string; parent: number; pos: [number, number, number] }[];
  materials: Record<string, number>;
  layout: Layout;
};

export type RoninBodyData = { geometry: BufferGeometry; header: Header };

const ARRAYS = { Float32Array, Int8Array, Uint8Array, Uint16Array, Uint32Array } as const;

let pending: Promise<RoninBodyData> | null = null;

/** Fetches and parses the body once; every rig built afterwards shares the geometry. */
export function loadRoninBody(url = "/models/ronin.bin") {
  pending ??= fetch(url)
    .then((r) => {
      if (!r.ok) throw new Error(`ronin body: ${r.status}`);
      return r.arrayBuffer();
    })
    .then((buffer) => parse(buffer));
  return pending;
}

function parse(buffer: ArrayBuffer): RoninBodyData {
  const view = new DataView(buffer);
  const magic = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
  if (magic !== "ZRON") throw new Error("ronin body: not a ZRON file");
  const headerLen = view.getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, headerLen - 8)).replace(/\0+$/, "")) as Header;
  const array = (name: string) => {
    const { offset, length, type } = header.layout[name];
    const Ctor = ARRAYS[type as keyof typeof ARRAYS];
    return new Ctor(buffer, headerLen + offset, length);
  };
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(array("position"), 3));
  // Normals are packed as four signed bytes (the fourth is padding).
  g.setAttribute("normal", new InterleavedBufferAttribute(new InterleavedBuffer(array("normal"), 4), 3, 0, true));
  g.setAttribute("skinIndex", new BufferAttribute(array("skinIndex"), 4));
  g.setAttribute("skinWeight", new BufferAttribute(array("skinWeight"), 4, true));
  g.setAttribute("matId", new BufferAttribute(array("material"), 1));
  g.setIndex(new BufferAttribute(array("index"), 1));
  // Generous bounds: the skinned body moves well beyond its rest pose.
  g.boundingSphere = new Sphere(new Vector3(0, 0.9, 0), 1.6);
  return { geometry: g, header };
}

/** The bones, named as the rig names its joints, in the file's order. */
export function createBones(header: Header) {
  const list = header.bones.map((b) => {
    const bone = new Bone();
    bone.name = b.name;
    bone.position.set(...b.pos);
    return bone;
  });
  header.bones.forEach((b, i) => {
    if (b.parent >= 0) list[b.parent].add(list[i]);
  });
  const byName = Object.fromEntries(list.map((b) => [b.name, b])) as Record<string, Bone>;
  return { list, byName, root: list[header.bones.findIndex((b) => b.parent < 0)] };
}

// Per material id: albedo (sRGB), roughness, sheen.
const LOOKS: [string, number, number][] = [
  ["#8a6f5e", 0.62, 0], // skin
  ["#1f1c22", 0.9, 0.55], // kimono: ink-black cloth
  ["#2c2a2e", 0.92, 0.5], // hakama: charcoal
  [palette.torii, 0.72, 0.45], // the obi
  ["#d9d4cc", 0.85, 0.3], // the under-kimono's collar
  ["#3d3c42", 0.9, 0.3], // tabi
  ["#9c8762", 0.85, 0], // straw sandals
  ["#0e0d0f", 0.55, 0], // hair, eyes
];

/** One physically lit material for the whole body, its look chosen per vertex. */
export function createBodyMaterial() {
  const material = new MeshPhysicalMaterial({
    name: "ZenRoninBody",
    roughness: 0.85,
    metalness: 0,
    sheen: 1,
    sheenRoughness: 0.7,
    sheenColor: new Color(0.5, 0.5, 0.55),
    side: DoubleSide,
  });
  const albedo = LOOKS.map(([c]) => new Color(c));
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, {
      uLookAlbedo: { value: albedo },
      uLookRough: { value: LOOKS.map(([, r]) => r) },
      uLookSheen: { value: LOOKS.map(([, , s]) => s) },
    });
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute float matId;
        flat varying float vPart;
        varying vec3 vRest;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vPart = matId;
        vRest = position;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        ${decl}
        ${noise}
        uniform vec3 uLookAlbedo[8];
        uniform float uLookRough[8];
        uniform float uLookSheen[8];
        flat varying float vPart;
        varying vec3 vRest;

        float rSmin(float a, float b, float k) {
          float h = max(k - abs(a - b), 0.0) / k;
          return min(a, b) - h * h * k * 0.25;
        }
        float rRoundBox(vec3 p, vec3 c, vec3 h, float r) {
          vec3 q = abs(p - c) - h + r;
          return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
        }
        float rEllipsoid(vec3 p, vec3 c, vec3 r) {
          vec3 q = (p - c) / r;
          float k0 = length(q);
          float k1 = length(q / r);
          return k0 * (k0 - 1.0) / max(k1, 1e-6);
        }
        float rCapsule(vec3 p, vec3 a, vec3 b, float r) {
          vec3 pa = p - a;
          vec3 ba = b - a;
          float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
          return length(pa - ba * h) - r;
        }

        // Which material a point of a part is, from its rest-pose position
        // (mirrors the regions in scripts/build-ronin.mjs), so borders are
        // drawn per pixel, never along the mesh's triangles.
        int roninMaterial(int part, vec3 p) {
          if (part == 0) {
            float line = 1.672 - max(0.0, p.z) * 0.9 + max(0.0, abs(p.x) - 0.06) * 0.6;
            if (p.y > 1.735 || p.y > line) return 7;
            if (length(vec3(abs(p.x) - 0.034, p.y - 1.637, p.z + 0.087)) < 0.0132 && p.z < -0.08) return 7;
            return 0;
          }
          if (part == 1) {
            if (p.y < 1.03 && p.y > 0.903) return 3;
            if (p.z < 0.0 && p.y > 1.24) {
              float w = (p.y - 1.24) * 0.32;
              if (abs(p.x) < w + 0.01) return abs(p.x) > w - 0.012 ? 4 : 0;
            }
            return 1;
          }
          if (part == 2) return 2;
          if (part == 3) {
            float s = p.x >= 0.0 ? 1.0 : -1.0;
            float d = rRoundBox(p, vec3(s * 0.246, 1.14, 0.035), vec3(0.04, 0.21, 0.125), 0.06);
            d = rSmin(d, rEllipsoid(p, vec3(s * 0.248, 0.98, 0.06), vec3(0.042, 0.09, 0.1)), 0.06);
            d = rSmin(d, rCapsule(p, vec3(s * 0.215, 1.37, 0.01), vec3(s * 0.242, 1.25, 0.01), 0.05), 0.05);
            return (d < 0.016 && p.y > 0.86) ? 1 : 0;
          }
          return p.y < 0.018 ? 6 : 5;
        }
        float rRough;
        float rSheen;
        int rId;`,
      )
      .replace(
        "#include <map_fragment>",
        `rId = roninMaterial(int(vPart + 0.5), vRest);
        vec3 alb = uLookAlbedo[0];
        rRough = uLookRough[0];
        rSheen = uLookSheen[0];
        for (int i = 1; i < 8; i++) {
          if (rId == i) { alb = uLookAlbedo[i]; rRough = uLookRough[i]; rSheen = uLookSheen[i]; }
        }
        // Cloth: a fine weave and the wear of the road; straw: its plaiting.
        float weave = zNoise2(vRest.xy * vec2(420.0, 260.0)) * 0.5 + zNoise2(vRest.zy * vec2(380.0, 240.0)) * 0.5;
        float wear = zFbm2(vRest.xy * 9.0 + vRest.z * 4.0);
        if (rId == 1 || rId == 2) alb *= 0.82 + 0.22 * weave + 0.12 * (wear - 0.5);
        if (rId == 3) alb *= 0.86 + 0.18 * weave;
        if (rId == 6) alb *= 0.75 + 0.35 * zNoise2(vRest.xz * vec2(900.0, 160.0));
        // Soaked by the rain: darker cloth.
        if (rId >= 1 && rId <= 6) alb *= 1.0 - uWet * 0.28;
        diffuseColor.rgb = alb;`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `float roughnessFactor = mix(rRough, rRough * 0.65, uWet * step(0.5, float(rId)));`,
      )
      .replace(
        "#include <lights_physical_fragment>",
        `#include <lights_physical_fragment>
        material.sheenColor *= rSheen;`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        // The obi: the one steady colour in the drained lands.
        if (rId == 3) totalEmissiveRadiance += diffuseColor.rgb * (0.05 + 0.25 * uFlash);`,
      );
  };
  material.customProgramCacheKey = () => "zen-ronin-body-3";
  return material;
}
