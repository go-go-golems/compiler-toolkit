// postbox.js — OS-4 running a small system, one kernel event per step. Lanes for the client, the kernel and the
// servers; every message is an arrow through the kernel. Right: each process's state, the last message, and the
// counters: crossings, bytes copied (every message is copied twice: lifted out of the sender, lowered into the
// receiver) and context switches.
const P = require('book:lib/programs-08');
const D = require('book:lib/draw');
const C = D.C;

exports.meta = {
  title: 'OS-4 message sequence',
  chapter: '8',
  about: 'OS-4 runs a client and its servers. Step through the kernel’s events and watch each message cross the kernel, who runs, who waits, and what it all costs.',
  size: [640, 420],
  params: {
    system: { value: 'cat', options: ['hello', 'cat', 'nope', 'rogue', 'lines', 'lines-post'] },
    step: { value: -1, min: -1, max: 200, step: 1, label: 'kernel event (−1 plays)' },
    rate: { value: 3, min: 1, max: 20, step: 1, label: 'events per second' },
  },
};

exports.setup = ({ params }) => {
  const sys = params.system;
  const what = sys.startsWith('lines') ? 'lines' : sys === 'nope' ? 'cat' : sys;
  const k = P.boot(what, { trace: true, n: 3, len: 8, mode: sys === 'lines-post' ? 'post' : 'call', file: sys === 'nope' ? 'nope' : 'motd' });
  const r = k.run();
  const events = r.log.filter((e) => e.kind !== 'spawn' && e.kind !== 'wake');
  return { r, events, names: r.procs.map((p) => p.name) };
};

exports.draw = (ctx, env) => {
  const { w, h, state: S } = env, E = S.events;
  const k = D.stepAt(env, E.length, env.params.rate);
  D.clear(ctx, w, h);
  D.text(ctx, `OS-4 · ${env.params.system}`, 12, 20, { bold: true, size: 13 });
  D.text(ctx, k < E.length ? `event ${k} of ${E.length}` : `run ${S.r.status}`, w - 12, 20, { align: 'right', bold: true });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  // lanes
  const order = ['client', 'kernel', ...S.names.filter((n) => n !== 'client')];
  const lx = {}; order.forEach((n, i) => { lx[n] = 40 + i * (360 / (order.length - 1)); });
  order.forEach((n) => { D.text(ctx, n, lx[n], 48, { align: 'center', bold: true, size: 11 }); D.rule(ctx, lx[n], 56, lx[n], h - 48, n === 'kernel' ? C.mut : C.hair); });
  const shown = E.slice(Math.max(0, k - 14), k), top = 74, dy = 21;
  if (k === 0) {
    D.box(ctx, 44, 76, 382, 40, C.paper, C.hair);
    D.text(ctx, `${S.names.length} processes spawned, all ready; endpoints: ${[...new Set(S.r.procs.flatMap((p) => p.handles.map((h) => h.ep.name)))].join(', ')}`, 50, 92, { size: 10.5, color: C.mut });
    D.text(ctx, 'the kernel runs the first ready process until it blocks; step on', 50, 108, { size: 10.5, color: C.mut });
  }
  shown.forEach((e, i) => {
    const y = top + i * dy, last = i === shown.length - 1, col = last ? C.acc : C.ink;
    if (e.kind === 'deliver' || e.kind === 'reply' || e.kind === 'queue') {
      const a = lx[e.proc], z = e.kind === 'queue' ? lx.kernel : lx[e.to];
      ctx.strokeStyle = col; ctx.lineWidth = last ? 2 : 1.2; ctx.beginPath(); ctx.moveTo(a, y); ctx.lineTo(z, y); ctx.stroke();
      const d = Math.sign(z - a); ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(z, y); ctx.lineTo(z - d * 7, y - 4); ctx.lineTo(z - d * 7, y + 4); ctx.fill();
      ctx.beginPath(); ctx.arc(lx.kernel, y, 3, 0, 7); ctx.fill();
      D.text(ctx, `${e.desc} · ${e.len} B`, (Math.min(a, lx.kernel) + Math.max(a, lx.kernel)) / 2, y - 4, { align: 'center', size: 9.5, color: col });
    } else {
      const txt = { block: `waits (${e.on})`, switch: 'runs', exit: 'returns: done', refuse: `refused: ${e.code}`, trap: 'trapped' }[e.kind] || e.kind;
      const x = e.kind === 'refuse' ? lx.kernel : lx[e.proc], right = x > 300;
      D.text(ctx, txt, right ? x - 6 : x + 6, y + 3, { size: 9.5, color: last ? C.acc : C.mut, align: right ? 'right' : 'left' });
    }
  });
  // right panel
  const px = 452; D.rule(ctx, px - 10, 40, px - 10, h - 48, C.hair);
  const ev = k > 0 ? E[k - 1] : null;
  D.label(ctx, 'processes', px, 52);
  S.names.forEach((n, i) => {
    const st = ev ? ev.states[i] : 'ready';
    D.text(ctx, n, px, 72 + i * 20, { mono: true, size: 10.5 });
    D.text(ctx, st, w - 12, 72 + i * 20, { align: 'right', color: st === 'blocked' ? C.mut : st === 'running' ? C.acc : C.ink });
  });
  const lastMsg = E.slice(0, k).reverse().find((e) => e.desc);
  D.label(ctx, 'last message', px, 148);
  D.text(ctx, lastMsg ? lastMsg.desc : 'none yet', px, 166, { mono: true, size: 10.5 });
  if (lastMsg) D.text(ctx, `${lastMsg.proc} → ${lastMsg.to || 'queue'}, ${lastMsg.len} bytes`, px, 182, { size: 10, color: C.mut });
  D.label(ctx, 'console device', px, 210);
  const out = ev ? S.r.output.slice(0, ev.out) : '';
  D.box(ctx, px, 216, w - px - 12, 22, C.fill, C.hair); D.text(ctx, JSON.stringify(out).slice(0, 26), px + 4, 231, { mono: true, size: 10 });
  const refused = E.slice(0, k).filter((e) => e.kind === 'refuse');
  if (refused.length) { D.label(ctx, 'refused by the kernel', px, 254); refused.slice(-4).forEach((f, i) => { D.text(ctx, String(f.code), px, 270 + i * 26, { size: 9.5, bold: true, color: C.acc }); D.text(ctx, f.why, px + 26, 270 + i * 26, { size: 9, color: C.acc }); }); }
  // footer
  D.rule(ctx, 0, h - 40, w, h - 40, C.hair);
  const c = ev || { crossings: 0, bytes: 0, switches: 0, steps: 0 };
  D.text(ctx, `steps ${c.steps}`, 12, h - 16, { mono: true, bold: true });
  D.text(ctx, `crossings ${c.crossings}`, 130, h - 16, { mono: true, bold: true });
  D.text(ctx, `bytes copied ${c.bytes}`, 280, h - 16, { mono: true, bold: true, color: ev && ev.desc ? C.acc : C.ink });
  D.text(ctx, `switches ${c.switches}`, w - 12, h - 16, { mono: true, bold: true, align: 'right' });
};
