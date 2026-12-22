// measure/quick.js: short timings for the later chapters. This machine is shared: for a second or two it runs at half its speed,
// and then at full speed again, and its clock drifts by ten or twenty percent. A fixed loop, the gauge, runs before and after every
// sample. If it was slow, the sample does not count. If it was a little slower than its best, the time is scaled by that factor, so
// that all numbers are for the same clock. data/gauge.json keeps the gauge at full speed, and `book`: the host of this machine ran
// faster when Chapters 14 to 20 were measured (the peak rate rose from 30 to 43 GFLOP/s). Times are multiplied by `book`, which
// brings them to the speed of the earlier chapters. On another machine, delete the file.
//   best(f, ms)   the fastest of the samples in about ms milliseconds of full speed, in ms
//   sample        the same for the tuner of Chapter 10: (run, { atLeast }) → µs
require('./setup.js');
const fs = require('fs'), path = require('path'), KEEP = path.join(__dirname, '../data/gauge.json');
const G = new Float64Array(4096).map((_, i) => i % 7); let sink = 0;
const loop = () => { const t = performance.now(); let s = 0; for (let r = 0; r < 12; r++) for (let i = 0; i < 4096; i++) s += G[i] * 1.0001; sink += s; return performance.now() - t; };
for (let i = 0; i < 400; i++) loop();
let full = Infinity, book = 1; try { ({ full, book = 1 } = JSON.parse(fs.readFileSync(KEEP, 'utf8'))); } catch (e) { /* the first script on this machine */ } if (full === Infinity) { const end = performance.now() + 3000; while (performance.now() < end) full = Math.min(full, loop()); } const start = full; process.on('exit', () => { if (full < start || !fs.existsSync(KEEP)) fs.writeFileSync(KEEP, JSON.stringify({ full, book })); });
// 0 if the machine is slow now, otherwise the factor for the clock
const quiet = () => { const g = Math.min(loop(), loop(), loop()); if (g < full) full = g; return g < 1.45 * full ? full / g : 0; };
const lost = { samples: 0, kept: 0 };
function best(f, ms = 60) {
  for (let i = 0; i < 20; i++) f(); let n = 1, t = 0; for (;;) { const a = performance.now(); for (let i = 0; i < n; i++) f(); t = performance.now() - a; if (t > 1 || n > 1e6) break; n = Math.ceil(n * Math.min(20, Math.max(1.5, 1.3 / Math.max(t, 0.01)))); }
  let good = Infinity, any = t / n, spent = 0; const end = performance.now() + 40 * ms + 1500;
  while (spent < ms && performance.now() < end) { const f0 = quiet(); if (!f0) { const w = performance.now() + 8; while (performance.now() < w) loop(); continue; } const a = performance.now(); for (let i = 0; i < n; i++) f(); const d = performance.now() - a; any = Math.min(any, d / n); lost.samples++; const f1 = quiet(); if (f1 && Math.abs(f1 - f0) < 0.06) { good = Math.min(good, d / n * (f0 + f1) / 2); spent += d; lost.kept++; } } return book * (good < Infinity ? good : any);
}
function sample(run, { atLeast = 1 } = {}) { let n = 1; for (;;) { const a = performance.now(); for (let i = 0; i < n; i++) run(); const ms = performance.now() - a; if (ms >= atLeast && atLeast >= 5) return 1000 * ms / n; /* a warm-up, not used */ if (ms >= atLeast) break; n = Math.ceil(n * Math.max(2, 1.2 * atLeast / Math.max(ms, 0.01))); } let us = Infinity; for (let tries = 0; tries < 60; tries++) { const before = quiet(), a = performance.now(); for (let i = 0; i < n; i++) run(); const d = 1000 * (performance.now() - a) / n; us = Math.min(us, d); const after = quiet(); if (before && after && Math.abs(after - before) < 0.06) return book * d * (before + after) / 2; const w = performance.now() + 5; while (performance.now() < w) loop(); } return book * us; }
const save = (name, data) => { fs.writeFileSync(path.join(__dirname, `../data/${name}.json`), JSON.stringify(data)); return data; };
module.exports = { best, sample, save, lost };
