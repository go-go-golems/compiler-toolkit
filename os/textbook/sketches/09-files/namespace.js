// namespace.js — build a process's name space one operation at a time (mount, bind, grant) and watch the tree it
// sees change; then resolve a path in it, lookup by lookup. The disk and the operations are the chapter's
// (lib/programs-09.js); every lookup is done by lib/fs9.js.
const P = require('book:lib/programs-09');
const { walks } = require('book:lib/fs9');
const D = require('book:lib/draw');
const C = D.C;
const PATHS = { notes: '/usr/notes.txt', cat: '/bin/cat', ls: '/bin/ls', motd: '/usr/motd', diary: '/home/bob/diary.txt', dotdot: '/usr/../home/bob/diary.txt', cons: '/dev/cons' };

exports.meta = {
  title: 'Name space builder',
  chapter: '9',
  about: 'Apply a process’s bind and mount operations one at a time, watch the tree it sees, and resolve a path in it lookup by lookup.',
  size: [640, 420],
  params: {
    process: { value: 'ada', options: ['base', 'ada', 'bob', 'guest'] },
    path: { value: 'notes', options: Object.keys(PATHS), label: 'path to open (see the list in the source)' },
    step: { value: -1, min: -1, max: 4, step: 1, label: 'operations applied (−1 plays)' },
    rate: { value: 1, min: 1, max: 5, step: 1, label: 'operations per second' },
  },
};

exports.setup = ({ params }) => {
  const ops = P.RECIPES[params.process].filter((op) => op[0] !== 'root');
  const frames = [];
  for (let k = 0; k <= ops.length; k++) { const N = P.names(k), ns = N[params.process]; const r = ns.walk(PATHS[params.path]); frames.push({ tree: ns.tree('/', 2), r, runs: r.steps ? walks(r.steps) : [] }); }
  return { ops, frames, root: P.RECIPES[params.process][0][0] === 'root' ? P.RECIPES[params.process][0][1] : 'disk' };
};

exports.draw = (ctx, env) => {
  const { w, h, state: S, params } = env;
  const k = D.stepAt(env, S.ops.length, params.rate), F = S.frames[k];
  D.clear(ctx, w, h);
  D.text(ctx, `name space of ${params.process}`, 12, 20, { bold: true, size: 13 });
  D.text(ctx, `${k} of ${S.ops.length} operations`, w - 12, 20, { align: 'right', bold: true });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  D.label(ctx, 'operations', 12, 48);
  D.text(ctx, `root: ${S.root}`, 12, 66, { mono: true, size: 10.5, color: C.mut });
  S.ops.forEach((op, i) => {
    const [verb, a, b, flag] = op, done = i < k, last = i === k - 1;
    D.text(ctx, `${verb} ${a} ${b} ${flag}`, 12, 84 + i * 18, { mono: true, size: 10.5, color: last ? C.acc : done ? C.ink : C.hair });
  });
  D.label(ctx, 'the tree it sees', 300, 48);
  F.tree.slice(0, 18).forEach((t, i) => {
    D.text(ctx, t.path.split('/').pop() + (t.kind === 'dir' ? '/' : ''), 300 + t.depth * 14, 66 + i * 15, { mono: true, size: 10.5, color: t.kind === 'dir' ? C.ink : C.mut });
    const note = t.union > 1 ? `union of ${t.union}` : t.from !== 'disk' ? t.from : '';
    if (note) D.text(ctx, note, w - 12, 66 + i * 15, { size: 9.5, color: C.mut, align: 'right' });
  });
  // the resolution
  const y = 250; D.rule(ctx, 0, y - 16, 290, y - 16, C.hair);
  D.label(ctx, `open("${PATHS[params.path]}")`, 12, y);
  (F.r.steps || []).slice(0, 7).forEach((s, i) => D.text(ctx, `${i + 1}. lookup "${s.name}" in ${s.fs}:${s.ino} → ${s.result}`, 12, y + 18 + i * 15, { mono: true, size: 10, color: s.result < 0 ? C.mut : C.ink }));
  const ok = !F.r.error, rows = (F.r.steps || []).length;
  D.text(ctx, ok ? `found: ${F.r.union[0].fs.name} inode ${F.r.union[0].ino}` : `error ${F.r.error}: ${F.r.error === -2 ? 'ENOENT, no such name here' : 'ENOTDIR'}`, 12, y + 30 + Math.min(rows, 7) * 15, { bold: true, color: ok ? C.ink : C.acc });
  if (ok) D.text(ctx, `${rows} lookups, ${F.runs.length} 9P walk${F.runs.length === 1 ? '' : 's'}`, 12, y + 46 + Math.min(rows, 7) * 15, { size: 10.5, color: C.mut });
};
