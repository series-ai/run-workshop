export interface Rng {
  next(): number;
  range(min: number, max: number): number;
  signed(amplitude: number): number;
}

/**
 * Deterministic Mulberry32 PRNG for reproducible procedural Gaussian splat placement.
 */
export function createRng(seed: number): Rng {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range(min: number, max: number): number {
      return min + (max - min) * next();
    },
    signed(amplitude: number): number {
      return (next() * 2 - 1) * amplitude;
    },
  };
}
