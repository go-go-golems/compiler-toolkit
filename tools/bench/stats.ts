// stats.ts — the statistics of the results: medians, spread, the noisy flag, geometric means.

/** a cell whose rounds differ by more than this fraction of their median is flagged noisy */
export const NOISY = 0.1;

export function median(xs: readonly number[]): number {
  if (!xs.length) throw new Error('median of nothing');
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export interface Summary {
  median: number;
  min: number;
  max: number;
  /** (max - min) / median: how far apart the rounds are */
  spread: number;
  noisy: boolean;
}

export function summarize(samples: readonly number[]): Summary {
  const m = median(samples);
  const min = Math.min(...samples);
  const max = Math.max(...samples);
  const spread = m ? (max - min) / m : 0;
  return { median: m, min, max, spread, noisy: spread > NOISY };
}

export function geomean(xs: readonly number[]): number | null {
  return xs.length ? Math.exp(xs.reduce((s, x) => s + Math.log(x), 0) / xs.length) : null;
}
