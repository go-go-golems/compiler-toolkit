// Figure 6.5 — what one decision costs a loaded policy, in steps on the teaching machine, against the number n of
// runnable processes (all of weight 100). Lottery's cost depends on where the winning ticket falls: the band spans
// the cheapest and the dearest draw, the dots are the mean over 100 draws (lib/sched-06.js, decisionCost).
const S = require('../_svg.js');
const X6 = require('book:lib/sched-06'), Q = require('book:lib/programs-06');
const NS = [1, 2, 3, 4, 5, 6, 7, 8], RS = Array.from({ length: 100 }, (_, i) => i * 37);
const data = () => Object.fromEntries(['priority', 'lottery', 'stride', 'weighted'].map((p) => [p, NS.map((n) => { const c = X6.decisionCost(Q[p], n, p === 'lottery' ? RS : [0]); return { n, min: Math.min(...c), max: Math.max(...c), mean: c.reduce((a, b) => a + b, 0) / c.length }; })]));
module.exports = () => {
  const D = data(), x0 = 60, y0 = 24, w = 400, h = 200, YM = 280;
  const X = (n) => x0 + ((n - 1) / 7) * w, Y = (v) => y0 + h - (v / YM) * h;
  let b = S.text(x0, 14, 'steps per decision', 'lbl mut');
  for (const v of [0, 70, 140, 210, 280]) b += S.line(x0 - 4, Y(v), x0 + w, Y(v), 'hair', 1) + S.text(x0 - 8, Y(v) + 4, v, 'mut', 'end');
  b += `<path d="M${D.lottery.map((d) => `${S.r(X(d.n))},${S.r(Y(d.max))}`).join(' L')} L${D.lottery.slice().reverse().map((d) => `${S.r(X(d.n))},${S.r(Y(d.min))}`).join(' L')} Z" class="f-fill2" stroke="none"/>`;
  const line = (k, cls, dot) => `<polyline points="${D[k].map((d) => `${S.r(X(d.n))},${S.r(Y(d.mean))}`).join(' ')}" fill="none" class="${cls}" stroke-width="1.3"/>` + D[k].map((d) => `<circle cx="${S.r(X(d.n))}" cy="${S.r(Y(d.mean))}" r="2.4" class="${dot}"/>`).join('');
  b += line('lottery', 'mut', 'f-mut') + line('priority', 'ink', 'f-ink') + line('weighted', 'ink', 'f-ink') + line('stride', 'acc', 'f-acc');
  for (const n of NS) b += S.text(X(n), y0 + h + 16, n, 'mut', 'middle');
  b += S.text(x0 + w / 2, y0 + h + 32, 'n, runnable processes', 'mut', 'middle');
  const lx = 490, row = (y, cls, name, f) => S.line(lx, y - 4, lx + 18, y - 4, cls, 1.3) + S.text(lx + 24, y, name, cls === 'acc' ? 'acc' : '') + S.text(lx + 24, y + 13, f, 'mut', 'start', 'font-size="9.5"');
  b += row(44, 'acc', 'stride', '24n + 15') + row(80, 'mut', 'lottery (band: min to max)', 'from 16n + 26 to 31n + 11') + row(116, 'ink', 'priority', '19n − 9') + row(152, 'ink', 'weighted (run-queue head)', '14, whatever n is');
  return S.svg(680, y0 + h + 40, b);
};
module.exports.data = data;
if (require.main === module) process.stdout.write(module.exports());
