// stack.js — a continuation viewer. deep(d), upper with its getc d calls deep, runs on the teaching machine. The first
// getc finds 'h'; the second finds nothing, so the kernel suspends the machine: the frames on the right are the
// continuation of that call. Later the kernel resumes it with 'i', the frames unwind, and the third getc ends the input.
const { wat } = require('book:lib/wat');
const { decode, Machine } = require('book:lib/machine');
const P5 = require('book:lib/programs-05');
const D = require('book:lib/draw');
const C = D.C;

exports.meta = {
  title: 'A continuation, captured and resumed',
  chapter: '5',
  about: 'A program suspended inside a system call is its frames, kept as data. Watch them freeze at the suspension and unwind after the kernel resumes it.',
  size: [640, 440],
  params: {
    depth: { value: 3, options: [0, 1, 2, 3, 4] },
    step: { value: -1, min: -1, max: 200, step: 1, label: 'step (−1 plays)' },
    rate: { value: 6, min: 1, max: 30, step: 1, label: 'steps per second' },
  },
};

// the instruction lines of every function, by function index (book style: one instruction per line)
function listings(src, mod) {
  const lines = src.split('\n'), byName = {};
  let cur = null;
  for (const l of lines) {
    const m = l.trim().match(/^\(func (\$\w+)/);
    if (m) { cur = m[1]; byName[cur] = []; continue; }
    if (!cur) continue;
    const t = l.trim(), excess = (t.match(/\)/g) || []).length - (t.match(/\(/g) || []).length, ins = excess > 0 ? t.slice(0, t.length - excess).trim() : t;
    if (ins) byName[cur].push(ins);
    if (excess > 0) { byName[cur].push('end'); cur = null; }
  }
  const names = [...src.matchAll(/^\s*\(func (\$\w+)/gm)].map((m) => m[1]);
  return mod.funcs.map((f, i) => ({ name: names[i] === '$start' ? '_start' : names[i], lines: byName[names[i]] }));
}

exports.setup = ({ params }) => {
  const src = P5.deep(+params.depth), mod = decode(wat(src)), L = listings(src, mod);
  const input = [104, 'wait', -1], out = [];
  let n = 0;
  const m = new Machine(mod, { os: { putc: (c) => { out.push(c); }, getc: () => { const v = input[n++]; return v === 'wait' ? Machine.SUSPEND : v; } } });
  const snap = (kind, note) => ({ kind, note, out: out.length, steps: m.counters.steps, status: m.status,
    frames: m.frames.map((f) => ({ func: f.f.index - mod.imports.length, pc: f.pc, locals: f.locals.slice() })), stack: m.stack.slice() });
  m.call('_start');
  const T = [snap('start', 'the kernel calls _start')];
  for (;;) {
    if (m.running) { const e = m.step(); T.push(snap('step', e.crossing ? `${e.crossing.name}(${e.crossing.args.join(', ')})${'result' in e.crossing ? ' → ' + e.crossing.result : ''}` : '')); continue; }
    if (m.status === 'suspended') { T[T.length - 1].note = 'getc found no input: the kernel suspends the machine'; T[T.length - 1].kind = 'suspended'; m.resume(105); T.push(snap('resume', 'later, i arrives: the kernel calls resume(105)')); continue; }
    break;
  }
  return { T, L, out, json: JSON.stringify(m.snapshot()).length };
};

exports.draw = (ctx, env) => {
  const { w, h, state: S } = env, T = S.T;
  const k = D.stepAt(env, T.length - 1, env.params.rate), t = T[k];
  D.clear(ctx, w, h);
  D.text(ctx, `deep(${env.params.depth}) · the continuation of a getc`, 12, 20, { bold: true, size: 13 });
  D.text(ctx, t.kind === 'suspended' ? 'suspended' : t.status, w - 12, 20, { align: 'right', bold: true, color: t.kind === 'suspended' ? C.acc : C.ink });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  // frames, innermost at the top, each with its next instruction
  D.label(ctx, t.kind === 'suspended' ? 'frames: the continuation, kept by the kernel' : 'frames (innermost at the top)', 12, 50);
  const fr = t.frames.slice().reverse();
  if (t.kind === 'suspended') { D.box(ctx, 12, 58, 400, 22, C.sel, C.acc); D.text(ctx, 'call os.getc: suspended, waiting for one i32', 20, 73, { color: C.acc }); }
  const y0 = t.kind === 'suspended' ? 88 : 60;
  fr.slice(0, 6).forEach((f, i) => {
    const y = y0 + i * 50, fn = S.L[f.func], next = fn.lines[f.pc] ?? '';
    D.box(ctx, 12, y, 400, 44, i === 0 ? C.fill2 : C.paper, C.hair);
    D.text(ctx, fn.name, 20, y + 17, { mono: true, bold: true });
    D.text(ctx, `pc ${f.pc}`, 130, y + 17, { mono: true, color: C.mut });
    D.text(ctx, `next: ${next}`, 190, y + 17, { mono: true, size: 10.5 });
    D.text(ctx, f.locals.length ? `locals: $c = ${f.locals[0]}` : 'no locals', 20, y + 35, { mono: true, size: 10.5, color: C.mut });
  });
  if (!fr.length) D.text(ctx, 'no frames: _start has returned', 12, 74, { color: C.mut });
  // right: stack, console, note
  const rx = 432;
  D.label(ctx, 'operand stack', rx, 50);
  if (!t.stack.length) D.text(ctx, 'empty', rx, 70, { color: C.mut });
  t.stack.slice().reverse().slice(0, 4).forEach((v, i) => { D.box(ctx, rx, 56 + i * 22, 100, 20, C.fill2, null); D.text(ctx, String(v), rx + 8, 70 + i * 22, { mono: true }); });
  D.label(ctx, 'console', rx, 170);
  D.box(ctx, rx, 176, w - rx - 12, 24, C.fill, C.hair);
  D.text(ctx, String.fromCharCode(...S.out.slice(0, t.out)), rx + 6, 193, { mono: true });
  D.label(ctx, 'input', rx, 226);
  D.text(ctx, "'h' at once; 'i' later; then the end", rx, 244, { size: 10.5 });
  if (t.kind === 'suspended') { D.text(ctx, `${t.frames.length} frame${t.frames.length > 1 ? 's' : ''} wait inside one call`, rx, 280, { color: C.acc }); D.text(ctx, 'nothing in the guest knows', rx, 296, { color: C.acc }); }
  // footer
  D.rule(ctx, 0, h - 40, w, h - 40, C.hair);
  D.text(ctx, `steps ${t.steps}`, 12, h - 16, { mono: true, bold: true });
  D.text(ctx, t.note, w - 12, h - 16, { align: 'right', color: t.kind === 'suspended' || t.kind === 'resume' ? C.acc : C.ink });
};
