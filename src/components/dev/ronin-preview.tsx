"use client";

import { useEffect, useState } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import {
  ACESFilmicToneMapping,
  Color,
  DirectionalLight,
  EquirectangularReflectionMapping,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PMREMGenerator,
  PlaneGeometry,
  SRGBColorSpace,
  TextureLoader,
  Vector3,
} from "three";
import { loadRoninBody } from "@/three/ronin/body";
import { applyPose } from "@/three/ronin/pose";
import { buildRonin } from "@/three/ronin/ronin";

const VIEWS: Record<string, { pos: [number, number, number]; look: [number, number, number]; fov: number }> = {
  front: { pos: [0, 1.15, -3.6], look: [0, 0.95, 0], fov: 32 },
  back: { pos: [0, 1.25, 3.6], look: [0, 0.95, 0], fov: 32 },
  side: { pos: [3.6, 1.15, 0], look: [0, 0.95, 0], fov: 32 },
  three: { pos: [2.3, 1.45, -2.6], look: [0, 0.95, 0], fov: 32 },
  backthree: { pos: [-2.0, 1.6, 2.8], look: [0, 0.95, 0], fov: 32 },
  face: { pos: [0.25, 1.62, -0.85], look: [0, 1.6, 0], fov: 30 },
  sideL: { pos: [-3.6, 1.15, 0], look: [0, 0.95, 0], fov: 32 },
  low: { pos: [1.6, 0.6, 2.2], look: [0, 0.6, 0], fov: 34 },
  feet: { pos: [0.5, 0.35, -1.1], look: [0, 0.2, 0], fov: 32 },
  hands: { pos: [0.9, 0.95, -0.9], look: [0.2, 0.85, 0], fov: 32 },
  hakama: { pos: [0.35, 0.75, -1.1], look: [0.05, 0.6, 0], fov: 34 },
  hakamaback: { pos: [-0.35, 0.75, 1.1], look: [-0.05, 0.6, 0], fov: 34 },
};

function Stage({ view, cape, pose, params }: { view: string; cape: boolean; pose: string; params: URLSearchParams }) {
  const get = useThree((s) => s.get);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const { camera } = get();
    const v = VIEWS[view] ?? VIEWS.three;
    camera.position.set(...v.pos);
    camera.lookAt(new Vector3(...v.look));
    if ("fov" in camera) {
      camera.fov = v.fov;
      camera.updateProjectionMatrix();
    }
  }, [get, view]);

  useEffect(() => {
    const { scene, gl } = get();
    let disposed = false;
    const added: { removeFromParent: () => void }[] = [];
    scene.background = new Color("#3a3a3e");
    // The storm's sky as light, as in the lands.
    new TextureLoader().load("/assets/lands/storm/medium/sky.webp", (t) => {
      if (disposed) return;
      t.mapping = EquirectangularReflectionMapping;
      t.colorSpace = SRGBColorSpace;
      const pmrem = new PMREMGenerator(gl);
      scene.environment = pmrem.fromEquirectangular(t).texture;
      scene.environmentIntensity = 1.2;
      pmrem.dispose();
    });
    const key = new DirectionalLight(0xffffff, 2.4);
    key.position.set(-2, 4, 2.5);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    const fill = new HemisphereLight(0xdde0ea, 0x3a3836, 1.2);
    const floor = new Mesh(new PlaneGeometry(8, 8).rotateX(-Math.PI / 2), new MeshStandardMaterial({ color: "#6d6a66", roughness: 0.95 }));
    floor.receiveShadow = true;
    scene.add(key, fill, floor);
    added.push(key, fill, floor);
    void loadRoninBody().then((data) => {
      if (disposed) return;
      const rig = buildRonin(data, { cape });
      if (pose !== "rest") {
        // Any moment of his motion, through the same posing as the scene.
        const num = (k: string, d: number) => {
          const v = params.get(k);
          return v === null ? d : Number(v);
        };
        applyPose(rig, {
          phase: num("phase", 0.1),
          walk: num("walk", pose === "walk" ? 1 : 0),
          time: num("time", 1.3),
          j: num("j", 2.3),
          lookUp: 0,
          clearing: 0,
          gust: num("gust", 0.3),
          precip: 0,
          drawAge: num("age", 100),
          capture: false,
        });
      }
      scene.add(rig.root);
      added.push(rig.root);
      setReady(true);
    });
    return () => {
      disposed = true;
      added.forEach((o) => o.removeFromParent());
    };
  }, [get, cape, pose, params]);

  useEffect(() => {
    if (ready) (window as unknown as { __roninReady?: boolean }).__roninReady = true;
  }, [ready]);
  return null;
}

export function RoninPreview() {
  const [params] = useState(() => new URLSearchParams(typeof window === "undefined" ? "" : window.location.search));
  const view = params.get("view") ?? "three";
  const cape = params.get("cape") === "1";
  const pose = params.get("pose") ?? "stance";
  return (
    <div style={{ position: "fixed", inset: 0, background: "#3a3a3e" }}>
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ fov: 32, near: 0.05, far: 50, position: [2.3, 1.45, -2.6] }}
        gl={{ antialias: true, toneMapping: ACESFilmicToneMapping }}
      >
        <Stage view={view} cape={cape} pose={pose} params={params} />
      </Canvas>
    </div>
  );
}
