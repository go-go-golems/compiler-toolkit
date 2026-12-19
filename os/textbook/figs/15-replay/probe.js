// Figure 15.1 — instrumentation inserts a probe: race's _start before (input) and after (output) probe(…, guard),
// with the inserted lines in red. Both listings are the program text the chapter runs (lib/programs-15.js, probe).
const S = require('../_svg.js');
const P = require('book:lib/programs-15');
const { probe } = require('book:lib/replay15');
module.exports = () => {
  const cut = (src) => { const L = src.split('\n'); return L.slice(0, L.findIndex((l) => l.includes('call $print')) + 1); };
  const a = cut(P.race(5)), b = cut(probe(P.race(5), { after: 'loop $work', guard: true }));
  // which lines of b are new: walk both lists in order
  const added = new Set(); for (let i = 0, j = 0; j < b.length; j++) { if (i < a.length && a[i] === b[j]) i++; else added.add(j); }
  const lh = 11.6, top = 34;
  let s = S.text(16, 16, 'input: race', 'lbl mut') + S.text(352, 16, 'output: probe(race, { after: "loop $work", guard: true })', 'lbl mut');
  const show = (x, lines, mark) => lines.forEach((t, i) => {
    const y = top + i * lh, hot = mark && mark.has(i);
    if (hot) s += S.rect(x - 4, y - 9, 322, lh, 'f-sel', 'stroke-width="0"');
    s += S.text(x, y, t.replace(/^  /, ''), hot ? 'acc' : '', 'start', S.mono + ' font-size="9"');
  });
  show(16, a, null); show(352, b, added);
  const loopA = a.findIndex((l) => l.trim() === 'loop $work'), loopB = b.findIndex((l) => l.trim() === 'loop $work');
  const endA = a.findIndex((l) => l.trim() === 'br $work'), endB = b.findIndex((l) => l.trim() === 'br $work');
  const brace = (x, i0, i1, label, cls) => { const y0 = top + i0 * lh - 7, y1 = top + i1 * lh + 2; s += S.line(x, y0, x, y1, cls, 1) + S.line(x - 4, y0, x, y0, cls, 1) + S.line(x - 4, y1, x, y1, cls, 1); label.forEach((t, k) => { s += S.text(x + 6, (y0 + y1) / 2 + k * 13 - (label.length - 1) * 6, t, cls === 'acc' ? 'acc' : 'mut'); }); };
  brace(236, loopA + 1, endA, ['9 steps', 'per iteration'], 'mut');
  brace(578, loopB + 1, endB, ['11 steps disabled,', '14 enabled', '+1 crossing'], 'acc');
  return S.svg(680, top + b.length * lh + 6, s);
};
