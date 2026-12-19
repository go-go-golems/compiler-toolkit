// Figure 13.3 — the trusted computing base of each arrangement, in non-blank, non-comment lines of the book's own code,
// measured from the source files by lib/os7.js tcb(). Red: the code OS-7 trusts that an instance per process does not.
const S = require('../_svg.js');
const fs = require('fs'), path = require('path');
const O = require('book:lib/os7');
const files = () => { const R = path.join(__dirname, '..', '..', 'lib'); return { machine: fs.readFileSync(path.join(R, 'machine.js'), 'utf8'), wat: fs.readFileSync(path.join(R, 'wat.js'), 'utf8'), os7: fs.readFileSync(path.join(R, 'os7.js'), 'utf8') }; };
const SHORT = ['engine', 'host kernel', 'kernel in module', 'compiler', 'assembler'];
module.exports = () => {
  const f = files(), rows = [['an instance per process', O.tcb('many', f)], ['OS-7', O.tcb('one', f)]];
  const X0 = 150, scale = 0.56;
  let b = S.text(16, 18, 'trusted lines of code', 'lbl mut');
  rows.forEach(([name, parts], i) => {
    const y = 40 + i * 70; let x = X0;
    b += S.text(16, y + 20, name, 'b');
    parts.forEach((p, j) => { const w = p.lines * scale, extra = j >= 2; b += S.rect(x, y, w, 30, extra ? 'f-sel acc' : j === 0 ? 'f-fill2' : 'f-fill', extra ? 'stroke-width="1"' : '') + S.text(x + w / 2, y + 19, p.lines, extra ? 'acc' : '', 'middle'); b += S.text(x + 2, y + 44 + (j === 2 || j === 4 ? 14 : 0), SHORT[j], extra ? 'acc' : 'mut', 'start', 'font-size="9.5"'); x += w; });
    b += S.text(x + 8, y + 19, `${parts.reduce((s, p) => s + p.lines, 0)} lines`, 'b');
  });
  b += S.text(16, 196, 'Both trust the engine and the host kernel. OS-7 also trusts the code that makes isolation: its compiler, the assembler', 'mut');
  b += S.text(16, 210, 'that turns the compiler’s text into bytes, and the kernel functions compiled into the module.', 'mut');
  return S.svg(680, 220, b);
};
module.exports.files = files;
if (require.main === module) process.stdout.write(module.exports());
