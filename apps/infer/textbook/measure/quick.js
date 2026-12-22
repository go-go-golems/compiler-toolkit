// measure/quick.js: short timings for the later chapters. best(f) is the fastest of a few runs, in ms. They are good for telling
// a factor of two, not five percent; run the scripts again on an idle machine for better numbers.
require('./setup.js');
const best = (f, ms = 60) => { for (let i = 0; i < 20; i++) f(); let n = 1, t = 0; for (;;) { const a = performance.now(); for (let i = 0; i < n; i++) f(); t = performance.now() - a; if (t > 1 || n > 1e6) break; n = Math.ceil(n * Math.min(20, Math.max(1.5, 1.3 / Math.max(t, 0.01)))); } let b = t / n; const end = performance.now() + ms; while (performance.now() < end) { const a = performance.now(); for (let i = 0; i < n; i++) f(); b = Math.min(b, (performance.now() - a) / n); } return b; };
const save = (name, data) => { require('fs').writeFileSync(require('path').join(__dirname, `../data/${name}.json`), JSON.stringify(data)); return data; };
module.exports = { best, save };
