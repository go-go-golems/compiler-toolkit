// Figure 5.1 — a continuation as the teaching machine keeps it: deep(3) suspended in its second getc, its frames as
// m.snapshot() returns them, each with the instruction it will continue at, and what the kernel holds.
const S = require('../_svg.js');
const { wat } = require('book:lib/wat'), { decode, Machine } = require('book:lib/machine');
const P5 = require('book:lib/programs-05');
function teaching() {
  const src = P5.deep(3), mod = decode(wat(src)); let n = 0;
  const m = new Machine(mod, { os: { putc() {}, getc: () => (n++ === 0 ? 104 : Machine.SUSPEND) } });
  m.call('_start').run();
  return { mod, src, snap: m.snapshot(), status: m.status };
}
// the instruction text of function i of a book-style listing, by pc
const lines = (src) => {
  const out = []; let cur = null;
  for (const l of src.split('\n')) {
    const t = l.trim();
    if (/^\(func /.test(t)) { cur = []; out.push(cur); continue; }
    if (!cur) continue;
    const excess = (t.match(/\)/g) || []).length - (t.match(/\(/g) || []).length, ins = excess > 0 ? t.slice(0, t.length - excess).trim() : t;
    if (ins) cur.push(ins);
    if (excess > 0) { cur.push('end'); cur = null; }
  }
  return out;
};
module.exports = () => {
  const T = teaching(), L = lines(T.src), fr = T.snap.frames.slice().reverse();
  const name = (i) => T.mod.funcName(i).replace(/^f(\d)$/, (m, d) => `$f${d - 1}`);
  let b = S.text(16, 18, 'deep(3) suspended in getc: m.snapshot().frames, innermost first', 'lbl mut');
  const bx = 16, bw = 420, bh = 40, y0 = 30;
  b += S.rect(bx, y0, bw, 24, 'f-sel acc', 'stroke-width="1"') + S.text(bx + 8, y0 + 16, 'call os.getc: suspended, waiting for one i32', 'acc');
  fr.forEach((f, i) => {
    const y = y0 + 32 + i * (bh + 8), fn = L[f.func - T.mod.imports.length];
    b += S.rect(bx, y, bw, bh, i === 0 ? 'f-fill2' : 'f-paper');
    b += S.text(bx + 8, y + 16, name(f.func), 'b', 'start', S.mono) + S.text(bx + 80, y + 16, `pc ${f.pc}, continues at: ${fn[f.pc]}`, '', 'start', S.mono + ' font-size="10"');
    b += S.text(bx + 8, y + 32, f.locals.length ? `locals: $c = ${f.locals[0]} ('${String.fromCharCode(f.locals[0])}')` : 'no locals', 'mut', 'start', S.mono + ' font-size="10"');
    if (f.labels.length) b += S.text(bx + bw - 8, y + 32, `open: block at ${f.labels[0].pc}, loop at ${f.labels[1].pc}`, 'mut', 'end', 'font-size="10"');
  });
  const yEnd = y0 + 32 + fr.length * (bh + 8);
  const rx = 460;
  b += S.text(rx, y0 + 16, 'what the kernel holds', 'lbl mut');
  const facts = [['the Machine itself', ''], [`status: ${T.status}`, ''], ['pending: getc, one i32 result', ''], ['operand stack: empty', ''], [`memory: ${T.snap.memory.length} bytes`, ''], [`as JSON: ${JSON.stringify(T.snap).length} bytes`, 'acc'], ['resume(v): getc returns v', '']];
  facts.forEach(([t, cls], i) => { b += S.text(rx, y0 + 44 + i * 20, t, cls); });
  return S.svg(680, yEnd + 6, b);
};
module.exports.teaching = teaching;
if (require.main === module) process.stdout.write(module.exports());
