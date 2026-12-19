// Figure 18.3 — how validateState checks one frame: _start of wc around instruction 23, with the blocks that enclose
// it and validation's stack height before each instruction (lib/machine.js validate with trace), against the frame
// as received honestly and as forged (its innermost open block moved by one instruction).
const S = require('../_svg.js');
const O = require('book:lib/os9b'), P = require('book:lib/programs-18'), D = require('book:lib/draw');
const { decode, validate } = require('book:lib/machine'), { wat } = require('book:lib/wat');
module.exports = () => {
  const code = wat(P.wc()), mod = decode(code), fi = 5, f = mod.funcs[fi - mod.imports.length], v = validate(mod, { trace: true });
  const after = new Map(v.trace.filter((t) => t.func === fi).map((t) => [t.pc, t.stack.length]));
  const before = (pc) => (pc === 0 ? 0 : after.get(pc - 1));
  const L = D.funcLines(P.wc()).lines;
  const w = O.world(), p = w.alpha.spawn(P.wc()); w.runTo(p, 1000);
  const fr = p.machine.frames[0], PC = fr.pc, honest = fr.labels.map((l) => ({ pc: l.pc, height: l.height })), forged = honest.map((l, j) => (j === 2 ? { ...l, pc: l.pc + 1 } : l));
  const r = w.migrate(p, 'beta', { forge: (s) => { s.frames[0].labels[2].pc += 1; } });
  const blocks = []; f.code.forEach((ins, i) => { if (['block', 'loop', 'if'].includes(ins.op)) blocks.push({ pc: i, end: ins.endAt, op: ins.op, name: L[i].split(' ')[1] }); });
  const enclosing = blocks.filter((b) => b.pc < PC && PC <= b.end);
  const from = 2, to = 26, lh = 14, top = 34, X = 150;
  let b = '';
  b += S.text(16, 16, `_start of wc: the code and validation's heights`, 'b');
  b += S.text(16, top - 4, 'pc', 'lbl mut') + S.text(56, top - 4, 'height', 'lbl mut');
  for (let i = from; i <= to; i++) {
    const y = top + (i - from) * lh + 10, on = i === PC;
    if (on) b += S.rect(10, y - 10, 290, lh, 'f-sel', 'stroke-width="0"');
    b += S.text(30, y, i, on ? 'acc' : 'mut', 'end', S.mono + ' font-size="10"') + S.text(70, y, before(i), on ? 'acc' : 'mut', 'end', S.mono + ' font-size="10"');
    b += S.text(X, y, L[i], on ? 'acc' : '', 'start', S.mono + ' font-size="10"');
  }
  // brackets for the enclosing blocks, outermost first
  enclosing.forEach((bl, j) => {
    const x = 90 + j * 12, y0 = top + (Math.max(bl.pc, from) - from) * lh + 4, y1 = top + (Math.min(bl.end, to + 1) - from) * lh + 8;
    b += S.line(x, y0, x, y1, 'ink', 1.2) + S.line(x, y0, x + 5, y0, 'ink', 1.2);
  });
  b += S.text(16, top + (to - from + 1) * lh + 22, `the ${enclosing.length} blocks that enclose pc ${PC}: ${enclosing.map((e) => `${e.op} at ${e.pc}`).join(', ')}`, '', 'start', 'font-size="10"');
  // the frame as received
  const col = (x, title, labels, bad) => {
    b += S.text(x, 40, title, 'b');
    b += S.text(x, 58, `pc ${PC}, stack ${p.machine.stack.length - fr.base} value${p.machine.stack.length - fr.base === 1 ? '' : 's'} (validation: ${before(PC)})`, '', 'start', 'font-size="10"');
    b += S.text(x, 80, 'open blocks', 'lbl mut');
    labels.forEach((l, j) => { const wrong = bad && l.pc !== enclosing[j].pc; b += S.text(x, 98 + j * 16, `${j}: pc ${l.pc}, height ${l.height}`, wrong ? 'acc' : '', 'start', S.mono + ' font-size="10"'); b += S.text(x + 118, 98 + j * 16, wrong ? '≠ ' + enclosing[j].pc : '✓', wrong ? 'acc' : 'mut', 'start', 'font-size="10"'); });
  };
  col(340, 'honest frame', honest, false); col(510, 'forged frame', forged, true);
  b += S.text(340, 190, 'accepted', 'mut') + S.text(510, 190, 'refused:', 'acc');
  const msg = r.error.replace(/^frame 0 \(_start, pc \d+\): /, '');
  const words = msg.split(' '), linesOut = ['']; for (const wd of words) { if ((linesOut[linesOut.length - 1] + ' ' + wd).length > 30) linesOut.push(wd); else linesOut[linesOut.length - 1] = (linesOut[linesOut.length - 1] + ' ' + wd).trim(); }
  linesOut.forEach((l, i) => { b += S.text(510, 206 + i * 14, l, 'acc', 'start', 'font-size="10"'); });
  return S.svg(680, top + (to - from + 1) * lh + 34, b);
};
if (require.main === module) process.stdout.write(module.exports());
