"use client";

import { useEffect, useMemo } from "react";
import { buildIsland } from "./geometry/island";
import { createRockMaterial, createSandMaterial } from "./materials";

/** The rock island, its raked-sand garden and stones. */
export function Island() {
  const geo = useMemo(() => buildIsland(), []);
  const mats = useMemo(
    () => ({
      rock: createRockMaterial({ vertexColors: true }),
      stone: createRockMaterial({ vertexColors: false, baseColor: "#4C3549" }),
      sand: createSandMaterial(),
    }),
    [],
  );

  useEffect(
    () => () => {
      geo.rock.dispose();
      geo.sand.dispose();
      geo.stones.forEach((s) => s.dispose());
      Object.values(mats).forEach((m) => m.dispose());
    },
    [geo, mats],
  );

  return (
    <group>
      <mesh geometry={geo.rock} material={mats.rock} />
      <mesh geometry={geo.sand} material={mats.sand} />
      {geo.stones.map((g, i) => (
        <mesh key={i} geometry={g} material={mats.stone} />
      ))}
    </group>
  );
}
