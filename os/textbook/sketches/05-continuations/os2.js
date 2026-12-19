// os2.js — OS-2 (lib/os2.js) one kernel event at a time: which process runs, the run queue, who waits for input or
// sleeps, the input as it arrives and the console. Scenarios: the mix of §5.6 under OS-2 and without continuations,
// two tickers, and greedy beside upper.
const { os2 } = require('book:lib/os2');
const P = require('book:lib/programs'), P5 = require('book:lib/programs-05');
const D = require('book:lib/draw');
const C = D.C;

const MIX = [{ name: 'upper', src: P.upper }, { name: 'ticker', src: P5.ticker('a', 5) }, { name: 'dozer', src: P5.dozer('z', 150, 3) }];
const SCEN = {
  mix: [MIX, { input: [[200, 'h'], [400, 'i'], [600, '!']] }],
  'mix-blocking': [MIX, { input: [[200, 'h'], [400, 'i'], [600, '!']], policy: 'blocking' }],
  tickers: [[{ name: 'a', src: P5.ticker('a', 3) }, { name: 'b', src: P5.ticker('b', 3) }], {}],
  greedy: [[{ name: 'greedy', src: P5.greedy(2000) }, { name: 'upper', src: P.upper }], { input: [[100, 'x']] }],
};

exports.meta = {
  title: 'OS-2 stepper',
  chapter: '5',
  about: 'OS-2 runs several programs cooperatively. Step through the kernel events and watch the run queue, the waiting processes, the input and the console.',
  size: [640, 420],
  params: {
    scenario: { value: 'mix', options: Object.keys(SCEN) },
    step: { value: -1, min: -1, max: 80, step: 1, label: 'event (−1 plays)' },
    rate: { value: 2, min: 1, max: 10, step: 1, label: 'events per second' },
  },
};

exports.setup = ({ params }) => { const [progs, opts] = SCEN[params.scenario]; return { r: os2(progs, opts), opts }; };

const COL = { running: C.acc, ready: C.ink, input: C.mut, sleeping: C.mut, done: C.hair, trapped: C.acc };

exports.draw = (ctx, env) => {
  const { w, h, state: S } = env, L = S.r.log;
  const k = D.stepAt(env, L.length - 1, env.params.rate), e = L[k];
  D.clear(ctx, w, h);
  D.text(ctx, `OS-2 · ${env.params.scenario}`, 12, 20, { bold: true, size: 13 });
  D.text(ctx, `event ${k} of ${L.length - 1} · tick ${e.clock}`, w - 12, 20, { align: 'right', color: C.mut });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  // processes
  for (const [t, x] of [['pid', 12], ['program', 44], ['state', 120], ['steps', 230]]) D.label(ctx, t, x, 50);
  e.rows.forEach((row, i) => {
    const y = 70 + i * 20, hot = row.pid === e.pid;
    if (hot) D.box(ctx, 6, y - 14, 270, 19, C.sel, null);
    D.text(ctx, row.pid, 12, y, { mono: true, bold: hot });
    D.text(ctx, row.name, 44, y, { mono: true });
    D.text(ctx, row.state === 'input' ? 'waits for input' : row.state === 'sleeping' ? `sleeps to ${row.wake}` : row.state, 120, y, { color: COL[row.state] || C.ink, bold: row.state === 'running' });
    D.text(ctx, row.steps, 230, y, { mono: true, color: C.mut });
  });
  // the run queue and the waiting list
  const qx = 300;
  D.label(ctx, 'run queue (front first)', qx, 50);
  if (!e.runq.length) D.text(ctx, 'empty', qx, 70, { color: C.mut });
  e.runq.forEach((pid, i) => { D.box(ctx, qx + i * 44, 56, 40, 22, C.fill2, null); D.text(ctx, pid, qx + i * 44 + 20, 72, { mono: true, align: 'center' }); });
  D.label(ctx, 'waiting for input', qx, 104);
  if (!e.waiting.length) D.text(ctx, 'nobody', qx, 124, { color: C.mut });
  e.waiting.forEach((pid, i) => { D.box(ctx, qx + i * 44, 110, 40, 22, C.fill, C.hair); D.text(ctx, pid, qx + i * 44 + 20, 126, { mono: true, align: 'center' }); });
  D.label(ctx, 'input arrives', qx, 158);
  const arr = (S.opts.input || []).map(([t, s]) => `${JSON.stringify(s)} at tick ${t}`).join(', ');
  D.text(ctx, arr || 'none', qx, 176, { mono: true, size: 10 });
  D.text(ctx, `arrived, not yet read: ${JSON.stringify(String.fromCharCode(...e.inbuf))}`, qx, 192, { mono: true, size: 10, color: C.mut });
  // the event
  D.rule(ctx, 0, 204, w, 204, C.hair);
  D.label(ctx, 'event', 12, 222);
  D.text(ctx, e.text, 12, 240, { color: C.acc });
  // console
  D.label(ctx, 'console', 12, 270);
  D.box(ctx, 12, 276, w - 24, 30, C.fill, C.hair);
  const out = S.r.out.slice(0, e.out);
  let x = 20; for (const o of out) { const ch = D.chr(o.c) || '·'; x += D.text(ctx, ch, x, 296, { mono: true, size: 13, color: o.pid === 1 ? C.ink : C.mut }) + 1; }
  D.text(ctx, 'pid 1 in black, the others in grey', w - 16, 322, { align: 'right', size: 10, color: C.mut });
  // footer
  D.rule(ctx, 0, h - 40, w, h - 40, C.hair);
  const c = S.r.counters;
  D.text(ctx, `whole run: ${c.clock} ticks · ${c.steps} steps · idle ${c.idle} · busy ${c.busy} · switches ${c.switches}`, 12, h - 16, { mono: true, size: 10.5, color: C.mut });
};
