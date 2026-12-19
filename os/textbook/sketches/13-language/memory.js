// memory.js — every memory access of an OS-7 system, step by step: address against time, one dot per load or store,
// coloured by the process that made it. In OS-7 all processes share one memory, and a dot in another process's
// region (red) is a broken isolation; with an instance per process each process has its own memory.
const O = require('book:lib/os7');
const P = require('book:lib/programs-13');
const D = require('book:lib/draw');
const C = D.C;
const SYSTEMS = { pipeline: P.pipeline(20), snoop: P.snoop, spill: P.spill };

exports.meta = {
  title: 'OS-7 memory map',
  chapter: '13',
  about: 'Every load and store of an OS-7 system, by address and step. In one shared memory, nothing but the compiler’s checks keeps a process to its own region.',
  size: [640, 420],
  params: {
    system: { value: 'pipeline', options: Object.keys(SYSTEMS) },
    arrangement: { value: 'one', options: ['one', 'many'] },
    bug: { value: 'none', options: ['none', 'signed'] },
    step: { value: -1, min: -1, max: 4000, step: 1, label: 'step (−1 plays)' },
    rate: { value: 60, min: 1, max: 400, step: 1, label: 'steps per second' },
  },
};

exports.setup = ({ params }) => {
  const k = new O.Monolingual(SYSTEMS[params.system], { arrangement: params.arrangement, bug: params.bug === 'signed' ? 'signed' : null, checks: params.arrangement === 'one' || params.bug === 'signed' });
  if (params.system === 'spill') { k.run(['a', 'b', 'logger'], { trace: true }); k.restart('logger'); k.events.push({ restart: true, proc: 'logger', steps: k.events[k.events.length - 1].steps, crossings: k.events[k.events.length - 1].crossings, out: k.out.length }); k.run(['a', 'b', 'logger'], { trace: true }); }
  else k.run(undefined, { trace: true });
  const names = k.procs.map((p) => p.name), res = k.result();
  return { E: k.events, names, res, out: String.fromCharCode(...k.out), one: params.arrangement === 'one' };
};

exports.draw = (ctx, env) => {
  const { w, h, state: S } = env, E = S.E;
  const k = D.stepAt(env, E.length, env.params.rate);
  D.clear(ctx, w, h);
  D.text(ctx, `OS-7 · ${env.params.system} · ${env.params.arrangement === 'one' ? 'one module' : 'an instance per process'}${env.params.bug === 'signed' ? ' · compiler bug' : ''}`, 12, 20, { bold: true, size: 13 });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  // the plot: address (up) against step (right)
  const Px = 70, Py = 44, Pw = 380, Ph = h - 110, top = O.regionOf(S.names.length);
  const Y = (a) => Py + Ph - (a / top) * Ph, X = (i) => Px + (i / Math.max(1, E.length)) * Pw;
  D.box(ctx, Px, Py, Pw, Ph, C.paper, C.hair);
  const regions = [['queues', 0, O.KERNEL], ...S.names.map((n, i) => [n, O.regionOf(i), O.regionOf(i + 1)])];
  regions.forEach(([n, lo, hi], i) => { if (i % 2) D.box(ctx, Px, Y(hi), Pw, Y(lo) - Y(hi), C.fill, null); D.text(ctx, n, Px - 6, (Y(lo) + Y(hi)) / 2 + 4, { align: 'right', size: 10, color: C.mut }); });
  D.label(ctx, S.one ? 'address in the one memory' : 'address in the process’s own memory', Px, Py - 4);
  const own = (e) => { const pid = S.names.indexOf(e.proc), a = e.mem.at; return a < O.KERNEL ? true : a >= O.regionOf(pid) && a < O.regionOf(pid + 1); };
  let breach = null;
  for (let i = 0; i < k; i++) {
    const e = E[i]; if (e.restart) { D.rule(ctx, X(i), Py, X(i), Py + Ph, C.acc); continue; }
    if (!e.mem) continue;
    const bad = S.one && !own(e) && e.func !== 'k_send' && e.func !== 'k_recv' && e.func !== 'k_pending';
    if (bad) breach = e;
    ctx.fillStyle = bad ? C.acc : S.names.indexOf(e.proc) % 2 ? C.ink : C.mut;
    ctx.fillRect(X(i) - 1, Y(e.mem.at) - 1, bad ? 4 : 2, bad ? 4 : 2);
  }
  D.text(ctx, 'step', Px + Pw, Py + Ph + 14, { align: 'right', size: 10, color: C.mut });
  // the right: what runs now, the counters, the output
  const rx = 470, e = k > 0 ? E[k - 1] : null;
  D.label(ctx, 'now', rx, 52);
  if (e && !e.restart) { D.text(ctx, `${e.proc}: ${e.func}`, rx, 70, { mono: true }); D.text(ctx, e.op + (e.mem ? ` @${e.mem.at}` : ''), rx, 86, { mono: true, color: C.mut }); if (e.trap) D.text(ctx, `trap: ${e.trap}`, rx, 102, { color: C.acc, size: 10.5 }); }
  else if (e) D.text(ctx, 'the kernel restarts logger', rx, 70, { color: C.acc });
  D.label(ctx, 'counters', rx, 132);
  D.text(ctx, `steps ${e ? e.steps : 0}`, rx, 150, { mono: true }); D.text(ctx, `crossings ${e ? e.crossings : 0}`, rx, 166, { mono: true });
  D.label(ctx, 'output', rx, 196);
  const out = S.out.slice(0, e ? e.out : 0).split('\n');
  out.slice(-10).forEach((l, i) => D.text(ctx, l, rx, 214 + i * 14, { mono: true, size: 10.5 }));
  D.rule(ctx, 0, h - 40, w, h - 40, C.hair);
  if (breach) D.text(ctx, `${breach.proc} read ${breach.mem.at}, inside ${S.names[Math.floor((breach.mem.at - O.KERNEL) / O.REGION)]}’s region`, 12, h - 16, { color: C.acc, bold: true });
  else if (k === E.length) D.text(ctx, S.res.failures.length ? `${S.res.failures.map((f) => `${f.name}: ${f.error}`).join('; ')}` : 'every process ran to completion', 12, h - 16, { color: S.res.failures.length ? C.acc : C.ink });
};
