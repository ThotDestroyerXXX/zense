"use client";

import { useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Text } from "@react-three/drei";
import { Color, type Group, type Mesh } from "three";
import { palette } from "@/content/site";
import { emitCue, live } from "@/lib/experience-store";
import { VEIL_CUT, band } from "@/lib/journey";
import { journey } from "./journey/state";
import { WORDMARK, shared } from "./world";

const LETTERS = ["Z", "E", "N", "S", "E"] as const;
const FONT = "/fonts/cormorant-garamond-latin-300-normal.woff";
const COLOR = new Color(palette.petal).multiplyScalar(0.94);

type TroikaInfo = { textRenderInfo?: { blockBounds: number[] } };

const easeOut = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);

/**
 * The giant ZENSE wordmark standing on the horizon. Five separate letters so
 * each can rise from the lake on its own; they are mirrored in the water and
 * hazed by the same fog as the rest of the scene.
 */
export function Wordmark({ scale, onReady }: { scale: number; onReady: () => void }) {
  const group = useRef<Group>(null);
  const letters = useRef<(Mesh | null)[]>([]);
  const widths = useRef<number[]>([]);
  const [layout, setLayout] = useState<number[] | null>(null);

  const onSync = (i: number) => (mesh: Mesh & TroikaInfo) => {
    const b = mesh.textRenderInfo?.blockBounds;
    if (!b) return;
    widths.current[i] = b[2] - b[0];
    if (layout === null && widths.current.filter((w) => w > 0).length === LETTERS.length) {
      const gap = WORDMARK.fontSize * WORDMARK.tracking;
      const total = widths.current.reduce((a, w) => a + w, 0) + gap * (LETTERS.length - 1);
      let x = -total / 2;
      const xs = widths.current.map((w) => {
        const cx = x + w / 2;
        x += w + gap;
        return cx;
      });
      setLayout(xs);
      onReady();
    }
  };

  const risen = useRef(LETTERS.map(() => 0));
  useFrame(() => {
    const t = shared.uTime.value;
    const j = journey.j;
    letters.current.forEach((m, i) => {
      if (!m) return;
      // The intro raises them on the island side; at the end of the journey
      // they rise from the sea again, one by one, as he wades home.
      const home = band(j, 6.12 + i * 0.035, 6.3 + i * 0.035);
      const rise = easeOut(j < VEIL_CUT ? live.intro.letters[i] : home);
      if (j >= VEIL_CUT) {
        // Each letter rings as it breaks the surface (scrolling forward).
        if (home > 0.22 && risen.current[i] <= 0.22) emitCue("rise", i);
        risen.current[i] = home;
      }
      const bob = Math.sin(t * 0.35 + i * 1.3) * 0.06;
      m.position.y = WORDMARK.baseY - WORDMARK.fontSize * 1.05 * (1 - rise) + bob;
    });
  });

  return (
    <group ref={group} position={[0, 0, WORDMARK.z]} scale={scale}>
      {LETTERS.map((ch, i) => (
        <Text
          key={i}
          ref={(m: Mesh | null) => {
            letters.current[i] = m;
          }}
          font={FONT}
          characters="ZENS"
          fontSize={WORDMARK.fontSize}
          anchorX="center"
          anchorY="bottom"
          position={[layout ? layout[i] : 0, WORDMARK.baseY - WORDMARK.fontSize * 1.2, 0]}
          visible={layout !== null}
          onSync={onSync(i)}
          sdfGlyphSize={128}
        >
          {ch}
          <meshBasicMaterial color={COLOR} fog toneMapped />
        </Text>
      ))}
    </group>
  );
}
