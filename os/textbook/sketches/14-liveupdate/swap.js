// swap.js — OS-8 replacing the meter service under its clients, one tick (one step of any process) at a time.
// The whole run is computed in setup by lib/os8.js; draw shows the kernel's state after tick k. Left: the clients.
// Middle: the kernel's interface table, the service's queue and the update. Right: the service's version, the call
// inside it and its first words. Bottom: the call log, every reply checked against a correct meter that kept every sample,
// and a strip of which process ran at each tick.
const D = require('book:lib/draw');
const { meterKernel, expected } = require('book:lib/liveupdate14');
const C = D.C;
const LAYOUT = { 1: ['count', 'total'], 2: ['count', 'peak', 'total'] };

exports.meta = {
  title: 'OS-8 live-update stepper',
  chapter: '14',
  about: 'OS-8 replaces the meter service, version 1 by version 2, while clients A and B call it. Choose when the swap may happen and what state version 2 gets, then step through the ticks.',
  size: [640, 420],
  params: {
    quiesce: { value: 'on', options: ['on', 'off'] },
    state: { value: 'transfer', options: ['transfer', 'raw', 'fresh'] },
    at: { value: 190, min: 0, max: 400, step: 5, label: 'tick at which the update falls due' },
    quantum: { value: 3, min: 1, max: 8, step: 1, label: 'quantum (steps per turn)' },
    step: { value: -1, min: -1, max: 600, step: 1, label: 'tick (−1 plays)' },
    rate: { value: 20, min: 1, max: 60, step: 1, label: 'ticks per second' },
  },
};

exports.setup = ({ params }) => {
  const k = meterKernel({ at: params.at, quiesce: params.quiesce === 'on', state: params.state, quantum: params.quantum });
  const frames = [];
  const record = () => {
    const svc = k.services.get('meter'), u = k.updates[0], v = svc.machine.view(), fr = svc.machine.frames[0];
    frames.push({
      tick: k.tick,
      clients: k.procs.filter((p) => p.kind === 'client').map((p) => ({ name: p.name, binds: p.binds, status: p.status, at: p.at, error: p.error, waiting: p.waiting && { id: p.waiting.id, fn: p.waiting.fn, args: p.waiting.args.slice() } })),
      providers: [...k.providers.keys()],
      held: svc.held, queue: svc.queue.map((c) => c.id), version: svc.version,
      current: svc.current && { id: svc.current.id, fn: svc.current.fn, args: svc.current.args.slice(), pc: fr ? fr.pc : null },
      words: [0, 1, 2].map((i) => v.getInt32(4 * i, true)),
      update: { state: u.state, requested: u.requested, swapped: u.swapped, lost: u.lost, copied: u.copied },
      ncalls: k.calls.length,
    });
  };
  record();
  while (k.next()) { k.housekeeping(); record(); }
  return { k, frames, want: expected(k), u: k.updates[0] };
};

exports.draw = (ctx, env) => {
  const { w, h, state: S } = env, F = S.frames;
  const i = D.stepAt(env, F.length - 1, env.params.rate), f = F[i], k = S.k;
  D.clear(ctx, w, h);
  const ustate = f.update.state;
  D.text(ctx, `OS-8 · tick ${f.tick}`, 12, 20, { bold: true, size: 13 });
  const ulabel = ustate === 'scheduled' ? `update due at tick ${env.params.at}` : ustate === 'draining' ? 'update: holding calls, waiting for quiescence' : ustate === 'swapped' ? `update: swapped at tick ${f.update.swapped}${f.update.lost ? `, call ${f.update.lost} lost` : ''}` : `update ${ustate}`;
  D.text(ctx, ulabel, w - 12, 20, { align: 'right', bold: true, color: ustate === 'draining' || f.update.lost ? C.acc : C.ink });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  // clients
  D.label(ctx, 'clients', 12, 48);
  f.clients.forEach((c, j) => {
    const y = 66 + j * 50;
    const last = k.calls.slice(0, f.ncalls).filter((x) => x.from === c.name && x.replied !== undefined && x.replied <= f.tick).pop();
    D.text(ctx, `${c.name}  ${c.binds ? c.binds.join(' ') : c.name === 'C' ? 'meter@2' : 'meter@1'}`, 12, y, { bold: true, mono: true });
    const st = c.status === 'waiting' ? `starts at tick ${c.at}` : c.status === 'link error' ? c.error : c.waiting ? `waits: call ${c.waiting.id} ${c.waiting.fn}(${c.waiting.args})` : c.status;
    D.text(ctx, st, 12, y + 15, { color: c.status === 'link error' ? C.acc : C.ink });
    if (last) D.text(ctx, `last reply: ${last.reply}`, 12, y + 30, { color: last.reply !== S.want.get(last.id) ? C.acc : C.mut });
  });
  // kernel
  const kx = 216;
  D.rule(ctx, kx - 10, 38, kx - 10, 240, C.hair);
  D.label(ctx, 'kernel', kx, 48);
  D.text(ctx, 'interface table', kx, 66, { color: C.mut });
  f.providers.forEach((p, j) => D.text(ctx, `${p} → meter`, kx, 82 + j * 15, { mono: true }));
  D.text(ctx, f.held ? 'queue (held)' : 'queue', kx, 126, { color: f.held ? C.acc : C.mut });
  D.text(ctx, f.queue.length ? f.queue.map((q) => `call ${q}`).join(', ') : 'empty', kx, 142, { mono: true });
  D.text(ctx, 'quiescence: ' + env.params.quiesce + ' · state: ' + env.params.state, kx, 170, { color: C.mut });
  if (ustate === 'swapped') D.text(ctx, `${f.update.copied} bytes copied`, kx, 186, { color: C.mut });
  // service
  const sx = 436;
  D.rule(ctx, sx - 10, 38, sx - 10, 240, C.hair);
  D.label(ctx, 'service', sx, 48);
  D.text(ctx, `meter · version ${f.version}`, sx, 66, { bold: true });
  if (f.current) { D.text(ctx, `inside: call ${f.current.id} ${f.current.fn}(${f.current.args})`, sx, 82); if (f.current.pc !== null) D.text(ctx, `next instruction ${f.current.pc}`, sx, 97, { color: C.mut }); }
  else D.text(ctx, 'no call inside: quiescent', sx, 82, { color: C.mut });
  LAYOUT[f.version].forEach((n, j) => {
    const y = 110 + j * 24;
    D.box(ctx, sx, y, 58, 20, C.fill2, null);
    D.text(ctx, String(f.words[j]), sx + 29, y + 14, { mono: true, align: 'center' });
    D.text(ctx, `${n} @${4 * j}`, sx + 66, y + 14, { color: C.mut });
  });
  // call log: the last calls issued by this tick
  D.rule(ctx, 0, 246, w, 246, C.hair);
  D.label(ctx, 'calls (reply · what a correct meter says)', 12, 262);
  const calls = k.calls.slice(0, f.ncalls).slice(-6);
  calls.forEach((c, j) => {
    const x = 12 + (j % 3) * 208, y = 280 + Math.floor(j / 3) * 18;
    const done = c.replied !== undefined && c.replied <= f.tick, want = S.want.get(c.id), bad = done && c.reply !== want;
    D.text(ctx, `${c.id} ${c.from}.${c.fn}(${c.args}) ${done ? `→ ${c.reply} · ${want}` : c.started !== undefined && c.started <= f.tick ? '…' : 'queued'}${done && c.version ? `  v${c.version}` : ''}`, x, y, { mono: true, size: 10.5, color: bad ? C.acc : C.ink });
  });
  // strip: who ran at each tick
  const sy = 322, X0 = 52, W = w - X0 - 12, end = Math.max(k.tick, 1), X = (t) => X0 + (t / end) * W;
  const rows = ['A', 'B', 'C', 'meter'];
  rows.forEach((r, j) => D.text(ctx, r, 12, sy + 10 + j * 14, { size: 10, color: C.mut }));
  for (const t of k.ticks) {
    const j = rows.indexOf(t.proc); if (j < 0) continue;
    ctx.fillStyle = t.kind === 'service' ? (t.call === S.u.lost ? C.acc : t.version === 1 ? C.mut : C.ink) : C.fill2;
    ctx.fillRect(X(t.tick), sy + 2 + j * 14, Math.max(1, W / end), 10);
  }
  if (S.u.requested !== undefined) { ctx.setLineDash([3, 3]); D.rule(ctx, X(S.u.requested), sy - 4, X(S.u.requested), sy + 58, C.ink); ctx.setLineDash([]); }
  if (S.u.swapped !== undefined) D.rule(ctx, X(S.u.swapped), sy - 4, X(S.u.swapped), sy + 58, C.acc);
  ctx.fillStyle = C.sel; ctx.fillRect(X(f.tick) - 1, sy - 4, 3, 64);
  D.rule(ctx, X(f.tick), sy - 6, X(f.tick), sy + 60, C.acc);
  D.text(ctx, `tick ${f.tick} of ${k.tick}`, w - 12, h - 18, { align: 'right', mono: true, color: C.mut });
  const wrong = k.calls.filter((c) => c.replied !== undefined && c.replied <= f.tick && c.reply !== S.want.get(c.id)).length;
  D.text(ctx, `wrong replies so far: ${wrong}`, 12, h - 18, { bold: true, color: wrong ? C.acc : C.ink });
};
