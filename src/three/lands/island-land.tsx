"use client";

import { useRef, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import type { Group } from "three";
import { VEIL_CUT } from "@/lib/journey";
import { journey } from "../journey/state";

/**
 * The island (water, rock, tree, lantern, petals, wordmark). It stays mounted
 * for the hero's readiness and intro, stops rendering (including the water's
 * reflection pass) once the camera is through the cloud veil, and returns at
 * the end of the ash, when the sea and the island come into view at dawn.
 */
export function IslandLand({ children }: { children: ReactNode }) {
  const group = useRef<Group>(null);
  useFrame(() => {
    const j = journey.j;
    if (group.current) group.current.visible = j < VEIL_CUT || j > 5.72;
  });
  return <group ref={group}>{children}</group>;
}
