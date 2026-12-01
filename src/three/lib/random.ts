/** Seeded PRNG (mulberry32) so the island, tree and petals are identical on every visit. */
export function createRng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (min: number, max: number) => min + (max - min) * next(),
    int: (min: number, max: number) => Math.floor(min + (max - min + 1) * next()),
    pick: <T,>(items: readonly T[]) => items[Math.floor(next() * items.length)],
    /** Approximately normal, mean 0, sd ~1. */
    gauss: () => (next() + next() + next() + next() - 2) * 1.2247,
  };
}

export type Rng = ReturnType<typeof createRng>;
