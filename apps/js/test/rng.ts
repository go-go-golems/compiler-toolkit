// rng.ts — a seeded generator for generated tests: mulberry32, as apps/wasm/test/random-cfg.ts has it (copied: an
// application does not import another's tests).

export interface Rng {
  /** a number in [0, 1) */
  next(): number;
  /** an integer in [0, n) */
  int(n: number): number;
  pick<T>(xs: readonly T[]): T;
}

export function rng(seed: number): Rng {
  let s = seed >>> 0;
  const next = (): number => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, int: (n: number) => Math.floor(next() * n), pick: <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)] };
}

/** an int32 argument from the mix that crosses the checks' boundaries: small values, values near ±2³¹, 0, ±1, powers of
 * two and their negations, and any int32 (never -0, which is not an int32 argument) */
export function int32Argument(r: Rng): number {
  switch (r.int(6)) {
    case 0:
      return r.int(33) - 16;
    case 1:
      return 2147483647 - r.int(16);
    case 2:
      return -2147483648 + r.int(16);
    case 3:
      return r.pick([0, 1, -1]);
    case 4:
      return (r.next() < 0.5 ? 1 : -1) * 2 ** r.int(31);
    default:
      return Math.floor(r.next() * 2 ** 32) | 0;
  }
}
