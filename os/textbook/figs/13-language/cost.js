// Figure 13.2 — the pipeline system for n = 5…80 messages, in both arrangements: steps (left) and crossings (right),
// measured on the teaching machine.
const S = require('../_svg.js');
const O = require('book:lib/os7');
const P = require('book:lib/programs-13');
const NS = [5, 10, 20, 40, 80];
function data() { return NS.map((n) => ({ n, one: new O.Monolingual(P.pipeline(n)).run().counters, many: new O.Monolingual(P.pipeline(n), { arrangement: 'many' }).run().counters, checked: new O.Monolingual(P.pipeline(n), { arrangement: 'many', checks: true }).run().counters })); }
module.exports = () => {
  const d = data();
  const panel = (x0, title, key, max, ticks) => {
    const Pn = { x: x0 + 44, y: 30, w: 240, h: 150 }, X = (n) => Pn.x + (n / 80) * Pn.w, Y = (v) => Pn.y + Pn.h - (v / max) * Pn.h;
    let b = S.text(Pn.x, 18, title, 'lbl mut');
    for (const v of ticks) b += S.line(Pn.x - 4, Y(v), Pn.x + Pn.w, Y(v), 'hair', 1) + S.text(Pn.x - 8, Y(v) + 4, v.toLocaleString('en-US'), 'mut', 'end');
    for (const [arr, cls, fill] of [['one', 'acc', 'f-acc'], ['many', 'ink', 'f-ink']]) {
      b += `<polyline points="${d.map((r) => `${S.r(X(r.n))},${S.r(Y(r[arr][key]))}`).join(' ')}" fill="none" class="${cls}" stroke-width="1.2"/>`;
      for (const r of d) b += `<circle cx="${S.r(X(r.n))}" cy="${S.r(Y(r[arr][key]))}" r="2.6" class="${fill}"/>`;
    }
    for (const n of [0, 20, 40, 80]) b += S.text(X(n), Pn.y + Pn.h + 16, n, 'mut', 'middle');
    b += S.text(Pn.x + Pn.w, Pn.y + Pn.h + 30, 'n, messages', 'mut', 'end');
    return { b, X, Y };
  };
  const L = panel(0, 'steps', 'steps', 12000, [0, 4000, 8000, 12000]), R = panel(340, 'crossings', 'crossings', 180, [0, 60, 120, 180]);
  let b = L.b + R.b;
  const last = d[d.length - 1];
  b += S.text(L.X(2), L.Y(11000), `OS-7: ${last.one.steps.toLocaleString('en-US')} at n = 80`, 'acc') + S.text(L.X(2), L.Y(9900), `an instance per process: ${last.many.steps.toLocaleString('en-US')}`, '');
  b += S.text(R.X(2), R.Y(165), `an instance per process: ${last.many.crossings} at n = 80,`, '') + S.text(R.X(2), R.Y(150), 'OS-7’s count + 2n', '') + S.text(R.X(2), R.Y(130), `OS-7: ${last.one.crossings}`, 'acc');
  return S.svg(680, 222, b);
};
module.exports.data = data;
if (require.main === module) process.stdout.write(module.exports());
