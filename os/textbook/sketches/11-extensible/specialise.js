// specialise.js — the template filter specialised to the parameter values you choose: the residual filter, its
// expression tree, and its cost in steps per message on the OS-4 workload, compiled with and without specialisation.
const F = require('book:lib/filter11');
const D = require('book:lib/draw');
const C = D.C;
const SRC = '($from == ANY || from == $from) && ($to == ANY || to == $to) && ($op == ANY || op == $op)';
const PIDS = { ANY: -1, console: 0, files: 1, 'cat-motd': 3, 'cat-notes': 4, 'cat-nothing': 5, lines: 6, hello: 7 };
const EPS = { ANY: -1, console: 0, files: 1 };
let VIEWS = null;

exports.meta = {
  title: 'Specialiser',
  chapter: '11',
  about: 'The template filter of Chapter 11, specialised to the parameters you choose with compiler-toolkit’s fold and two rules for && and ||.',
  size: [640, 400],
  params: {
    from: { value: 'ANY', options: Object.keys(PIDS) },
    to: { value: 'console', options: Object.keys(EPS) },
    op: { value: 'write', options: ['ANY', 'write', 'done', 'error'] },
  },
};

exports.setup = ({ params }) => {
  if (!VIEWS) VIEWS = F.workload().views;
  const values = { from: PIDS[params.from], to: EPS[params.to], op: { ANY: -1, write: 1, done: 2, error: 3 }[params.op] };
  const f = F.parse(SRC), s = F.specialise(f, values);
  const comp = F.filter(f, { mode: 'compiled', values }), spec = F.filter(f, { mode: 'specialised', values });
  let cs = 0, ss = 0, hits = 0;
  for (const v of VIEWS) { const a = comp.match(v), b = spec.match(v); if (a.verdict !== b.verdict) throw new Error('specialisation changed a verdict'); cs += a.steps; ss += b.steps; hits += b.verdict; }
  return { values, s, cs: cs / VIEWS.length, ss: ss / VIEWS.length, hits, n: VIEWS.length, code: F.bytecode(s.root, s.params).length };
};

function drawTree(ctx, root, x0, y0, w) {
  const pos = new Map(); let col = 0, depth = 0;
  const place = (v, d) => { depth = Math.max(depth, d); if (!v.args.length) pos.set(v, { x: col++, d }); else { v.args.forEach((a) => place(a, d + 1)); const xs = v.args.map((a) => pos.get(a).x); pos.set(v, { x: (Math.min(...xs) + Math.max(...xs)) / 2, d }); } };
  place(root, 0);
  const cw = Math.min(56, w / Math.max(1, col)), X = (x) => x0 + w / 2 + (x - (col - 1) / 2) * cw, Y = (d) => y0 + d * 40;
  const label = (v) => ({ const: String(v.attrs.n), field: v.attrs.fname, eq: '==', and: '&&', or: '||' }[v.kind] || v.kind);
  const edge = (v) => { for (const a of v.args) { D.rule(ctx, X(pos.get(v).x), Y(pos.get(v).d) + 8, X(pos.get(a).x), Y(pos.get(a).d) - 8, C.mut); edge(a); } };
  edge(root);
  for (const [v, p] of pos) { const t = label(v), bw = Math.max(26, t.length * 7 + 8); D.box(ctx, X(p.x) - bw / 2, Y(p.d) - 8, bw, 17, v.kind === 'field' ? C.fill : C.paper, C.ink); D.text(ctx, t, X(p.x), Y(p.d) + 4, { mono: true, size: 10.5, align: 'center' }); }
}

exports.draw = (ctx, env) => {
  const { w, h, state: S } = env, p = env.params;
  D.clear(ctx, w, h);
  D.text(ctx, 'specialise the template', 12, 20, { bold: true, size: 13 });
  D.text(ctx, `$from = ${p.from}, $to = ${p.to}, $op = ${p.op}`, w - 12, 20, { align: 'right', mono: true });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  D.label(ctx, 'template: 23 nodes, 24 bytecode instructions', 12, 48);
  D.text(ctx, SRC, 12, 64, { mono: true, size: 9.5, color: C.mut });
  D.label(ctx, `residual filter: ${S.s.after} nodes, ${S.code} bytecode instructions`, 12, 90);
  D.text(ctx, S.s.src, 12, 108, { mono: true, size: 12, color: C.acc, bold: true });
  drawTree(ctx, S.s.root, 12, 140, w - 24);
  D.rule(ctx, 0, h - 64, w, h - 64, C.hair);
  D.text(ctx, `compiled: ${S.cs} steps per message`, 12, h - 40, { mono: true });
  D.text(ctx, `specialised: ${S.ss} steps per message`, 12, h - 20, { mono: true, bold: true, color: C.acc });
  D.text(ctx, `accepts ${S.hits} of the ${S.n} messages of the run`, w - 12, h - 40, { align: 'right' });
  D.text(ctx, 'both versions agree on every message', w - 12, h - 20, { align: 'right', color: C.mut });
};
