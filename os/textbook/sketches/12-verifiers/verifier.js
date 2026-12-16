// verifier.js — OS-6 Sieve's verifier checking one extension, one instruction at a time: the interval it knows for
// every local and operand-stack slot before each instruction, the joins where control flow merges, each pass over a
// loop, and the verdict. Links (the precision fix of §12.5) and the loop strategy can be switched.
const { wat } = require('book:lib/wat');
const O = require('book:lib/os6');
const P = require('book:lib/programs-12');
const D = require('book:lib/draw');
const C = D.C;
const PROGRAMS = { count: P.count, word: P.word, wrap: P.wrap, sum: P.sum, loop20: P.countTo(20), spin: P.spin, echo: P.echo, flood: P.flood };

exports.meta = {
  title: 'Sieve verifier',
  chapter: '12',
  about: 'The verifier of OS-6 Sieve proves an extension safe by abstract interpretation over intervals. Step through what it knows before each instruction.',
  size: [640, 440],
  params: {
    program: { value: 'word', options: Object.keys(PROGRAMS) },
    links: { value: 'off', options: ['off', 'on'] },
    loops: { value: 'unroll', options: ['unroll', 'widen'] },
    step: { value: -1, min: -1, max: 1700, step: 1, label: 'step (−1 plays)' },
    rate: { value: 4, min: 1, max: 60, step: 1, label: 'instructions per second' },
  },
};

exports.setup = ({ params }) => {
  const src = PROGRAMS[params.program];
  const r = O.verify(wat(src), { links: params.links === 'on', loops: params.loops, trace: true });
  const listing = D.funcLines(src, 'run');
  return { r, listing };
};

const linkText = (e, names) => e.links.map(({ l, d }) => `= ${names[l] || '$' + l}${d ? (d > 0 ? ` + ${d}` : ` − ${-d}`) : ''}`).join(', ');

exports.draw = (ctx, env) => {
  const { w, h, state: S } = env, T = S.r.trace, names = S.listing.names;
  const k = D.stepAt(env, T.length, env.params.rate);
  const cur = k > 0 ? T[k - 1] : null;
  D.clear(ctx, w, h);
  D.text(ctx, `verify · ${env.params.program}`, 12, 20, { bold: true, size: 13 });
  D.text(ctx, `links ${env.params.links} · loops ${env.params.loops}`, 150, 20, { color: C.mut });
  const done = k === T.length;
  D.text(ctx, done ? (S.r.ok ? 'accepted' : 'rejected') : 'checking', w - 12, 20, { align: 'right', bold: true, color: done && !S.r.ok ? C.acc : C.ink });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  // listing
  const L = S.listing.lines, lh = 14, top = 62, rows = Math.floor((h - 120) / lh);
  D.label(ctx, 'extension: run(len)', 12, 48);
  const pc = cur ? cur.pc : -1, first = Math.max(0, Math.min(L.length - rows, pc - Math.floor(rows / 2)));
  const bad = done && !S.r.ok ? S.r.pc : -1;
  for (let i = first; i < Math.min(L.length, first + rows); i++) {
    const y = top + (i - first) * lh;
    if (i === pc) D.box(ctx, 8, y - 10.5, 268, lh, C.sel, null);
    D.text(ctx, String(i).padStart(2, ' '), 14, y, { mono: true, size: 10.5, color: C.mut });
    D.text(ctx, L[i], 38, y, { mono: true, size: 10.5, color: i === bad || i === pc ? C.acc : C.ink });
  }
  // the facts before the marked instruction
  const x = 292;
  D.label(ctx, 'known before the marked instruction', x, 48);
  if (cur && cur.note) D.text(ctx, cur.note === 'reject' ? 'rejected here' : cur.note, x, 66, { bold: true, color: cur.note === 'reject' || cur.note === 'widen' ? C.acc : C.ink });
  const st = cur && cur.state;
  D.label(ctx, 'locals', x, 92);
  names.forEach((n, i) => { D.text(ctx, n, x, 110 + i * 16, { mono: true, color: C.mut }); D.text(ctx, st ? O.show(st.locals[i]) : '', x + 80, 110 + i * 16, { mono: true }); });
  const sy = 120 + names.length * 16;
  D.label(ctx, 'operand stack, top first', x, sy);
  if (st && !st.stack.length) D.text(ctx, 'empty', x, sy + 18, { color: C.mut });
  if (st) st.stack.slice().reverse().slice(0, 6).forEach((e, i) => { D.box(ctx, x, sy + 8 + i * 22, 140, 20, C.fill2, null); D.text(ctx, O.show(e.v), x + 8, sy + 22 + i * 22, { mono: true }); const t = linkText(e, names); if (t) D.text(ctx, t, x + 148, sy + 22 + i * 22, { mono: true, size: 10, color: C.acc }); });
  // footer
  D.rule(ctx, 0, h - 52, w, h - 52, C.hair);
  D.text(ctx, `step ${k} of ${T.length}`, 12, h - 32, { mono: true, bold: true });
  D.text(ctx, `${S.r.work.toLocaleString('en-US')} instructions analysed; the other steps mark loop heads`, 140, h - 32, { color: C.mut, size: 10.5 });
  const passes = Object.values(S.r.loops).map((l) => l.passes);
  if (passes.length) D.text(ctx, `loop: ${passes[0]} ${env.params.loops === 'unroll' ? 'iterations followed' : 'passes to a fixpoint'}`, w - 12, h - 32, { color: C.mut, align: 'right' });
  if (done) D.text(ctx, S.r.ok ? `safe; result ${O.show(S.r.result)}${Object.values(S.r.loops).some((l) => !l.bounded) ? '; termination not proven' : ''}` : S.r.error, 12, h - 12, { color: S.r.ok ? C.ink : C.acc, size: 10.5 });
};
