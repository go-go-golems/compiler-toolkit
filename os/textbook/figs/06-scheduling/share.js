// Figure 6.4 — proportional share: three processes that never end, with weights 300, 200 and 100, under lottery
// (five seeds) and stride. After every slice: the largest difference, in quanta, between the steps a process has
// received and the steps its weight entitles it to (lib/sched-06.js, proportional).
const S = require('../_svg.js');
const X6 = require('book:lib/sched-06');
module.exports = () => {
  const lot = [1, 2, 3, 4, 5].map((seed) => X6.proportional('lottery', { seed })), st = X6.proportional('stride');
  const N = Math.min(...lot.map((l) => l.err.length), st.err.length), E = 22;
  const x0 = 60, y0 = 24, w = 440, h = 200, X = (n) => x0 + (n / N) * w, Y = (e) => y0 + h - (Math.min(e, E) / E) * h;
  let b = S.text(x0, 14, 'largest error against entitlement, in quanta', 'lbl mut');
  for (const e of [0, 5, 10, 15, 20]) b += S.line(x0 - 4, Y(e), x0 + w, Y(e), 'hair', 1) + S.text(x0 - 8, Y(e) + 4, e, 'mut', 'end');
  const poly = (err, cls, sw) => `<polyline points="${err.slice(0, N).map((e, n) => `${S.r(X(n + 1))},${S.r(Y(e))}`).join(' ')}" fill="none" class="${cls}" stroke-width="${sw}"/>`;
  for (const l of lot) b += poly(l.err, 'ink', 0.7);
  b += `<polyline points="${Array.from({ length: 61 }, (_, i) => { const n = (i / 60) * N; return `${S.r(X(n))},${S.r(Y(Math.sqrt(n / 4)))}`; }).join(' ')}" fill="none" class="mut dash" stroke-width="1.2"/>`;
  b += poly(st.err, 'acc', 1.1);
  for (const n of [0, 200, 400, N]) b += S.text(X(n), y0 + h + 16, n, 'mut', n === 0 ? 'start' : 'middle');
  b += S.text(x0 + w / 2, y0 + h + 32, 'slices so far', 'mut', 'middle');
  // legend and final shares
  const lx = 524;
  b += S.line(lx, 40, lx + 20, 40, 'ink', 0.7) + S.text(lx + 26, 44, 'lottery, 5 seeds');
  b += S.line(lx, 60, lx + 20, 60, 'mut dash', 1.2) + S.text(lx + 26, 64, '√(n/4)');
  b += S.line(lx, 80, lx + 20, 80, 'acc', 1.6) + S.text(lx + 26, 84, 'stride', 'acc');
  b += S.text(lx, 116, `shares after ${N} slices`, 'lbl mut');
  b += S.text(lx, 134, 'entitled: 0.500 · 0.333 · 0.167', 'mut', 'start', 'font-size="9.5"');
  b += S.text(lx, 150, `stride: ${st.shares.map((s) => s.toFixed(3)).join(' · ')}`, 'acc', 'start', 'font-size="9.5"');
  lot.forEach((l, i) => { b += S.text(lx, 166 + i * 14, `lottery ${i + 1}: ${l.shares.map((s) => s.toFixed(3)).join(' · ')}`, '', 'start', 'font-size="9.5"'); });
  return S.svg(680, y0 + h + 42, b);
};
if (require.main === module) process.stdout.write(module.exports());
