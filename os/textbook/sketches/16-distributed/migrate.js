// migrate.js — wc starts on alpha and moves to beta once, at a chosen step, under one of two policies: 'home' keeps
// its handle table on alpha as a deputy and forwards every later system call there; 'transfer' moves the table and
// forwards only console output. Optionally alpha crashes right after the move. Events: system calls, messages and
// the migration itself. The top shows where the process is and its handle table; the bottom, the last events.
const N = require('book:lib/net16');
const P = require('book:lib/programs-16');
const D = require('book:lib/draw');
const C = D.C;

exports.meta = {
  title: 'Process migration and residual dependencies',
  chapter: '16',
  about: 'Move wc from alpha to beta at any step, keep its handle table at home or move it, send all of its memory or only what changed, and see what the move costs and what stays behind.',
  size: [640, 440],
  params: {
    policy: { value: 'transfer', options: ['home', 'transfer'] },
    memory: { value: 'changed', options: ['changed', 'all'] },
    at: { value: 1000, min: 0, max: 4700, step: 50, label: 'migrate at step' },
    crash: { value: 'none', options: ['none', 'alpha'], label: 'crash after the move' },
    step: { value: -1, min: -1, max: 400, step: 1, label: 'event (−1 plays)' },
    rate: { value: 5, min: 1, max: 30, step: 1, label: 'events per second' },
  },
};

exports.setup = ({ params: q }) => {
  const w = N.world();
  let p = w.alpha.spawn(P.wc()), cur = p;
  const push = w.net.log.push.bind(w.net.log);
  w.net.log.push = (e) => { e.snap = { ...w.net.counters, clock: w.net.clock, out: w.alpha.con.out.length, steps: cur.machine.counters.steps, where: cur.kernel.name, handles: cur.rec ? cur.rec.handles.map((h) => h && { ...h }) : null }; return push(e); };
  while (p.machine.running && p.machine.counters.steps < q.at) p.machine.step();
  if (p.machine.running) {
    cur = N.migrate(p, 'beta', q.policy, { memory: q.memory });
    if (q.crash === 'alpha') w.alpha.crashNow(1e9);
    while (cur.machine.running) cur.machine.step();
  }
  // each system call is listed where it began, with its result, followed by the messages it caused
  const log = w.net.log, events = [], used = new Set();
  log.forEach((e, i) => {
    if (e.kind === 'enter') { const j = log.findIndex((x, jj) => jj > i && x.kind === 'sys' && x.pid === e.pid && !used.has(jj)); used.add(j); events.push({ ...log[j], snap: e.snap }); }
    else if (['msg', 'freeze', 'migrate', 'crash'].includes(e.kind)) events.push(e);
  });
  return { w, p: cur, events, home: p.rec, deputy: q.policy === 'home' };
};

exports.draw = (ctx, env) => {
  const { w, h, state: S, params: q } = env, E = S.events;
  const k = D.stepAt(env, E.length, q.rate);
  const last = k > 0 ? E[k - 1] : null;
  const migrated = E.slice(0, k).some((e) => e.kind === 'migrate');
  const snap = last ? last.snap : { messages: 0, bytes: 0, roundTrips: 0, clock: 0, out: 0, steps: 0, where: 'alpha' };
  const where = migrated ? 'beta' : 'alpha', crashed = E.slice(0, k).some((e) => e.kind === 'crash');
  D.clear(ctx, w, h);
  D.text(ctx, `wc, moved to beta at step ${q.at}: policy ${q.policy}, memory ${q.memory}`, 12, 20, { bold: true, size: 12 });
  D.text(ctx, `event ${k} of ${E.length} · ${k === E.length ? `done: ${S.p.machine.status}` : `machine step ${snap.steps}`}`, w - 12, 20, { align: 'right', bold: true });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  // the two nodes
  const node = (x, name) => {
    D.box(ctx, x, 40, 230, 150, C.fill, C.hair);
    D.text(ctx, `node ${name}${name === 'alpha' && crashed ? ': crashed' : ''}`, x + 8, 56, { bold: true, color: name === 'alpha' && crashed ? C.acc : C.ink });
    if (name === 'alpha') { D.label(ctx, 'console', x + 8, 74); D.text(ctx, JSON.stringify(S.w.alpha.con.text().slice(0, snap.out)).slice(0, 30), x + 8, 90, { mono: true, size: 10 }); }
    else D.text(ctx, 'stores /home/ada/log.txt', x + 8, 74, { color: C.mut, size: 10 });
  };
  node(12, 'alpha'); node(398, 'beta');
  const px = where === 'alpha' ? 20 : 406, handles = snap.handles || (S.deputy ? null : null);
  D.box(ctx, px, 100, 214, 84, C.paper, C.ink);
  D.text(ctx, `process wc on ${where}`, px + 8, 116, { bold: true });
  if (snap.handles) snap.handles.forEach((hd, i) => { const res = hd && hd.kind === 'console' && hd.node !== where; D.text(ctx, !hd ? `${i}  closed` : hd.kind === 'console' ? `${i}  console on ${hd.node}` : `${i}  file on ${hd.node}`, px + 8, 132 + i * 12, { size: 10, color: res ? C.acc : C.ink }); });
  else D.text(ctx, 'handle table: kept by the deputy on alpha', px + 8, 134, { size: 10, color: C.acc });
  if (S.deputy && migrated) { D.box(ctx, 20, 100, 214, 30, C.sel, C.acc); D.text(ctx, 'deputy: the handle table, at home', 28, 119, { size: 10, color: C.acc }); }
  // the move
  const fr = E.slice(0, k).find((e) => e.kind === 'freeze');
  if (!E.some((e) => e.kind === 'freeze')) D.text(ctx, 'wc ends before this step', 252, 72, { color: C.mut });
  else if (!fr) D.text(ctx, `the move comes at step ${q.at}`, 252, 72, { color: C.mut });
  if (fr) {
    const x = 252; D.label(ctx, 'the image', x, 56);
    let y = 72; for (const [part, n] of Object.entries(fr.sizes)) { D.text(ctx, part, x, y, { size: 10 }); D.text(ctx, String(n), x + 132, y, { size: 10, align: 'right', mono: true }); y += 13; }
    D.text(ctx, 'total', x, y + 2, { size: 10, bold: true }); D.text(ctx, String(fr.bytes), x + 132, y + 2, { size: 10, align: 'right', mono: true, bold: true, color: C.acc });
    if (migrated) D.text(ctx, 'moved →', x + 66, y + 22, { align: 'center', color: C.acc, bold: true });
  }
  // counters
  D.rule(ctx, 0, 200, w, 200, C.hair);
  const cs = [['round trips', snap.roundTrips], ['messages', snap.messages], ['bytes on the link', snap.bytes], ['link clock (µs)', Math.round(snap.clock)]];
  cs.forEach(([a, v], i) => { D.text(ctx, a, 12 + i * 158, 218, { color: C.mut, size: 10 }); D.text(ctx, String(v), 12 + i * 158, 236, { mono: true, bold: true }); });
  D.rule(ctx, 0, 246, w, 246, C.hair);
  // the last events
  const rows = 12, first = Math.max(0, k - rows);
  for (let i = first; i < k; i++) {
    const e = E[i], y = 264 + (i - first) * 14, hot = i === k - 1;
    let s;
    if (e.kind === 'sys') s = `${e.node}: step ${e.step} os.${e.name}(${e.args.join(', ')}) → ${e.name === 'putc' ? (e.failed ? 'nothing; the output is lost' : 'nothing') : e.result}${e.forwarded ? ', forwarded home' : ''}${e.roundTrips ? `, ${e.roundTrips} round trip${e.roundTrips > 1 ? 's' : ''}` : ''}`;
    else if (e.kind === 'msg') s = `   ${e.from} → ${e.to}: ${e.type === 'call' ? e.proc + ' call' : 'reply'}, ${e.bytes} bytes${e.lost ? ', lost' : ''}`;
    else if (e.kind === 'freeze') s = `alpha: freeze at step ${e.step}, image of ${e.bytes} bytes`;
    else if (e.kind === 'migrate') s = `beta: wc rebuilt and resumed at step ${e.step}`;
    else if (e.kind === 'crash') s = `alpha crashes`;
    D.text(ctx, s, 12, y, { size: 10, mono: e.kind === 'msg', color: hot ? C.acc : e.kind === 'msg' ? C.mut : C.ink });
  }
  if (k === 0) D.text(ctx, 'step forward: system calls, messages and the move, in order', 12, 264, { color: C.mut });
};
