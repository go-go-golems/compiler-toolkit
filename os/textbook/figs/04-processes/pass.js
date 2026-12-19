// Figure 4.2 — the bounds-check pass on hello's _start: the input listing on the left, the output of lib/sfi.js on the
// right, inserted lines in red. Both listings are the real text (lib/programs.js and sfi's output), one line per pc.
const S = require('../_svg.js');
const P = require('book:lib/programs'), { sfi } = require('book:lib/sfi'), D = require('book:lib/draw');
module.exports = () => {
  const before = D.funcLines(P.hello).lines, r = sfi(P.hello, { mode: 'check' });
  const outLines = r.src.split('\n'), head = outLines.findIndex((l) => l.includes('(func') && l.includes('"_start"'));
  const after = D.funcLines(r.src).lines, inserted = after.map((_, k) => r.origin[head + 1 + k] === -1);
  const lh = 13.4, top = 46;
  let b = '';
  const col = (x, title, lines, mark) => {
    b += S.text(x, 18, title, 'lbl mut');
    lines.forEach((t, i) => {
      const yy = top + i * lh, red = mark && mark[i], load = t === 'i32.load8_u';
      if (red) b += S.rect(x - 2, yy - 10, 268, lh, 'f-sel', 'stroke="none"');
      b += S.text(x, yy, String(i).padStart(2, ' '), 'mut', 'start', S.mono + ' font-size="10"');
      b += S.text(x + 22, yy, t, red ? 'acc' : load ? 'b' : '', 'start', S.mono + ' font-size="10"');
    });
  };
  col(24, `input: hello's _start, ${before.length} lines`, before);
  col(370, `output of sfi(hello, { mode: 'check' }), ${after.length} lines`, after, inserted);
  const li = before.indexOf('i32.load8_u'), lo = after.indexOf('i32.load8_u');
  b += S.arrow(150, top + li * lh - 4, 362, top + lo * lh - 4, 'mut', 1);
  const yl = top + before.length * lh + 12;
  b += S.text(24, yl, 'per byte: 12 instructions; 12n + 8 steps', '');
  b += S.text(24, yl + 30, 'the pass also declares', 'mut');
  b += S.text(24, yl + 46, '(local $sfi_a i32)', 'mut', 'start', S.mono + ' font-size="10"');
  b += S.text(24, yl + 60, `(global $sfi_lim1 (mut i32) (i32.const ${r.src.match(/sfi_lim1 \(mut i32\) \(i32\.const (\d+)\)/)[1]}))`, 'mut', 'start', S.mono + ' font-size="10"');
  b += S.text(374, top + after.length * lh + 12, 'per byte: 17 instructions; 17n + 13 steps', 'acc');
  return S.svg(680, top + after.length * lh + 22, b);
};
if (require.main === module) process.stdout.write(module.exports());
