// Figure 15.2 — the probe effect on race: what the program prints for budgets of 1 to 10 ms on the step clock,
// observed five ways. Every point is a run on the teaching machine (lib/replay15.js).
const S = require('../_svg.js');
const { wat } = require('book:lib/wat'), { decode, Machine } = require('book:lib/machine');
const R = require('book:lib/replay15'), P = require('book:lib/programs-15');
function count(budget, mode) {
  const host = R.consoleClock(); let hits = 0;
  const src = mode === 'none' || mode === 'host' ? P.race(budget) : R.probe(P.race(budget), { after: 'loop $work', guard: mode !== 'unguarded' });
  if (mode === 'host') { R.traceRun(wat(src), host.imports); return { n: +host.con.text(), hits }; }
  const m = new Machine(decode(wat(src)), { ...host.imports, trace: { hit: () => { hits++; } } });
  if (mode === 'guarded on') m.globals[0] = 1;
  m.call('_start'); m.run();
  return { n: +host.con.text(), hits, steps: m.counters.steps, crossings: m.counters.crossings };
}
const MODES = [['none', 'unobserved', 'ink'], ['host', 'host keeps every step', 'acc dash'], ['guarded off', 'disabled guarded probe,', 'mut'], ['unguarded', 'or unguarded probe', 'mut'], ['guarded on', 'enabled guarded probe', 'mut dash']];
module.exports = () => {
  const B = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const data = MODES.map(([m]) => B.map((b) => count(b, m).n));
  const L = { x: 56, y: 24, w: 440, h: 200 }, ymax = 120, X = (b) => L.x + ((b - 1) / 9) * L.w, Y = (v) => L.y + L.h - (v / ymax) * L.h;
  let s = S.text(L.x, 14, 'what race prints, against its budget', 'lbl mut');
  for (const v of [0, 40, 80, 120]) s += S.line(L.x - 4, Y(v), L.x + L.w, Y(v), 'hair', 1) + S.text(L.x - 8, Y(v) + 4, v, 'mut', 'end');
  for (const b of B) s += S.text(X(b), L.y + L.h + 16, b, 'mut', 'middle');
  s += S.text(L.x + L.w, L.y + L.h + 32, 'budget, milliseconds of the step clock', 'mut', 'end');
  MODES.forEach(([m, label, cls], i) => {
    const pts = data[i].map((v, k) => `${S.r(X(B[k]))},${S.r(Y(v))}`).join(' ');
    s += `<polyline points="${pts}" fill="none" class="${cls}" stroke-width="${m === 'host' ? 2 : 1.4}"/>`;
    if (m !== 'host') data[i].forEach((v, k) => { s += `<circle cx="${S.r(X(B[k]))}" cy="${S.r(Y(v))}" r="2.2" class="${m === 'none' ? 'f-ink' : 'f-mut'}"/>`; });
  });
  // labels at the right, with the 10 ms value
  const ly = [Y(data[0][9]) - 4, Y(data[0][9]) + 10, Y(data[2][9]) - 2, Y(data[3][9]) + 12, Y(data[4][9]) + 4];
  MODES.forEach(([m, label, cls], i) => { s += S.text(L.x + L.w + 8, ly[i], i === 2 ? label : `${label}: ${data[i][9]}`, cls.startsWith('acc') ? 'acc' : cls.startsWith('mut') ? 'mut' : ''); });
  s += S.line(X(5), L.y, X(5), L.y + L.h, 'hair dash', 1) + S.text(X(5) + 4, L.y + 10, `5 ms: ${data[0][4]}, ${data[2][4]}, ${data[4][4]}`, 'mut');
  return S.svg(680, L.y + L.h + 42, s);
};
module.exports.count = count;
