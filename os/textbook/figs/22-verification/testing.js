// Figure 22.4 — testing against checking for priority with weights 100 and 200: of 1,000 random walks of 50
// decisions, how many find a wait longer than k; and the states the checker explores before its counterexample.
const S = require('../_svg.js');
const P = require('book:lib/programs-22'), V = require('book:lib/verify22');
const KS = [2, 4, 6, 8, 10, 12, 16];
function measure() {
  return KS.map((k) => {
    const m = V.scheduler({ weights: [100, 200], policy: P.priority, k, engine: 'native' });
    const r = V.check(m); let found = 0;
    for (let s = 1; s <= 1000; s++) if (V.randomTest(m, { length: 50, seed: s }).failed) found++;
    return { k, found, states: r.states, depth: r.trace.length - 1 };
  });
}
module.exports = () => {
  const D = measure();
  const panel = (x0, w, title, key, ymax, ticks, red) => {
    const y0 = 44, h = 140, X = (k) => x0 + (k / 16) * w, Y = (v) => y0 + h - (v / ymax) * h;
    let g = S.text(x0, y0 - 26, title, 'lbl mut');
    for (const v of ticks) g += S.line(x0 - 4, Y(v), x0 + w, Y(v), 'hair', 1) + S.text(x0 - 8, Y(v) + 4, v.toLocaleString('en-US'), 'mut', 'end');
    g += S.path(D.map((d, i) => `${i ? 'L' : 'M'}${S.r(X(d.k))},${S.r(Y(d[key]))}`).join(' '), red ? 'acc' : 'ink', 1.4);
    for (const d of D) g += `<circle cx="${S.r(X(d.k))}" cy="${S.r(Y(d[key]))}" r="2.8" class="${red ? 'f-acc' : 'f-ink'}"/>` + S.text(X(d.k), Y(d[key]) - 8, d[key], red ? 'acc' : '', 'middle');
    for (const k of KS) g += S.text(X(k), y0 + h + 16, k, 'mut', 'middle');
    g += S.text(x0 + w, y0 + h + 32, 'k, the bound on waiting', 'mut', 'end');
    return g;
  };
  let b = panel(70, 240, 'random tests that find it, of 1,000', 'found', 1000, [0, 250, 500, 750, 1000], false);
  b += panel(420, 240, 'states the checker explores', 'states', 50, [0, 25, 50], true);
  return S.svg(680, 44 + 140 + 40, b);
};
module.exports.measure = measure;
if (require.main === module) process.stdout.write(module.exports());
