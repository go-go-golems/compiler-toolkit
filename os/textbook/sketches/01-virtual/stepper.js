// stepper.js — OS-0 running one program on the teaching machine, one instruction per step.
// The monitor (lib/os0.js) validates the program, links os.putc and os.getc to a console, calls _start and records
// every step. Left: the function, with the next instruction marked. Middle: operand stack and locals. Right: memory,
// the console and the last crossing. The footer counts steps and crossings, the book's two cost units.
const { wat } = require('book:lib/wat');
const { os0 } = require('book:lib/os0');
const P = require('book:lib/programs');
const D = require('book:lib/draw');
const C = D.C;

const INPUT = { hello: '', upper: 'Hi, os-0!', oob: '', spin: '' };

exports.meta = {
  title: 'OS-0 stepper',
  chapter: '1',
  about: 'OS-0 runs one program on the teaching machine. Step through it and watch the next instruction, the operand stack, the locals, memory, the console and the counters.',
  size: [640, 420],
  params: {
    program: { value: 'hello', options: ['hello', 'upper', 'oob', 'spin'] },
    fuel: { value: 300, min: 20, max: 1000, step: 10, label: 'fuel (steps before the monitor stops it)' },
    step: { value: -1, min: -1, max: 1000, step: 1, label: 'step (−1 plays)' },
    rate: { value: 8, min: 1, max: 30, step: 1, label: 'steps per second' },
  },
};

exports.setup = ({ params }) => {
  const src = P[params.program];
  const run = os0(wat(src), { input: INPUT[params.program], fuel: params.fuel, trace: true });
  return { src, run, listing: D.funcLines(src), input: INPUT[params.program] };
};

exports.draw = (ctx, env) => {
  const { w, h, state: S } = env, E = S.run.events;
  const k = D.stepAt(env, E.length, env.params.rate);
  const last = k > 0 ? E[k - 1] : null, next = k < E.length ? E[k] : null;
  const stack = last ? last.stack : [], locals = last ? last.locals : S.listing.names.map(() => 0);
  const out = S.run.output.slice(0, last ? last.out : 0);
  D.clear(ctx, w, h);
  // header
  D.text(ctx, `OS-0 · ${env.params.program}`, 12, 20, { bold: true, size: 13 });
  const status = k < E.length ? 'running' : S.run.status;
  D.text(ctx, status, w - 12, 20, { align: 'right', color: status === 'trapped' || status === 'out of fuel' ? C.acc : C.ink, bold: true });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  // listing
  D.label(ctx, 'guest: _start', 12, 48);
  const L = S.listing.lines, lh = 14.2, top = 62, maxRows = Math.floor((h - 120) / lh);
  const pcNext = next ? next.pc : -1, first = Math.max(0, Math.min(L.length - maxRows, pcNext - Math.floor(maxRows / 2)));
  for (let i = first; i < Math.min(L.length, first + maxRows); i++) {
    const y = top + (i - first) * lh;
    if (i === pcNext) D.box(ctx, 8, y - 10.5, 282, lh, C.sel, null);
    D.text(ctx, String(i).padStart(2, ' '), 14, y, { mono: true, size: 10.5, color: C.mut });
    D.text(ctx, L[i], 38, y, { mono: true, size: 10.5, color: i === pcNext ? C.acc : C.ink });
  }
  if (next) D.text(ctx, 'next', 286, top + (pcNext - first) * lh, { size: 9.5, color: C.acc, align: 'right' });
  // operand stack, top first
  const sx = 306;
  D.label(ctx, 'operand stack', sx, 48);
  if (!stack.length) D.text(ctx, 'empty', sx, 70, { color: C.mut });
  stack.slice().reverse().slice(0, 6).forEach((v, i) => {
    D.box(ctx, sx, 56 + i * 22, 120, 20, C.fill2, null);
    D.text(ctx, String(v), sx + 8, 70 + i * 22, { mono: true });
    const ch = D.chr(v & 255); if (v >= 0 && v < 256 && ch) D.text(ctx, `'${ch}'`, sx + 112, 70 + i * 22, { mono: true, color: C.mut, align: 'right' });
  });
  D.label(ctx, 'locals', sx, 206);
  const returned = last && last.ret && k === E.length && S.run.status === 'done';
  if (returned) D.text(ctx, 'none: _start has returned', sx, 224, { color: C.mut });
  else S.listing.names.forEach((n, i) => { D.text(ctx, n, sx, 224 + i * 16, { mono: true, color: C.mut }); D.text(ctx, String(locals[i] ?? 0), sx + 118, 224 + i * 16, { mono: true, align: 'right' }); });
  if (!returned && !S.listing.names.length) D.text(ctx, 'none', sx, 224, { color: C.mut });
  // memory: the first 16 bytes
  const mx = 446;
  D.label(ctx, 'memory 0–15', mx, 48);
  const mem = S.run.machine ? S.run.machine.memory : new Uint8Array(0);
  if (!mem.length) D.text(ctx, 'no memory', mx, 70, { color: C.mut });
  else for (let i = 0; i < 16; i++) {
    const x = mx + (i % 8) * 23, y = 58 + Math.floor(i / 8) * 34;
    const hot = last && last.mem && last.mem.at <= i && i < last.mem.at + last.mem.width;
    D.box(ctx, x, y, 22, 18, hot ? C.sel : C.fill, null);
    D.text(ctx, mem[i].toString(16).padStart(2, '0'), x + 11, y + 13, { mono: true, size: 10, align: 'center', color: hot ? C.acc : C.ink });
    D.text(ctx, D.chr(mem[i]), x + 11, y + 29, { mono: true, size: 9.5, align: 'center', color: C.mut });
  }
  if (S.input) { D.label(ctx, 'input', mx, 148); D.text(ctx, JSON.stringify(S.input), mx, 164, { mono: true }); }
  D.label(ctx, 'console', mx, 192);
  D.box(ctx, mx, 198, w - mx - 12, 26, C.fill, C.hair);
  D.text(ctx, JSON.stringify(out).slice(1, -1), mx + 6, 215, { mono: true });
  const lastCross = E.slice(0, k).reverse().find((e) => e.crossing);
  D.label(ctx, 'last crossing', mx, 246);
  if (lastCross) D.text(ctx, `${lastCross.crossing.name}(${lastCross.crossing.args.join(', ')})${'result' in lastCross.crossing ? ' → ' + lastCross.crossing.result : ''}`, mx, 262, { mono: true, color: last === lastCross ? C.acc : C.ink });
  else D.text(ctx, k === 0 ? 'none yet' : '_start, from the monitor', mx, 262, { color: C.mut });
  // footer: the cost model, and how the run ended
  D.rule(ctx, 0, h - 40, w, h - 40, C.hair);
  D.text(ctx, `steps ${last ? last.steps : 0}`, 12, h - 16, { mono: true, bold: true });
  D.text(ctx, `crossings ${last ? last.crossings : (k === 0 ? 1 : 0)}`, 120, h - 16, { mono: true, bold: true, color: last && last.crossing ? C.acc : C.ink });
  let end = '';
  if (k === E.length) end = S.run.status === 'done' ? '_start returned: the monitor regains control' : S.run.status === 'trapped' ? `trap: ${S.run.error}` : `the monitor stopped it after ${env.params.fuel} steps`;
  D.text(ctx, end, w - 12, h - 16, { align: 'right', color: S.run.status === 'done' ? C.ink : C.acc });
};
