// Figure 1.4 — validation as a pass over the instructions: the type stack after each instruction of hello's _start
// (from lib/machine.js validate with trace), the nesting of its block and loop, and a function the validator rejects.
const S = require('../_svg.js');
const { wat } = require('book:lib/wat'), P = require('book:lib/programs'), { decode, validate } = require('book:lib/machine');
module.exports = () => {
  const v = validate(decode(wat(P.hello)), { trace: true }), T = v.trace;
  const cw = 33, x0 = 96, labY = 64, stackTop = 76, box = 15;
  let b = S.text(16, 16, 'hello: _start', 'lbl mut') + S.text(16, 30, 'valid', 'mut');
  T.forEach((t, i) => {
    const cx = x0 + i * cw + cw / 2;
    b += `<text x="${S.r(cx - 2)}" y="${labY}" transform="rotate(-48 ${S.r(cx - 2)} ${labY})" ${S.mono} font-size="10">${S.esc(i === T.length - 1 ? 'end (fn)' : t.op)}</text>`;
    // the type stack after the instruction, drawn bottom-up with the top of the stack highest
    const n = t.stack.length;
    t.stack.forEach((ty, k) => { const y = stackTop + (2 - k) * (box + 2); b += S.rect(cx - 13, y, 26, box, 'f-fill2') + S.text(cx, y + 11, ty, '', 'middle', 'font-size="9"'); });
    if (!n) b += S.text(cx, stackTop + 2 * (box + 2) + 11, '–', 'mut', 'middle');
  });
  // control nesting: one bar per block and loop, spanning the instructions inside it
  const barY = stackTop + 3 * (box + 2) + 10;
  const spans = [{ from: 0, to: 16, name: 'the function', lvl: 0 }, { from: 0, to: 15, name: 'block $done', lvl: 1 }, { from: 1, to: 14, name: 'loop $next', lvl: 2 }];
  for (const s of spans) { const xa = x0 + s.from * cw + cw / 2, xb = x0 + s.to * cw + cw / 2, y = barY + s.lvl * 14; b += S.line(xa, y, xb, y, 'ink', 1.2) + S.line(xa, y - 4, xa, y + 4, 'ink', 1.2) + S.line(xb, y - 4, xb, y + 4, 'ink', 1.2) + S.text(xb + 6, y + 4, s.name, 'mut'); }
  b += S.text(16, stackTop + 2 * (box + 2) + 11, 'type stack', 'mut') + S.text(16, barY + 4, 'labels', 'mut');
  // the br at pc 13 makes the rest of the loop unreachable: mark it
  const brX = x0 + 13 * cw + cw / 2;
  b += S.text(brX, stackTop - 4, 'branch', 'acc', 'middle', 'font-size="9"');
  // second row: a function the validator rejects, with its message
  const y2 = barY + 60, u = validate(decode(wat(P.invalid.underflow)), { trace: true });
  b += S.line(16, y2 - 14, 664, y2 - 14, 'hair', 1);
  b += S.text(16, y2 + 6, 'underflow: f', 'lbl mut') + S.text(16, y2 + 20, 'rejected', 'acc');
  const ops = ['i32.const 1', 'i32.add'];
  ops.forEach((op, i) => {
    const x = x0 + i * 92;
    b += S.rect(x, y2 - 4, 84, 20, i === u.pc ? 'f-sel acc' : 'f-paper', i === u.pc ? 'stroke-width="1"' : '');
    b += S.text(x + 42, y2 + 10, op, i === u.pc ? 'acc' : '', 'middle', S.mono);
  });
  b += S.rect(x0, y2 + 24, 26, box, 'f-fill2') + S.text(x0 + 13, y2 + 35, 'i32', '', 'middle', 'font-size="9"');
  b += S.text(x0 + 32, y2 + 35, 'after i32.const: one value', 'mut');
  b += S.text(x0 + 192, y2 + 10, `pc ${u.pc}: ${u.error}`, 'acc');
  b += S.text(x0 + 192, y2 + 26, 'i32.add needs two i32 values; only one is on the stack', 'mut');
  return S.svg(680, y2 + 48, b);
};
if (require.main === module) process.stdout.write(module.exports());
