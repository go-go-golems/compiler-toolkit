// lib/bench.js: the measuring harness. Times are in nanoseconds.
const now = () => performance.now() * 1e6;
//#region percentile
function percentile(sorted, p) {                            // nearest rank: the smallest sample that at least
  return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)];   // a fraction p of the samples do not exceed
}
//#endregion
//#region bench
function bench(request, { warmup = 500, samples = 2000, inner = 1 } = {}) {
  let i = 0;
  for (let w = 0; w < warmup; w++) request(i++);            // not recorded
  const times = new Float64Array(samples);
  for (let s = 0; s < samples; s++) {
    const start = now();
    for (let r = 0; r < inner; r++) request(i++);           // inner > 1 when one request is shorter than the clock's step
    times[s] = (now() - start) / inner;
  }
  const sorted = times.slice().sort();
  return { times, median: percentile(sorted, 0.5), p99: percentile(sorted, 0.99), max: sorted[samples - 1],
    mean: times.reduce((a, b) => a + b, 0) / samples };
}
//#endregion
//#region clockstep
function clockStep() {                                      // the smallest change the clock can show
  let step = Infinity;
  for (let i = 0; i < 50; i++) { const t = now(); let u = t; while (u === t) u = now(); step = Math.min(step, u - t); }
  return step;
}
//#endregion
//#region fit
function fitLine(points) {                                  // least squares: y ≈ a + b · x, each point weighted by 1/y²
  let S = 0, Sx = 0, Sy = 0, Sxx = 0, Sxy = 0;
  for (const [x, y] of points) { const w = 1 / (y * y); S += w; Sx += w * x; Sy += w * y; Sxx += w * x * x; Sxy += w * x * y; }
  const b = (S * Sxy - Sx * Sy) / (S * Sxx - Sx * Sx);
  return { a: (Sy - b * Sx) / S, b };
}
//#endregion
// Repeat a set of measurements in rounds and keep, for each, the round with the smallest median: the one the rest of
// the machine disturbed least.
function rounds(cases, n, options) {
  const best = {};
  for (let r = 0; r < n; r++) for (const [k, fn] of Object.entries(cases)) { const m = bench(fn, options[k] || options); if (!best[k] || m.median < best[k].median) best[k] = m; }
  return best;
}
module.exports = { now, percentile, bench, clockStep, fitLine, rounds };
