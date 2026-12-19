// Figure 6.2 — the fuel pass over sum (Chapter 2's loop): the input on the left, the output on the right. The pass
// (lib/meter-06.js) adds an import and a global, and a check at the function's entry and at the loop's head.
const S = require('../_svg.js');
const P = require('book:lib/programs'), { meter, CHECK } = require('book:lib/meter-06');
const CW = 5.8, LH = 13, FS = 'font-size="9.6"';
// a function header is too wide for a column: break it before its first (param …)
const wrap = (L) => { const m = L.match(/^(\s*\(func [^(]*\(export "[^"]*"\))\s+(.*)$/); return m ? [m[1], ' '.repeat(m[1].match(/^\s*/)[0].length + 6) + m[2]] : [L]; };
const line = (x, y, L, cls = '') => { const ind = L.match(/^\s*/)[0].length; return S.text(x + ind * CW, y, L.trim(), cls, 'start', S.mono + ' ' + FS); };
module.exports = () => {
  const src = P.sum.split('\n').flatMap(wrap), out = meter(P.sum), lines = out.text.split('\n'), ins = new Set(out.inserted);
  const top = 40;
  let b = S.text(16, 16, 'input: sum', 'lbl mut') + S.text(356, 16, 'output: sum after the fuel pass', 'lbl mut');
  src.forEach((L, i) => { b += line(16, top + i * LH, L); });
  let y = top, i = 0, k = 0;
  while (i < lines.length) {
    if (ins.has(i) && lines[i].trim() === CHECK[0]) {
      const x = 356 + lines[i].match(/^\s*/)[0].length * CW;
      b += S.rect(x - 4, y - 10, 664 - x, 28, 'f-sel acc', 'stroke-width="1"');
      b += S.text(x + 2, y + 2, '$fuel −= 1', 'acc', 'start', S.mono + ' ' + FS);
      b += S.text(x + 2, y + 14, 'if $fuel = 0: call $preempt', 'acc', 'start', S.mono + ' ' + FS);
      b += S.text(656, y + 2, k++ === 0 ? 'entry' : 'loop head', 'mut', 'end', FS);
      y += 2 * LH + 6; i += CHECK.length; continue;
    }
    for (const L of wrap(lines[i])) { b += line(356, y, L, ins.has(i) ? 'acc' : ''); y += LH; }
    i++;
  }
  b += S.arrow(296, top + 4 * LH, 340, top + 4 * LH, 'ink', 1.2) + S.text(318, top + 4 * LH - 6, 'pass', 'mut', 'middle', FS);
  const h = Math.max(top + src.length * LH, y) + 6;
  b += S.text(16, h + 6, `The program's ${P.sum.split('\n').length} lines become ${lines.length}: ${out.checks} checks of ${CHECK.length} instructions each (red boxes), one import and one global.`, 'mut');
  b += S.text(16, h + 21, 'Each function header is drawn on two lines here, and counted as one.', 'mut');
  return S.svg(680, h + 32, b);
};
if (require.main === module) process.stdout.write(module.exports());
