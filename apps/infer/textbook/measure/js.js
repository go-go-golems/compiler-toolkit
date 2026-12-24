// measure/js.js: the numbers Chapter 1 prints about the book's own code → data/js.json.
//   node measure/js.js        about two minutes; run it on an idle machine
require('./setup.js');
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');
const D = require('book:lib/digits'), E = require('book:lib/eager'), H = require('book:lib/byhand'), B = require('book:lib/bench'), T = require('book:lib/tensor'), K = require('book:lib/kernels'), W = require('book:lib/wasm-kernels');
const xs = Array.from({ length: D.count }, (_, i) => D.image(i)), y = new Float32Array(10), at = (i) => xs[i % xs.length];
const { W1, b1, W2, b2 } = D.weights;
const out = { cpu: os.cpus()[0].model, node: process.version, unit: 'ns' };

if (process.argv[2] === 'warm') {             // a fresh process: the time of every request from the first
  const run = { eager: E.model(D.weights), byhand: ((r) => (x) => r(x.data, y))(H.specialize(D.weights)), wasm: ((r) => (x) => r(x.data, y))(H.wasm(D.weights)) }[process.argv[3]];
  const t = []; for (let i = 0; i < 5000; i++) { const s = B.now(); run(at(i)); t.push(Math.round(B.now() - s)); }
  console.log(JSON.stringify(t)); process.exit(0);
}
// counts per sixteenth of a power of two: [bin, count] with bin = floor(16 · log2(ns))
const histogram = (t) => { const h = {}; for (const x of t) { const b = Math.floor(16 * Math.log2(x)); h[b] = (h[b] || 0) + 1; } return Object.entries(h).map(([b, n]) => [+b, n]); };
const med = (a) => [...a].sort((p, q) => p - q)[a.length >> 1];
out.warm = {};
for (const k of ['eager', 'wasm']) { const runs = Array.from({ length: 11 }, () => JSON.parse(execFileSync(process.execPath, [__filename, 'warm', k], { maxBuffer: 1e8 }))); out.warm[k] = runs[0].map((_, i) => med(runs.map((r) => r[i]))); }

// single requests, timed one at a time, for the distribution
const eager = E.model(D.weights), hand = H.specialize(D.weights), wasm = H.wasm(D.weights);
const single = B.rounds({ eager: (i) => eager(at(i)), byhand: (i) => hand(at(i).data, y), wasm: (i) => wasm(at(i).data, y) }, 9, { warmup: 5000, samples: 20000, inner: 1 });
out.single = Object.fromEntries(Object.entries(single).map(([k, m]) => { const s = m.times.slice().sort(); return [k, { median: m.median, p90: B.percentile(s, 0.9), p99: m.p99, p999: B.percentile(s, 0.999), max: m.max, mean: m.mean, hist: histogram(m.times) }]; }));
// what the garbage collector did during 200,000 requests of each kind
out.gc = {};
{ const { PerformanceObserver } = require('perf_hooks'); let log = []; const ob = new PerformanceObserver((l) => log.push(...l.getEntries())); ob.observe({ entryTypes: ['gc'] });
  const tick = () => new Promise((r) => setTimeout(r, 20));
  global.gcRun = (async () => { for (const [k, f] of [['eager', (i) => eager(at(i))], ['byhand', (i) => hand(at(i).data, y)]]) { await tick(); log = []; for (let i = 0; i < 200000; i++) f(i); await tick(); const d = log.map((e) => e.duration * 1000).sort((a, b) => a - b); out.gc[k] = { requests: 200000, events: d.length, medianUs: d[d.length >> 1] || 0, totalMs: d.reduce((a, b) => a + b, 0) / 1000 }; } ob.disconnect(); })(); }

// remove one step of call() at a time
const pre = { h0: T.zeros([1, 32]), h1: T.zeros([1, 32]), h2: T.zeros([1, 32]), o0: T.zeros([1, 10]), o1: T.zeros([1, 10]) };
const into = (o, name, ...args) => { const op = E.OPS[name]; op.shape(...args.map((a) => a.shape)); op.kernel[args[0].type](o, ...args); return o; };   // no allocation
const cases = {
  eager: (i) => eager(at(i)),
  noalloc: (i) => { const h = into(pre.h2, 'relu', into(pre.h1, 'add', into(pre.h0, 'matmul', at(i), W1), b1)); into(pre.o1, 'add', into(pre.o0, 'matmul', h, W2), b2); },
  kernels: (i) => { K.matmul(pre.h0, at(i), W1); K.add(pre.h1, pre.h0, b1); K.relu(pre.h2, pre.h1); K.matmul(pre.o0, pre.h2, W2); K.add(pre.o1, pre.o0, b2); },
  byhand: (i) => hand(at(i).data, y),
  wasm: (i) => wasm(at(i).data, y),
};
const steps = B.rounds(cases, 15, { warmup: 3000, samples: 300, inner: 50 });
out.steps = Object.fromEntries(Object.entries(steps).map(([k, m]) => [k, m.median]));
// one allocation of 32 floats, and of 10
const keep = []; const al = B.rounds({ a32: (i) => { keep[i & 7] = T.zeros([1, 32]); }, a10: (i) => { keep[i & 7] = T.zeros([1, 10]); } }, 15, { warmup: 3000, samples: 300, inner: 100 });
out.alloc = { a32: al.a32.median, a10: al.a10.median };

// t(B): one request holding B images
const sizes = [1, 2, 4, 8, 16, 32, 64, 128, 256], bs = {}, opt = {};
for (const n of sizes) { const xb = D.batch(0, n); bs[n] = () => eager(xb); opt[n] = { warmup: 20, samples: Math.max(9, Math.round(100 / n)), inner: Math.max(1, Math.round(100 / n)) }; }
const br = B.rounds(bs, 25, opt); out.batch = sizes.map((n) => [n, br[n].median]);

// the roofline's two limits, and one kernel under them
const best = (f, inner, n = 15) => { f(inner); let b = Infinity; for (let i = 0; i < n; i++) { const t = B.now(); f(inner); b = Math.min(b, (B.now() - t) / inner); } return b; };
{ const e = W.instantiate(W.peak); out.peak = 96 / (best((n) => e.run(n * 1000, 16), 200, 40) / 1000); }
{ const e = W.instantiate(W.read), M = new Float32Array(e.memory.buffer); M.fill(1);
  const kbs = [16, 64, 256, 1024, 2048, 4096, 8192, 16384, 32768, 65536], top = {};
  for (let r = 0; r < 12; r++) for (const kb of kbs) { const n = kb * 256; top[kb] = Math.max(top[kb] || 0, 4 * n / best((m) => { for (let i = 0; i < m; i++) e.run(64, n, 16); }, Math.max(1, Math.round(60000 / kb)), 3)); }
  out.read = kbs.map((kb) => [kb * 1024, top[kb]]);
  const z = W.instantiate(W.read); out.readUntouched = 4 * 65536 * 256 / best((m) => { for (let i = 0; i < m; i++) z.run(64, 65536 * 256, 16); }, 1, 9); }
out.rows = {};
for (const N of [256, 4096]) { out.rows[N] = [];
  for (const R of [1, 2, 4, 8]) { const e = W.instantiate(W.rows[N][R]), X = 64, Y = X + 4 * R * N, w = Math.ceil((Y + 4 * R * N) / 64) * 64; new Float32Array(e.memory.buffer).fill(0.5);
    const ns = best((m) => { for (let i = 0; i < m; i++) e.run(X, w, Y); }, Math.max(1, Math.round(3e7 / (R * N * N))), 25); out.rows[N].push([R, 2 * R * N * N / ns]); } }
out.clock = B.clockStep();
gcRun.then(() => {
for (const k in out.warm) out.warm[k] = out.warm[k].map((t, i) => [i + 1, t]).filter(([n]) => n <= 64 || n % (1 << Math.max(0, Math.floor(Math.log2(n)) - 5)) === 0);
fs.writeFileSync(path.join(__dirname, '..', 'data', 'js.json'), JSON.stringify(out));
const { warm, single: s2, ...rest } = out; console.log(JSON.stringify(rest, null, 1)); for (const k in s2) console.log(k, s2[k].median, s2[k].p90, s2[k].p99, s2[k].p999, s2[k].max);
for (const k in warm) console.log('warm', k, warm[k].filter((_, i) => i % 12 === 0).map(([n, t]) => n + ':' + t).join(' '));
});
