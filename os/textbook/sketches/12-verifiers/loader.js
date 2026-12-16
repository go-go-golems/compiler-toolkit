// loader.js — OS-6 Sieve loading extensions into OS-4's message path (the tap of Chapter 11): each extension is
// verified, and the accepted ones run on every one of the 32 messages of the run. Bars: the extension's map after the
// run. Below: steps per message, and the verifier's work. A client named attacker sends one crafted message at the end.
const O = require('book:lib/os6');
const P = require('book:lib/programs-12');
const D = require('book:lib/draw');
const C = D.C;
const NAMES = ['count', 'sum', 'word', 'wrap', 'spin', 'echo', 'flood'];

exports.meta = {
  title: 'Sieve loader',
  chapter: '12',
  about: 'Sieve verifies each extension and runs the accepted ones on OS-4’s message path, where one client sends a message crafted against the wrap extension. Choose the verifier’s options and see which extensions get in.',
  size: [640, 400],
  params: {
    links: { value: 'on', options: ['off', 'on'] },
    loops: { value: 'unroll', options: ['unroll', 'widen'] },
    bug: { value: 'none', options: ['none', 'sub'] },
  },
};

exports.setup = ({ params }) => {
  const k = new O.Sieve({ links: params.links === 'on', loops: params.loops, bug: params.bug === 'sub' ? 'sub' : null, fuel: 2000 });
  const rows = NAMES.map((name) => { try { const e = k.load(P[name], { name }); return { name, ok: true, ext: e, work: e.report.work }; } catch (e) { return { name, ok: false, error: e.report.error, work: e.report.work }; } });
  // run the accepted ones on the bus; an extension that runs out of fuel is cancelled by the kernel
  const live = new O.Sieve({ fuel: 2000 }); live.opts = k.opts;
  for (const r of rows) if (r.ok) { r.live = live.load(P[r.name], { name: r.name, unchecked: true }); r.live.report = r.ext.report; }
  let bus = null, failure = null;
  try { bus = O.onBus(live, { attacker: true }); } catch (e) { failure = e.message; }
  return { rows, bus, failure };
};

exports.draw = (ctx, env) => {
  const { w, h, state: S } = env;
  D.clear(ctx, w, h);
  D.text(ctx, 'Sieve: verify, then run on OS-4', 12, 20, { bold: true, size: 13 });
  D.text(ctx, '34 messages: the 32 of the chapter’s table, and the attacker’s write and its reply', 12, h - 12, { size: 10, color: C.mut });
  D.text(ctx, `links ${env.params.links} · loops ${env.params.loops} · bug ${env.params.bug}`, w - 12, 20, { align: 'right', color: C.mut });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  const rh = 46;
  S.rows.forEach((r, i) => {
    const y = 52 + i * rh;
    D.text(ctx, r.name, 12, y, { mono: true, bold: true });
    D.text(ctx, r.ok ? 'accepted' : 'rejected', 80, y, { bold: true, color: r.ok ? C.ink : C.acc });
    D.text(ctx, `${r.work.toLocaleString('en-US')} instructions analysed`, 160, y, { color: C.mut, size: 10.5 });
    if (!r.ok) { D.text(ctx, r.error.length > 80 ? r.error.slice(0, 78) + '…' : r.error, 80, y + 16, { size: 10, color: C.acc }); return; }
    const t = S.bus && S.bus.taps.find((x) => x.name === r.name);
    if (!t) { D.text(ctx, S.failure || 'not run', 80, y + 16, { size: 10, color: C.acc }); return; }
    D.text(ctx, t.cancelled ? `cancelled by the kernel after ${t.steps.toLocaleString('en-US')} steps on its first message: a loop the verifier did not bound` : `${t.runs} messages, ${t.steps.toLocaleString('en-US')} steps, ${t.matches} accepted${t.out.length ? `, ${t.out.length} bytes emitted` : ''}`, 80, y + 16, { size: 10.5, color: t.cancelled ? C.acc : C.ink });
    if (t.cancelled) return;
    const max = Math.max(1, ...t.map.map((v) => Math.abs(v)));
    t.map.forEach((v, j) => { const bh = Math.round((Math.abs(v) / max) * 26); D.box(ctx, 420 + j * 13, y + 18 - bh, 10, Math.max(1, bh), v ? C.ink : C.hair, null); });
    D.text(ctx, 'map', 400, y + 18, { size: 9.5, color: C.mut, align: 'right' });
  });
  if (S.failure) D.text(ctx, S.failure, 12, h - 12, { color: C.acc, size: 10.5 });
};
