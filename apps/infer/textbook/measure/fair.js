// measure/fair.js: an engine against itself, measured in four ways → data/fair.json. The ratio should be 1. Only the last way uses the gauge
// of measure/quick.js.
const { best } = require('./quick.js'), fs = require('fs'), path = require('path'), S = require('book:lib/stages'), E7 = require('book:lib/engine7'), P = require('book:lib/pictures'), { byRule } = require('book:lib/rule');
const make = () => E7.build(S.clean(), { choose: byRule }), x = P.picture(3).data, time = (f, n) => { const t = performance.now(); for (let i = 0; i < n; i++) f(x); return performance.now() - t; };
const A = make(), B = make(); for (let i = 0; i < 3000; i++) { A(x); B(x); } const TRIES = 200, out = { after: [], turns: [], best: [], gauge: [] };
for (let k = 0; k < TRIES; k++) { const flip = k % 2, [f, g] = flip ? [B, A] : [A, B], r = (p, q) => (flip ? q / p : p / q);
  { const a = time(f, 100), b = time(g, 100); out.after.push(r(a, b)); }
  { let a = 0, b = 0; for (let i = 0; i < 20; i++) { a += time(f, 5); b += time(g, 5); } out.turns.push(r(a, b)); }
  { let a = Infinity, b = Infinity; for (let i = 0; i < 20; i++) { a = Math.min(a, time(f, 5)); b = Math.min(b, time(g, 5)); } out.best.push(r(a, b)); } }
for (let k = 0; k < 80; k++) { const flip = k % 2, a = best(() => (flip ? B : A)(x), 12), b = best(() => (flip ? A : B)(x), 12); out.gauge.push(flip ? b / a : a / b); }
// without warming up: a new process image of the kernels each time
const cold = []; for (let k = 0; k < 12; k++) { const C = make(), first = time(C, 1); let last = Infinity; for (let i = 0; i < 300; i++) last = Math.min(last, time(C, 1)); cold.push(first / last); }
const p = (l, q) => [...l].sort((a, b) => a - b)[Math.floor(q * (l.length - 1))], facts = Object.fromEntries(Object.entries(out).map(([k, l]) => [k, { low: p(l, 0.05), high: p(l, 0.95), middle: p(l, 0.5), off: l.filter((v) => Math.abs(v - 1) > 0.05).length / l.length }])); const D = { tries: TRIES, ...out, facts, cold: p(cold, 0.5) }; fs.writeFileSync(path.join(__dirname, '../data/fair.json'), JSON.stringify(D)); console.log(facts, D.cold);
