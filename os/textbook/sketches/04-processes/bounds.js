// bounds.js — a program before and after the bounds-check pass of lib/sfi.js, run on the teaching machine one step at a
// time. Left: _start after the pass, with the lines the pass inserted in red and the next instruction marked. Middle:
// operand stack and locals. Right: the last memory access, the console, and the steps of this build against the
// unchecked build of the same program.
const { wat } = require('book:lib/wat');
const { os0 } = require('book:lib/os0');
const { sfi } = require('book:lib/sfi');
const P = require('book:lib/programs'), P4 = require('book:lib/programs-04');
const D = require('book:lib/draw');
const C = D.C;

const PROGS = { hello: [P.hello, ''], sort: [P4.sort, 'sandbox'], oob: [P.oob, ''], upper: [P.upper, 'Hi, os-0!'] };

exports.meta = {
  title: 'The bounds-check pass',
  chapter: '4',
  about: 'A program after lib/sfi.js has put a check (or a mask) before every load and store. Step through it and count what the check costs.',
  size: [640, 480],
  params: {
    program: { value: 'hello', options: ['hello', 'sort', 'oob', 'upper'] },
    mode: { value: 'check', options: ['none', 'check', 'mask'] },
    step: { value: -1, min: -1, max: 1000, step: 1, label: 'step (−1 plays)' },
    rate: { value: 8, min: 1, max: 30, step: 1, label: 'steps per second' },
  },
};

exports.setup = ({ params }) => {
  const [src0, input] = PROGS[params.program];
  const r = params.mode === 'none' ? { src: src0, origin: src0.split('\n').map((_, i) => i) } : sfi(src0, { mode: params.mode });
  const run = os0(wat(r.src), { input, fuel: 100000, trace: true });
  const base = os0(wat(src0), { input, fuel: 100000 });
  const head = r.src.split('\n').findIndex((l) => l.includes('(func') && l.includes('"_start"'));
  const listing = D.funcLines(r.src), inserted = listing.lines.map((_, k) => r.origin[head + 1 + k] === -1);
  return { run, base, listing, inserted, input };
};

exports.draw = (ctx, env) => {
  const { w, h, state: S } = env, E = S.run.events;
  const k = D.stepAt(env, E.length, env.params.rate);
  const last = k > 0 ? E[k - 1] : null, next = k < E.length ? E[k] : null;
  D.clear(ctx, w, h);
  D.text(ctx, `${env.params.program} · ${env.params.mode === 'none' ? 'unchecked' : env.params.mode === 'check' ? 'checked by the pass' : 'masked by the pass'}`, 12, 20, { bold: true, size: 13 });
  const status = k < E.length ? 'running' : S.run.status;
  D.text(ctx, status, w - 12, 20, { align: 'right', bold: true, color: status === 'trapped' ? C.acc : C.ink });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  // listing, with inserted lines in red
  D.label(ctx, '_start after the pass', 12, 48);
  const L = S.listing.lines, lh = 14, top = 62, rows = Math.floor((h - 120) / lh);
  const pc = next ? next.pc : -1, first = Math.max(0, Math.min(L.length - rows, pc - Math.floor(rows / 2)));
  for (let i = first; i < Math.min(L.length, first + rows); i++) {
    const y = top + (i - first) * lh;
    if (i === pc) D.box(ctx, 8, y - 10.5, 262, lh, C.sel, null);
    D.text(ctx, String(i).padStart(2, ' '), 14, y, { mono: true, size: 10.5, color: C.mut });
    D.text(ctx, (S.inserted[i] ? '+ ' : '  ') + L[i], 34, y, { mono: true, size: 10.5, color: S.inserted[i] ? C.acc : C.ink, bold: i === pc });
  }
  // stack and locals
  const sx = 290;
  D.label(ctx, 'operand stack', sx, 48);
  const stack = last ? last.stack : [];
  if (!stack.length) D.text(ctx, 'empty', sx, 70, { color: C.mut });
  stack.slice().reverse().slice(0, 5).forEach((v, i) => { D.box(ctx, sx, 56 + i * 22, 120, 20, C.fill2, null); D.text(ctx, String(v), sx + 8, 70 + i * 22, { mono: true }); });
  D.label(ctx, 'locals', sx, 186);
  const locals = last ? last.locals : S.listing.names.map(() => 0);
  if (!S.listing.names.length) D.text(ctx, 'none', sx, 204, { color: C.mut });
  S.listing.names.forEach((n, i) => { D.text(ctx, n, sx, 204 + i * 15, { mono: true, color: n.startsWith('$sfi') ? C.acc : C.mut }); D.text(ctx, String(locals[i] ?? 0), sx + 130, 204 + i * 15, { mono: true, align: 'right' }); });
  // the last access, the console
  const rx = 440;
  D.label(ctx, 'last memory access', rx, 48);
  const acc = E.slice(0, k).reverse().find((e) => e.mem);
  if (acc) D.text(ctx, `${acc.op} at ${acc.mem.at}`, rx, 66, { mono: true, color: last === acc ? C.acc : C.ink });
  else D.text(ctx, 'none yet', rx, 66, { color: C.mut });
  if (S.input) { D.label(ctx, 'input', rx, 96); D.text(ctx, JSON.stringify(S.input), rx, 112, { mono: true }); }
  D.label(ctx, 'console', rx, 140);
  D.box(ctx, rx, 146, w - rx - 12, 24, C.fill, C.hair);
  D.text(ctx, JSON.stringify(S.run.output.slice(0, last ? last.out : 0)).slice(1, -1), rx + 6, 162, { mono: true });
  D.label(ctx, 'the whole run', rx, 200);
  D.text(ctx, `this build: ${S.run.counters.steps} steps, ${S.run.status}`, rx, 218);
  D.text(ctx, `unchecked: ${S.base.counters.steps} steps, ${S.base.status}`, rx, 234, { color: C.mut });
  if (S.base.status === 'done' && S.run.status === 'done') D.text(ctx, `extra: ${S.run.counters.steps - S.base.counters.steps} steps (${Math.round((S.run.counters.steps / S.base.counters.steps - 1) * 100)}%)`, rx, 250, { color: C.acc });
  // footer
  D.rule(ctx, 0, h - 40, w, h - 40, C.hair);
  D.text(ctx, `steps ${last ? last.steps : 0}`, 12, h - 16, { mono: true, bold: true });
  const inCheck = next && S.inserted[next.pc];
  let note = inCheck ? 'next: an instruction the pass inserted' : '';
  if (k === E.length) note = S.run.status === 'trapped' ? `trap: ${S.run.error}` : S.run.status === 'done' ? '_start returned' : S.run.status;
  D.text(ctx, note, w - 12, h - 16, { align: 'right', color: inCheck || S.run.status === 'trapped' ? C.acc : C.ink });
};
