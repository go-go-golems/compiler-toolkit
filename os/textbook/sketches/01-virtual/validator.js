// validator.js — the validator of lib/machine.js checking one function, one instruction per step: the type stack
// after each instruction and the labels in scope. A rejected program stops at the instruction that fails, in red.
const { wat } = require('book:lib/wat');
const { decode, validate } = require('book:lib/machine');
const P = require('book:lib/programs');
const D = require('book:lib/draw');
const C = D.C;
const PROGRAMS = { hello: P.hello, upper: P.upper, spin: P.spin, ...P.invalid };

exports.meta = {
  title: 'Validator',
  chapter: '1',
  about: 'Validation proves facts about a function before it runs. Step through the type stack the validator keeps, and see where each invalid program is rejected.',
  size: [640, 380],
  params: {
    program: { value: 'hello', options: Object.keys(PROGRAMS) },
    step: { value: -1, min: -1, max: 40, step: 1, label: 'step (−1 plays)' },
    rate: { value: 3, min: 1, max: 20, step: 1, label: 'steps per second' },
  },
};

exports.setup = ({ params }) => {
  const src = PROGRAMS[params.program];
  const name = /"_start"/.test(src) ? '_start' : 'f';
  const v = validate(decode(wat(src)), { trace: true });
  const listing = D.funcLines(src, name);
  // the labels in scope after each instruction, for the right-hand column
  const scopes = []; const open = ['the function'];
  listing.lines.forEach((l, i) => { const op = l.split(' ')[0]; if (op === 'block' || op === 'loop' || op === 'if') open.push(l); scopes.push(open.slice()); if (op === 'end' && i < listing.lines.length - 1) { scopes[i] = open.slice(0, -1); open.pop(); } if (i === listing.lines.length - 1) scopes[i] = []; });
  return { v, listing, scopes, src };
};

exports.draw = (ctx, env) => {
  const { w, h, state: S } = env, T = S.v.trace;
  const n = T.length + (S.v.ok ? 0 : 1);
  const k = D.stepAt(env, n, env.params.rate);
  D.clear(ctx, w, h);
  D.text(ctx, `validate · ${env.params.program}`, 12, 20, { bold: true, size: 13 });
  const done = k === n;
  D.text(ctx, done ? (S.v.ok ? 'valid' : 'rejected') : 'checking', w - 12, 20, { align: 'right', bold: true, color: done && !S.v.ok ? C.acc : C.ink });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  const failAt = S.v.ok ? -1 : S.v.pc;
  const cur = k === 0 ? -1 : k - 1 < T.length ? T[k - 1].pc : failAt;
  D.label(ctx, 'function', 12, 48);
  const L = S.listing.lines, lh = 14.2, top = 62, rows = Math.floor((h - 110) / lh);
  const first = Math.max(0, Math.min(L.length - rows, cur - Math.floor(rows / 2)));
  for (let i = first; i < Math.min(L.length, first + rows); i++) {
    const y = top + (i - first) * lh, bad = i === failAt && k === n;
    if (i === cur) D.box(ctx, 8, y - 10.5, 268, lh, bad ? C.sel : C.fill2, null);
    D.text(ctx, String(i).padStart(2, ' '), 14, y, { mono: true, size: 10.5, color: C.mut });
    D.text(ctx, L[i], 38, y, { mono: true, size: 10.5, color: bad ? C.acc : i < cur || (k === n && S.v.ok) ? C.ink : i === cur ? C.ink : C.mut });
  }
  // type stack after the current instruction
  const sx = 296, t = k > 0 && k - 1 < T.length ? T[k - 1] : null, failing = k === n && !S.v.ok;
  D.label(ctx, failing ? 'type stack before it' : 'type stack after it', sx, 48);
  const st = failing ? S.v.stack || [] : t ? t.stack : [];
  if (!st.length) D.text(ctx, 'empty', sx, 70, { color: C.mut });
  st.slice().reverse().forEach((ty, i) => { D.box(ctx, sx, 56 + i * 22, 90, 20, C.fill2, null); D.text(ctx, ty, sx + 45, 70 + i * 22, { mono: true, align: 'center' }); });
  D.label(ctx, 'labels in scope', sx + 140, 48);
  const scope = cur >= 0 && S.scopes[cur] ? S.scopes[cur] : ['the function'];
  if (!scope.length) D.text(ctx, 'none: the function has ended', sx + 140, 70, { color: C.mut });
  scope.slice().reverse().forEach((l, i) => D.text(ctx, `${i}: ${l}`, sx + 140, 70 + i * 16, { mono: true }));
  D.rule(ctx, 0, h - 56, w, h - 56, C.hair);
  if (k === n && !S.v.ok) { D.text(ctx, `rejected at pc ${S.v.pc}:`, 12, h - 34, { bold: true, color: C.acc }); D.text(ctx, S.v.error, 12, h - 16, { color: C.acc }); }
  else if (k === n) { D.text(ctx, 'valid: every instruction found the types it needs, and every label it names exists.', 12, h - 34); D.text(ctx, 'Validation says nothing about whether the program ends.', 12, h - 16, { color: C.mut }); }
  else D.text(ctx, t ? `pc ${t.pc}: ${t.op} checked` : 'the validator starts with an empty type stack and the function as the only label', 12, h - 25, { color: C.mut });
};
