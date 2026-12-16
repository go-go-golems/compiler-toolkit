// filter.js — one message of OS-4's bus through a filter, one step at a time, in the three ways the kernel can run it.
// Interpreted: the bytecode on the left, the instruction being interpreted marked, and the part of the interpreter
// running (fetch, dispatch, stack, work) in the counter's colour. Compiled and specialised: the generated function.
const F = require('book:lib/filter11');
const D = require('book:lib/draw');
const C = D.C;
const FILTERS = {
  errors: ['to == files && op == error', {}],
  lines: ['to == console && op == write && byte[len - 1] == 10', {}],
  template: ['($from == ANY || from == $from) && ($to == ANY || to == $to) && ($op == ANY || op == $op)', { from: -1, to: 0, op: 1 }],
  names: ['to == files && op == get && byte[0] == 110 && byte[1] == 111', {}],
};
const ROLE = { fetch: C.mut, dispatch: '#9a9a9a', stack: C.ink, work: C.acc, setup: C.mut };
let VIEWS = null;

exports.meta = {
  title: 'Filter bench',
  chapter: '11',
  about: 'A filter from Chapter 11 runs on one message of the OS-4 workload, interpreted, compiled or specialised. Step through it and watch where the steps go.',
  size: [640, 420],
  params: {
    filter: { value: 'lines', options: Object.keys(FILTERS) },
    mode: { value: 'interpreted', options: ['interpreted', 'compiled', 'specialised'] },
    message: { value: 10, min: 0, max: 31, step: 1, label: 'message of the run (0–31)' },
    step: { value: -1, min: -1, max: 1100, step: 1, label: 'step (−1 plays)' },
    rate: { value: 20, min: 1, max: 60, step: 1, label: 'steps per second' },
  },
};

exports.setup = ({ params }) => {
  if (!VIEWS) VIEWS = F.workload().views;
  const [src, values] = FILTERS[params.filter], f = F.parse(src);
  const r = F.filter(f, { mode: params.mode, values });
  const view = VIEWS[params.message], x = r.match(view, { trace: true });
  const roles = params.mode === 'interpreted' ? F.interpRoles() : null;
  const listing = params.mode === 'interpreted' ? r.code.map((c) => c.text) : D.funcLines(r.src, 'match').lines;
  const ilines = D.funcLines(F.INTERP, 'run').lines;
  // for the interpreter: which bytecode instruction each step belongs to (a new one starts at the fetch, pc 5)
  let k = -1; const owner = x.events.map((e) => { if (e.pc === 5) k++; return k; });
  return { src, values, view, r, x, roles, listing, ilines, owner, shown: F.show(r.root) };
};

exports.draw = (ctx, env) => {
  const { w, h, state: S } = env, E = S.x.events, interp = env.params.mode === 'interpreted';
  const k = D.stepAt(env, E.length, env.params.rate);
  const last = k > 0 ? E[k - 1] : null, next = k < E.length ? E[k] : null;
  D.clear(ctx, w, h);
  D.text(ctx, `filter · ${env.params.filter} · ${env.params.mode}`, 12, 20, { bold: true, size: 13 });
  const done = k === E.length;
  D.text(ctx, done ? (S.x.verdict ? 'accepted' : 'rejected') : 'running', w - 12, 20, { align: 'right', bold: true, color: done && S.x.verdict ? C.acc : C.ink });
  const shown = env.params.mode === 'specialised' ? S.shown : S.src;
  D.text(ctx, shown.length > 96 ? shown.slice(0, 94) + '…' : shown, 12, 38, { mono: true, size: 9.5, color: C.mut });
  D.rule(ctx, 0, 46, w, 46, C.hair);
  // left: the code
  const L = S.listing, lh = 14, top = 84, rows = Math.floor((h - 130) / lh);
  D.label(ctx, interp ? 'bytecode (interpreted)' : 'generated function', 12, 64);
  const cur = interp ? (next ? S.owner[k] : S.owner[k - 1]) : (next ? next.pc : L.length - 1);
  const first = Math.max(0, Math.min(L.length - rows, cur - Math.floor(rows / 2)));
  for (let i = first; i < Math.min(L.length, first + rows); i++) {
    const y = top + (i - first) * lh;
    if (i === cur) D.box(ctx, 8, y - 10.5, 228, lh, C.sel, null);
    D.text(ctx, String(i).padStart(2, ' '), 14, y, { mono: true, size: 10.5, color: C.mut });
    D.text(ctx, L[i], 38, y, { mono: true, size: 10.5, color: i === cur ? C.acc : C.ink });
  }
  // middle: what the machine is doing
  const mx = 252;
  if (interp) {
    const role = next ? S.roles[next.pc] : 'setup';
    D.label(ctx, 'interpreter, next', mx, 64);
    D.text(ctx, next ? S.ilines[next.pc] : 'returned', mx, 82, { mono: true, size: 11, color: ROLE[role] });
    D.text(ctx, next ? role : '', mx, 98, { size: 10.5, color: ROLE[role], bold: true });
    const loc = last ? last.locals : [0, 0, 0, 0, 0, 0];
    D.label(ctx, 'interpreter locals', mx, 124);
    ['$pc', '$sp', '$op', '$k', '$a', '$b'].forEach((n, i) => { D.text(ctx, n, mx, 142 + i * 15, { mono: true, color: C.mut }); D.text(ctx, String(loc[i] ?? 0), mx + 90, 142 + i * 15, { mono: true, align: 'right' }); });
    D.label(ctx, 'bytecode stack', mx, 248);
    const depth = last ? Math.max(0, (last.locals[1] - 192) / 4) : 0, os = last ? last.ostack : [];
    if (!depth) D.text(ctx, 'empty', mx, 268, { color: C.mut });
    for (let i = 0; i < Math.min(depth, 6); i++) { D.box(ctx, mx, 256 + i * 20, 100, 18, C.fill2, null); D.text(ctx, String(os[depth - 1 - i]), mx + 8, 269 + i * 20, { mono: true }); }
  } else {
    D.label(ctx, 'operand stack', mx, 64);
    const st = last ? last.stack : [];
    if (!st.length) D.text(ctx, 'empty', mx, 84, { color: C.mut });
    st.slice().reverse().slice(0, 8).forEach((v, i) => { D.box(ctx, mx, 72 + i * 22, 110, 20, C.fill2, null); D.text(ctx, String(v), mx + 8, 86 + i * 22, { mono: true }); });
  }
  // right: the message's view
  const rx = 420, V = S.view;
  D.label(ctx, `message ${env.params.message}: the view`, rx, 64);
  [['from', V.from], ['to', V.to], ['op', V.op], ['len', Math.min(V.len, F.SNAP)]].forEach(([n, v], i) => { D.text(ctx, n, rx, 84 + i * 16, { mono: true, color: C.mut }); D.text(ctx, String(v), rx + 70, 84 + i * 16, { mono: true, align: 'right' }); D.text(ctx, `@${4 * i}`, rx + 110, 84 + i * 16, { mono: true, size: 9.5, color: C.mut, align: 'right' }); });
  D.label(ctx, 'payload @16', rx, 160);
  const bytes = Array.from(V.payload.slice(0, Math.min(V.len, 24)));
  bytes.forEach((b, i) => { const x = rx + (i % 8) * 26, y = 168 + Math.floor(i / 8) * 34; const hot = last && last.mem && last.mem.at === 16 + i; D.box(ctx, x, y, 24, 18, hot ? C.sel : C.fill, null); D.text(ctx, b.toString(16).padStart(2, '0'), x + 12, y + 13, { mono: true, size: 10, align: 'center', color: hot ? C.acc : C.ink }); D.text(ctx, D.chr(b), x + 12, y + 29, { mono: true, size: 9.5, align: 'center', color: C.mut }); });
  // footer: steps, and the verdict
  D.rule(ctx, 0, h - 40, w, h - 40, C.hair);
  D.text(ctx, `steps ${k}`, 12, h - 16, { mono: true, bold: true, color: interp && next ? ROLE[S.roles[next.pc]] : C.ink });
  D.text(ctx, `of ${E.length} for this message`, 100, h - 16, { color: C.mut });
  if (done) D.text(ctx, `match() returned ${S.x.verdict}`, w - 12, h - 16, { align: 'right', color: S.x.verdict ? C.acc : C.ink });
};
