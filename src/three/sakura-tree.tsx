"use client";

import { useEffect, useMemo } from "react";
import type { ThreeEvent } from "@react-three/fiber";
import { burst, live } from "@/lib/experience-store";
import { AT } from "@/lib/journey";
import { buildCanopy, type TreeData } from "./geometry/sakura-tree";
import { createBarkMaterial, createBlossomMaterial } from "./materials";
import { TREE_BASE } from "./world";

type Props = {
  tree: TreeData;
  blossoms: number;
  alphaToCoverage: boolean;
  bloom: { value: number };
};

/** Procedural sakura: merged tapered branches + instanced blossom canopy + click volume. */
export function SakuraTree({ tree, blossoms, alphaToCoverage, bloom }: Props) {
  const canopy = useMemo(() => buildCanopy(tree, blossoms), [tree, blossoms]);
  const bark = useMemo(() => createBarkMaterial(), []);
  const blossom = useMemo(() => {
    const m = createBlossomMaterial(alphaToCoverage);
    // Share the intro "bloom" progress uniform by reference.
    m.uniforms.uBloom = bloom;
    return m;
  }, [alphaToCoverage, bloom]);

  useEffect(() => () => bark.dispose(), [bark]);
  useEffect(() => () => blossom.dispose(), [blossom]);
  useEffect(() => () => canopy.geometry.dispose(), [canopy]);

  const onOver = (e: ThreeEvent<PointerEvent>) => {
    // At the start, and again at the end of the journey (where a click anywhere lets the blossoms fall).
    if (e.pointerType === "mouse" && (live.journey < 0.6 || live.journey > AT.arrival + 0.5)) {
      document.body.dataset.cursor = "blossom";
    }
  };
  const onOut = () => {
    delete document.body.dataset.cursor;
  };

  useEffect(() => onOut, []);

  return (
    <group position={TREE_BASE}>
      <mesh geometry={tree.branches} material={bark} />
      <mesh geometry={canopy.geometry} material={blossom} frustumCulled={false} />
      <mesh
        position={tree.canopyCenter}
        scale={tree.canopyExtent}
        onClick={(e) => {
          // Pointer events come from the whole page: ignore clicks on controls.
          if ((e.nativeEvent.target as Element | null)?.closest?.("a, button")) return;
          if (live.journey > 0.6) return;
          e.stopPropagation();
          burst("tree");
        }}
        onPointerOver={onOver}
        onPointerOut={onOut}
      >
        <sphereGeometry args={[1, 16, 12]} />
        <meshBasicMaterial visible={false} />
      </mesh>
    </group>
  );
}
