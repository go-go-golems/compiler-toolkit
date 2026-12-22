// measure/quick.js: short timings for the later chapters. This machine is shared: for a second or two it runs at half its speed,
// and then at full speed again. A fixed loop, the gauge, tells which; samples count only if the gauge was fast before and after.
//   best(f, ms)   the fastest of the samples in about ms milliseconds of full speed, in ms
//   sample        the same for the tuner of Chapter 10: (run, { atLeast }) → µs
require('./setup.js');
const fs = require('fs'), path = require('path'), KEEP = path.join(require('os').tmpdir(), 'book-gauge.json');
const G = new Float64Array(4096).map((_, i) => i % 7); let sink = 0;
const loop = () => { const t = performance.now(); let s = 0; for (let r = 0; r < 12; r++) for (let i = 0; i < 4096; i++) s += G[i] * 1.0001; sink += s; return performance.now() - t; };
for (let i = 0; i < 400; i++) loop();
let full = Infinity; try { full = JSON.parse(fs.readFileSync(KEEP, 'utf8')).full; } catch (e) { /* the first script on this machine */ } if (full === Infinity) { const end = performance.now() + 3000; while (performance.now() < end) full = Math.min(full, loop()); } const start = full; process.on('exit', () => { if (full < start || !fs.existsSync(KEEP)) fs.writeFileSync(KEEP, JSON.stringify({ full })); });
const quiet = () => { const g = Math.min(loop(), loop()); if (g < full) full = g; return g < 1.12 * full; };
const lost = { samples: 0, kept: 0 };
function best(f, ms = 60) {
  for (let i = 0; i < 20; i++) f(); let n = 1, t = 0; for (;;) { const a = performance.now(); for (let i = 0; i < n; i++) f(); t = performance.now() - a; if (t > 1 || n > 1e6) break; n = Math.ceil(n * Math.min(20, Math.max(1.5, 1.3 / Math.max(t, 0.01)))); }
  let good = Infinity, any = t / n, spent = 0; const end = performance.now() + 40 * ms + 1500;
  while (spent < ms && performance.now() < end) { if (!quiet()) { const w = performance.now() + 8; while (performance.now() < w) loop(); continue; } const a = performance.now(); for (let i = 0; i < n; i++) f(); const d = performance.now() - a; any = Math.min(any, d / n); lost.samples++; if (quiet()) { good = Math.min(good, d / n); spent += d; lost.kept++; } } return good < Infinity ? good : any;
}
function sample(run, { atLeast = 1 } = {}) { let n = 1; for (;;) { const a = performance.now(); for (let i = 0; i < n; i++) run(); const ms = performance.now() - a; if (ms >= atLeast && atLeast >= 5) return 1000 * ms / n; /* a warm-up */ if (ms >= atLeast) break; n = Math.ceil(n * Math.max(2, 1.2 * atLeast / Math.max(ms, 0.01))); } let us = Infinity; for (let tries = 0; tries < 60; tries++) { const before = quiet(), a = performance.now(); for (let i = 0; i < n; i++) run(); const d = 1000 * (performance.now() - a) / n; us = Math.min(us, d); if (before && quiet()) return d; const w = performance.now() + 5; while (performance.now() < w) loop(); } return us; }
const save = (name, data) => { fs.writeFileSync(path.join(__dirname, `../data/${name}.json`), JSON.stringify(data)); return data; };
module.exports = { best, sample, save, lost };
