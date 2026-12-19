// translate.js — straight-line WebAssembly to SSA, one instruction per step (lib/ssa.js). Left: the Wasm function
// with the instruction just translated marked. Middle: the stack of names and what each local names. Right: the SSA
// lines emitted so far, in Mid's notation; at the end, the text compiler-toolkit's own translator prints.
const { wat } = require('book:lib/wat');
const { decode } = require('book:lib/machine');
const { toSSA, midText } = require('book:lib/ssa');
const CTK = require('book:lib/ctk');
const P = require('book:lib/programs');
const D = require('book:lib/draw');
const C = D.C;
const NAMES = { priority: 'priority', clamp: 'clamp' };

exports.meta = {
  title: 'Stack to SSA',
  chapter: '2',
  about: 'Translate a straight-line Wasm function to SSA by running its operand stack on names instead of values. Watch which instructions emit a line and which only move names.',
  size: [640, 380],
  params: {
    program: { value: 'clamp', options: ['priority', 'clamp'] },
    step: { value: -1, min: -1, max: 20, step: 1, label: 'step (−1 plays)' },
    rate: { value: 2, min: 1, max: 10, step: 1, label: 'steps per second' },
  },
};

exports.setup = ({ params }) => {
  const src = P[params.program], bytes = wat(src), r = toSSA(decode(bytes));
  const listing = D.funcLines(src, NAMES[params.program]);
  return { r, listing, toolkit: String(CTK.lift(bytes).ir.fn('f0')), ours: midText(r) };
};

exports.draw = (ctx, env) => {
  const { w, h, state: S } = env, steps = S.r.steps;
  const k = D.stepAt(env, steps.length, env.params.rate), st = k > 0 ? steps[k - 1] : null;
  D.clear(ctx, w, h);
  D.text(ctx, `stack → SSA · ${env.params.program}`, 12, 20, { bold: true, size: 13 });
  D.text(ctx, k === steps.length ? 'translated' : k === 0 ? 'nothing translated yet' : `translated row ${k - 1} (rows 0 to ${steps.length - 1})`, w - 12, 20, { align: 'right', bold: true });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  D.label(ctx, 'wasm', 12, 48);
  S.listing.lines.forEach((l, i) => {
    const y = 64 + i * 15, on = st && st.pc === i;
    if (on) D.box(ctx, 8, y - 11, 196, 15, C.sel, null);
    D.text(ctx, String(i).padStart(2, ' '), 14, y, { mono: true, size: 10.5, color: C.mut });
    D.text(ctx, l, 36, y, { mono: true, size: 10.5, color: on ? C.acc : st && i < st.pc ? C.ink : C.mut });
  });
  const sx = 220;
  D.label(ctx, 'stack of names', sx, 48);
  const stack = st ? st.stack : [];
  if (!stack.length) D.text(ctx, 'empty', sx, 70, { color: C.mut });
  stack.slice().reverse().forEach((v, i) => { D.box(ctx, sx, 56 + i * 22, 70, 20, C.fill2, null); D.text(ctx, v, sx + 35, 70 + i * 22, { mono: true, align: 'center' }); });
  D.label(ctx, 'what each local names', sx, 190);
  S.listing.names.forEach((n, i) => { const v = st ? st.locals[i] : i < S.r.nparams ? `%${i}` : null; D.text(ctx, n, sx, 208 + i * 16, { mono: true, color: C.mut }); D.text(ctx, v || '0, not set', sx + 120, 208 + i * 16, { mono: true, align: 'right', color: v ? C.ink : C.mut }); });
  const ox = 370;
  D.label(ctx, 'SSA emitted', ox, 48);
  const n = st ? st.emitted : 0;
  S.r.lines.slice(0, n).forEach((l, i) => { const fresh = st && i === n - 1 && st.emitted > (k > 1 ? steps[k - 2].emitted : 0); D.text(ctx, l, ox, 70 + i * 16, { mono: true, color: fresh ? C.acc : C.ink }); });
  if (st && !(st.emitted > (k > 1 ? steps[k - 2].emitted : 0))) D.text(ctx, 'this instruction emitted nothing', ox, 70 + n * 16 + 6, { color: C.mut, size: 10 });
  D.rule(ctx, 0, h - 64, w, h - 64, C.hair);
  if (k === steps.length) {
    D.text(ctx, 'compiler-toolkit prints the same function:', 12, h - 44, { color: C.mut });
    D.text(ctx, S.toolkit === S.ours ? 'identical text (checked)' : 'different text', 12, h - 26, { bold: true, color: S.toolkit === S.ours ? C.ink : C.acc });
  } else D.text(ctx, 'push: a name goes on the stack · an operation: pops names, emits one SSA line, pushes its new name', 12, h - 34, { color: C.mut, size: 10.5 });
};
