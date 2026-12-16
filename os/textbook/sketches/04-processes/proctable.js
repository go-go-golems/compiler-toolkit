// proctable.js — the process table of lib/proc4.js, one kernel event at a time: spawn, run, wait, exit, collect.
// Top: the table (pid, parent, program, state, exit status, steps so far). Middle: the event and the console. Bottom:
// memory, either the instance layout's page budget or the first 816 bytes of the region layout's shared memory.
const { Proc4 } = require('book:lib/proc4');
const P = require('book:lib/programs'), P4 = require('book:lib/programs-04');
const D = require('book:lib/draw');
const C = D.C;

const SCEN = {
  parent: { name: 'parent', opts: {} },
  'neighbors-base': { name: 'neighbors', opts: { layout: 'region', sfi: 'base' } },
  'neighbors-check': { name: 'neighbors', opts: { layout: 'region', sfi: 'check' } },
  'neighbors-mask': { name: 'neighbors', opts: { layout: 'region', sfi: 'mask' } },
  'neighbors-instance': { name: 'neighbors', opts: {} },
};

exports.meta = {
  title: 'Process table',
  chapter: '4',
  about: 'lib/proc4.js runs a parent and its children. Step through the kernel events and watch the process table, the console and memory.',
  size: [640, 420],
  params: {
    scenario: { value: 'parent', options: Object.keys(SCEN) },
    step: { value: -1, min: -1, max: 40, step: 1, label: 'event (−1 plays)' },
    rate: { value: 1, min: 1, max: 10, step: 1, label: 'events per second' },
  },
};

exports.setup = ({ params }) => {
  const sc = SCEN[params.scenario];
  const k = new Proc4({ programs: { ...P4, hello: P.hello }, snap: 816, ...sc.opts });
  const r = k.run(sc.name);
  return { r, k, region: sc.opts.layout === 'region' };
};

const STATE = { ready: C.mut, running: C.acc, waiting: C.ink, zombie: C.mut, reaped: C.hair };

exports.draw = (ctx, env) => {
  const { w, h, state: S } = env, L = S.r.log;
  const k = D.stepAt(env, L.length - 1, env.params.rate), e = L[k];
  D.clear(ctx, w, h);
  D.text(ctx, `lib/proc4.js · ${env.params.scenario}`, 12, 20, { bold: true, size: 13 });
  D.text(ctx, `event ${k} of ${L.length - 1} · clock ${e.clock}`, w - 12, 20, { align: 'right', color: C.mut });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  // the table
  const cols = [['pid', 12], ['parent', 52], ['program', 108], ['state', 200], ['status', 290], ['steps', 350]];
  for (const [t, x] of cols) D.label(ctx, t, x, 50);
  e.rows.forEach((row, i) => {
    const y = 70 + i * 20, hot = row.pid === e.pid;
    if (hot) D.box(ctx, 6, y - 14, 400, 19, C.sel, null);
    D.text(ctx, row.pid, 12, y, { mono: true, bold: hot });
    D.text(ctx, row.ppid || 'kernel', 52, y, { mono: true, color: C.mut });
    D.text(ctx, row.name, 108, y, { mono: true });
    D.text(ctx, row.state, 200, y, { color: STATE[row.state] || C.ink, bold: row.state === 'running' || row.state === 'waiting' });
    D.text(ctx, row.status === null ? '' : row.status, 290, y, { mono: true });
    D.text(ctx, row.steps, 350, y, { mono: true, color: C.mut });
  });
  // the event and the console
  const ex = 424;
  D.label(ctx, 'event', ex, 50);
  const words = e.text.split(' '); let line = '', ly = 70;
  for (const wd of words) { if ((line + ' ' + wd).length > 30) { D.text(ctx, line, ex, ly, { color: C.acc }); ly += 16; line = wd; } else line = line ? line + ' ' + wd : wd; }
  D.text(ctx, line, ex, ly, { color: C.acc });
  D.label(ctx, 'console', ex, 160);
  const out = S.r.output.slice(0, e.out).split('\n');
  D.box(ctx, ex, 166, w - ex - 12, 70, C.fill, C.hair);
  out.slice(-4).forEach((t, i) => D.text(ctx, JSON.stringify(t).slice(1, -1), ex + 6, 184 + i * 15, { mono: true }));
  // memory
  const my = 270;
  D.rule(ctx, 0, my - 14, w, my - 14, C.hair);
  if (S.region) {
    D.label(ctx, 'shared memory, bytes 0–815 (regions of 256, gaps of 16)', 12, my + 4);
    const x0 = 12, W = w - 24, X = (a) => x0 + (a / 816) * W;
    for (let s = 0; s < 3; s++) { D.box(ctx, X(s * 272), my + 14, X(256) - X(0), 30, C.paper, C.hair); D.box(ctx, X(s * 272 + 256), my + 14, X(16) - X(0), 30, C.fill, null); }
    for (let a = 0; a < 816; a++) if (e.mem[a]) D.box(ctx, X(a), my + 20, Math.max(1, X(1) - X(0)), 18, C.ink, null);
    ['neighbors (pid 1)', 'stray (pid 2)', 'hello (pid 3)'].forEach((t, s) => D.text(ctx, t, X(s * 272) + 2, my + 60, { size: 10, color: C.mut }));
    D.text(ctx, 'black: bytes that are not zero', 12, my + 84, { size: 10, color: C.mut });
  } else {
    D.label(ctx, `process memory in use: ${e.inUse.toLocaleString('en-US')} of ${(16 * 65536).toLocaleString('en-US')} bytes (16 pages)`, 12, my + 4);
    for (let i = 0; i < 16; i++) D.box(ctx, 12 + i * 38, my + 14, 34, 30, i < e.inUse / 65536 ? C.fill2 : C.paper, C.hair);
    D.text(ctx, 'one box per page; each process here holds one', 12, my + 64, { size: 10, color: C.mut });
  }
  // footer
  D.rule(ctx, 0, h - 40, w, h - 40, C.hair);
  const c = S.r.counters;
  D.text(ctx, `spawns ${c.spawns} · steps ${c.steps} · crossings ${c.crossings} · bytes copied ${c.bytesCopied} · data written ${c.dataBytes}`, 12, h - 16, { mono: true, size: 10.5, color: C.mut });
  D.text(ctx, 'totals of the whole run', w - 12, h - 16, { align: 'right', size: 10, color: C.mut });
};
