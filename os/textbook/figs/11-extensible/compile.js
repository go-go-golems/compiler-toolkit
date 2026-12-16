// Figure 11.2 — the filter compiler as a pass over code: the bytecode of the console-write filter (input, left) and
// the WebAssembly function lib/filter11.js generates from it (output, right), each instruction's sequence beside it.
const S = require('../_svg.js');
const F = require('book:lib/filter11');
const SRC = 'to == console && op == write && byte[len - 1] == 10';
module.exports = () => {
  const f = F.parse(SRC), code = F.bytecode(f.root, f.params), nodes = F.postorder(f.root);
  const seqs = nodes.map((v) => F.compileBody(Object.assign(Object.create(v), { args: [] }), f.params));
  seqs.push(['end']);   // RET: the function's end returns the value on the stack
  const top = 44, lh = 12.6, lx = 16, rx = 360;
  const total = seqs.reduce((n, q) => n + q.length, 0);
  let b = S.text(lx, 18, `input: bytecode, ${code.length} instructions`, 'lbl mut') + S.text(rx, 18, `output: the generated function, ${total} instructions`, 'lbl mut');
  b += S.text(lx, 32, SRC, 'mut', 'start', S.mono);
  let y = top;
  code.forEach((c, i) => {
    const n = seqs[i].length, h = n * lh, hot = c.text === 'BYTE';
    const by = y + h / 2 - lh / 2;
    b += S.rect(lx, by - 9, 120, lh + 2, hot ? 'f-sel acc' : 'f-fill', hot ? 'stroke-width="1"' : '');
    b += S.text(lx + 6, by + 1, String(i).padStart(2, ' '), 'mut', 'start', S.mono) + S.text(lx + 28, by + 1, c.text, hot ? 'acc' : '', 'start', S.mono);
    b += S.line(lx + 124, by - 2, rx - 10, by - 2, hot ? 'acc' : 'hair', 1);
    b += S.line(rx - 10, y - 8, rx - 10, y + h - 10, hot ? 'acc' : 'mut', 1);
    seqs[i].forEach((l, j) => { b += S.text(rx, y + j * lh, l.replace(/^  /, '  '), hot ? 'acc' : '', 'start', S.mono); });
    if (hot) b += S.text(rx + 118, y, 'the bounds check: $i < len, else 0', 'acc');
    y += h + 3;
  });
  return S.svg(680, y + 6, b);
};
if (require.main === module) process.stdout.write(module.exports());
