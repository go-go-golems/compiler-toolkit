// The harness of §1.3 on this machine: requests are timed a few milliseconds per frame and collected in a histogram.
const D = require('book:lib/draw'), N = require('book:lib/digits'), E = require('book:lib/eager'), H = require('book:lib/byhand'), B = require('book:lib/bench');
exports.meta = {
  title: 'Latency on your machine', chapter: '1', size: [640, 400],
  about: 'Times one engine in this page and draws the distribution. Press Restart to begin again, warm-up included.',
  params: { engine: { value: 'eager.js', options: ['eager.js', 'byhand.js', 'Wasm'] } },
};
const xs = Array.from({ length: 64 }, (_, i) => N.image(i)), y = new Float32Array(10);
const make = { 'eager.js': () => { const f = E.model(N.weights); return (i) => f(xs[i & 63]); }, 'byhand.js': () => { const f = H.specialize(N.weights); return (i) => f(xs[i & 63].data, y); }, Wasm: () => { const f = H.wasm(N.weights); return (i) => f(xs[i & 63].data, y); } };
exports.setup = ({ params }) => {
  try {
    const run = make[params.engine](), t = B.now(); run(0); const first = B.now() - t; for (let i = 0; i < 300; i++) run(i);
    const clock = B.clockStep(); let inner = 1;                    // one sample must span many steps of the clock
    for (;;) { const s = B.now(); for (let i = 0; i < inner; i++) run(i); if (B.now() - s >= 20 * clock || inner > 1e5) break; inner *= 2; }
    return { run, first, clock, inner, times: [], i: 0 };
  } catch (e) { return { error: e.message }; }
};
const T = (ns) => (ns >= 1e6 ? (ns / 1e6).toFixed(2) + ' ms' : ns >= 1e3 ? (ns / 1e3).toFixed(2) + ' µs' : ns.toFixed(0) + ' ns');
exports.draw = (ctx, env) => {
  const s = env.state; D.clear(ctx, env.w, env.h);
  if (s.error) { D.text(ctx, 'This page may not run WebAssembly here: ' + s.error, 20, 40, { color: D.C.acc }); return; }
  const end = B.now() + 9e6;
  while (B.now() < end && s.times.length < 20000) { const a = B.now(); for (let r = 0; r < s.inner; r++) s.run(s.i++); s.times.push((B.now() - a) / s.inner); }
  const sorted = Float64Array.from(s.times).sort(), med = B.percentile(sorted, 0.5), p99 = B.percentile(sorted, 0.99), lo = sorted[0] / 1.15, hi = Math.max(med * 6, p99 * 1.3), x0 = 50, w = 560, y0 = 60, h = 230;
  const X = (t) => x0 + w * Math.log(t / lo) / Math.log(hi / lo), nb = 80, bins = new Array(nb).fill(0);
  for (const t of sorted) { const b = Math.floor(nb * Math.log(t / lo) / Math.log(hi / lo)); if (b >= 0 && b < nb) bins[b]++; }
  const top = Math.max(...bins);
  D.text(ctx, `${env.params.engine}: one request`, 20, 26, { bold: true, size: 13 });
  D.label(ctx, 'samples (logarithmic)', x0, y0 - 8);
  D.box(ctx, x0, y0, w, h, D.C.fill, null);
  bins.forEach((n, i) => { if (n) { const bh = h * Math.log(n + 1) / Math.log(top + 1); ctx.fillStyle = D.C.ink; ctx.fillRect(x0 + w * i / nb, y0 + h - bh, w / nb - 1, bh); } });
  for (const [t, l] of [[med, 'median'], [p99, 'p99']]) { D.rule(ctx, X(t), y0, X(t), y0 + h, D.C.acc); D.text(ctx, `${l} ${T(t)}`, Math.min(X(t) + 4, x0 + w - 90), y0 + (l === 'p99' ? 28 : 13), { color: D.C.acc }); }
  for (let t = 10 ** Math.floor(Math.log10(lo)); t < hi; t *= 10) for (const k of [1, 2, 5]) if (t * k > lo && t * k < hi) D.text(ctx, T(t * k), X(t * k), y0 + h + 15, { size: 10, color: D.C.mut, align: 'center' });
  const row = (a, b, i) => { D.text(ctx, a, 20 + 210 * i, 338, { color: D.C.mut }); D.text(ctx, b, 20 + 210 * i, 356, { bold: true }); };
  row('first request', s.first ? T(s.first) : `under ${T(s.clock)}`, 0); row('clock step', T(s.clock), 1); row('requests per sample', String(s.inner), 2);
  D.text(ctx, `${s.times.length.toLocaleString('en-US')} samples` + (s.inner > 1 ? `; each is the mean of ${s.inner} requests, which hides single slow ones` : ''), 20, 384, { color: D.C.mut });
};
