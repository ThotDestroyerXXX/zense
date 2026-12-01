import { Vector4 } from "three";
import { emitRipple } from "@/lib/experience-store";

export const RIPPLE_COUNT = 12;
export const RIPPLE_LIFE = 5.5;

type Pending = { t: number; x: number; z: number; s: number };

/**
 * Ring buffer of water ripples (x, z, startTime, strength), consumed as a
 * uniform array by the water shader. Producers can schedule ripples ahead
 * of time, for example when a burst petal will land in 3.2 seconds.
 */
function createRippleField() {
  const slots = Array.from({ length: RIPPLE_COUNT }, () => new Vector4(0, 0, -1000, 0));
  let head = 0;
  let pending: Pending[] = [];
  let lastAdd = -1000;

  const add = (x: number, z: number, time: number, strength: number) => {
    slots[head].set(x, z, time, strength);
    head = (head + 1) % RIPPLE_COUNT;
    lastAdd = time;
    emitRipple(x, z, strength);
  };

  return {
    uniform: { value: slots },
    /** Add now, unless another ripple started less than `minGap` seconds ago (0 = always). */
    tryAdd(x: number, z: number, time: number, strength: number, minGap = 0.3) {
      if (minGap > 0 && time - lastAdd < minGap) return false;
      add(x, z, time, strength);
      return true;
    },
    schedule(t: number, x: number, z: number, s: number) {
      pending.push({ t, x, z, s });
    },
    update(time: number) {
      if (pending.length === 0) return;
      const due = pending.filter((p) => p.t <= time);
      if (due.length === 0) return;
      pending = pending.filter((p) => p.t > time);
      for (const p of due) add(p.x, p.z, p.t, p.s);
    },
    reset() {
      for (const s of slots) s.set(0, 0, -1000, 0);
      pending = [];
      head = 0;
      lastAdd = -1000;
    },
  };
}

export const ripples = createRippleField();
