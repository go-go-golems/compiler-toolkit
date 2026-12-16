// Figure 2.2 — clamp translated from the stack machine to SSA by lib/ssa.js, one row per instruction: the stack of
// names after it, which value each local names, and the SSA line it emits, if any. lib/ssa.js prints the same text
// as compiler-toolkit's translator (checks/02-bench.js).
const S = require('../_svg.js');
const { wat } = require('book:lib/wat'), P = require('book:lib/programs'), { decode } = require('book:lib/machine'), { toSSA } = require('book:lib/ssa');
const D = require('book:lib/draw');
module.exports = () => {
  const r = toSSA(decode(wat(P.clamp))), src = D.funcLines(P.clamp, 'clamp').lines;
  const rows = r.steps, rh = 17, y0 = 40;
  const cols = { pc: 16, ins: 40, stack: 190, loc: 360, out: 470 };
  let s = S.text(cols.ins, 18, 'Wasm instruction', 'lbl mut') + S.text(cols.stack, 18, 'stack of names after it', 'lbl mut') + S.text(cols.loc, 18, '$t names', 'lbl mut') + S.text(cols.out, 18, 'SSA line emitted', 'lbl mut');
  s += S.line(16, 26, 664, 26, 'ink', 1);
  let emitted = 0;
  rows.forEach((st, i) => {
    const y = y0 + i * rh, newLine = st.emitted > emitted ? r.lines[st.emitted - 1] : null;
    if (newLine && !newLine.startsWith('ret')) s += S.rect(cols.out - 6, y - 12, 200, rh - 2, 'f-sel', 'stroke="none"');
    s += S.text(cols.pc, y, i, 'mut', 'start', S.mono);
    s += S.text(cols.ins, y, src[i], st.op.startsWith('local.set') ? 'acc' : '', 'start', S.mono);
    s += S.text(cols.stack, y, st.stack.join(' ') || '–', st.stack.length ? '' : 'mut', 'start', S.mono);
    s += S.text(cols.loc, y, st.locals[3] || 'no name yet (holds 0)', st.locals[3] ? '' : 'mut', 'start', S.mono);
    if (newLine) s += S.text(cols.out, y, newLine, newLine.startsWith('ret') ? 'acc' : '', 'start', S.mono);
    emitted = st.emitted;
  });
  const yb = y0 + rows.length * rh + 4;
  s += S.line(16, yb - 10, 664, yb - 10, 'hair', 1);
  s += S.text(cols.ins, yb + 6, `${rows.length} instructions in, ${r.lines.length - 1} SSA values and a return out: local.get and local.set emit nothing`, 'mut');
  return S.svg(680, yb + 14, s);
};
if (require.main === module) process.stdout.write(module.exports());
