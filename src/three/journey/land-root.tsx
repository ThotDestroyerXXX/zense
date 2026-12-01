"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import type { Group } from "three";
import { VEIL_CUT, type LandId } from "@/lib/journey";
import { journey, lands } from "./state";

/**
 * Wraps one streamed land. Compiles its shaders and waits for its streamed
 * assets in the background as soon as it mounts (before the camera arrives),
 * reports it ready, and draws it only
 * while the camera is near: never on the island side of the veil, where the
 * pull-back flies over the lands' ground.
 *
 * A rebuild (a quality step-down changes `version`) recompiles, but the land
 * stays ready, so the camera is never pulled back into the fog mid-land.
 */
export function LandRoot({
  id,
  near,
  version,
  assets,
  children,
}: {
  id: LandId;
  /** Journey time range in which the land is drawn. */
  near: [number, number];
  version: string;
  /** The land's streamed textures and skies: it is only ready once they have arrived. */
  assets?: Promise<unknown>;
  children: ReactNode;
}) {
  const group = useRef<Group>(null);
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const scene = useThree((s) => s.scene);

  useEffect(() => {
    let cancelled = false;
    const root = group.current;
    if (!root) return;
    // compileAsync only visits visible objects.
    const wasVisible = root.visible;
    root.visible = true;
    Promise.all([gl.compileAsync(root, camera, scene).catch(() => undefined), (assets ?? Promise.resolve()).catch(() => undefined)])
      .then(() => {
        if (!cancelled) lands[id] = "ready";
      });
    root.visible = wasVisible;
    return () => {
      cancelled = true;
    };
  }, [gl, camera, scene, id, version, assets]);

  useEffect(
    () => () => {
      lands[id] = "idle";
    },
    [id],
  );

  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const j = journey.j;
    g.visible = j >= VEIL_CUT && j >= near[0] && j <= near[1];
  });

  return <group ref={group}>{children}</group>;
}
