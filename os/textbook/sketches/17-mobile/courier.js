// courier.js — OS-9 Courier (lib/os9.js) on two nodes, event by event: the processes on each node with their handle
// tables, where each channel's state is kept, the messages on the link at that moment, the consoles and the
// counters. Scenarios from lib/scenarios-17.js: a producer and a consumer, a reply channel that changes hands, a
// process that moves itself, and an agent that travels to its server (or calls it from home).
const SC = require('book:lib/scenarios-17');
const D = require('book:lib/draw');
const C = D.C;

exports.meta = {
  title: 'OS-9 Courier: moving channel ends and processes',
  chapter: '17',
  about: 'Two kernels whose processes talk over synchronous channels. Channel ends and whole processes move between them; under linear ends no end ever has two holders.',
  size: [640, 440],
  params: {
    scenario: { value: 'reply', options: ['pipeline', 'reply', 'wander', 'agent'] },
    ends: { value: 'linear', options: ['linear', 'alias'] },
    crash: { value: 'none', options: ['none', 'alpha'], label: 'wander: crash alpha after the move' },
    k: { value: 3, min: 1, max: 20, step: 1, label: 'agent: questions' },
    travel: { value: 'yes', options: ['yes', 'no'], label: 'agent: travel to the server' },
    latency: { value: 500, min: 50, max: 2000, step: 50, label: 'one-way latency L (µs)' },
    step: { value: -1, min: -1, max: 400, step: 1, label: 'event (−1 plays)' },
    rate: { value: 4, min: 1, max: 30, step: 1, label: 'events per second' },
  },
};

const DIR = (os, id) => { const e = os.ends[id]; return `${e.dir === 'out' ? '!' : '?'} of channel ${e.chan}`; };
exports.setup = ({ params: q }) => {
  const o = { ends: q.ends, latency: q.latency, trace: true };
  const os = q.scenario === 'wander' ? SC.wander({ ...o, crash: q.crash }) : q.scenario === 'agent' ? SC.agent({ ...o, k: q.k, travel: q.travel === 'yes' ? 1 : 0 }) : SC[q.scenario](o);
  return { os, max: SC.maxHolders(os) };
};

const describe = (os, e) => {
  const name = (pid) => os.procs[pid - 1].name;
  if (e.kind === 'sys') return `${e.node}: ${name(e.pid)} ${e.name}(${e.args.join(', ')})${e.result === 'waits' ? ' waits' : e.result !== undefined ? ' → ' + e.result : ''}`;
  if (e.kind === 'msg') return `link: ${e.type} ${e.from} → ${e.to}, ${e.bytes} bytes${e.forward ? ', forwarded' : ''}`;
  if (e.kind === 'wake') return `${e.node}: ${name(e.pid)} resumes with ${e.value}`;
  if (e.kind === 'move') return `${e.from}: ${name(e.pid)} frozen, image of ${e.bytes} bytes`;
  if (e.kind === 'arrive') return `${e.node}: ${name(e.pid)} rebuilt and resumed`;
  if (e.kind === 'relocate') return `channel ${e.chan}: state moves ${e.from} → ${e.to}`;
  if (e.kind === 'spawn') return `${e.node}: ${e.name} starts`;
  if (e.kind === 'end') return `${e.node}: ${name(e.pid)} ${e.status}`;
  if (e.kind === 'crash') return `${e.node} crashes`;
  return e.kind;
};

exports.draw = (ctx, env) => {
  const { w, h, state: S, params: q } = env, os = S.os, T = os.trace;
  const k = D.stepAt(env, T.length, q.rate);
  const s = k > 0 ? T[k - 1] : null, t = s ? s.t : 0;
  D.clear(ctx, w, h);
  D.text(ctx, `OS-9 · ${q.scenario} · ends ${q.ends}`, 12, 20, { bold: true, size: 13 });
  D.text(ctx, `t = ${Math.round(t)} µs · event ${k} of ${T.length}`, w - 12, 20, { align: 'right', color: C.mut });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  // the two nodes
  const panel = (x, node) => {
    const down = s && os.log.slice(0, s.i + 1).some((e) => e.kind === 'crash' && e.node === node);
    D.box(ctx, x, 38, 200, 228, C.fill, C.hair);
    D.text(ctx, `node ${node}${down ? ' (crashed)' : ''}`, x + 8, 54, { bold: true, color: down ? C.acc : C.ink });
    let y = 72;
    const procs = s ? s.handles.filter((p) => p.node === node && p.status !== 'moving') : [];
    for (const p of procs) {
      D.text(ctx, `${p.name}: ${p.status}`, x + 8, y, { bold: true, size: 10.5 }); y += 14;
      p.handles.forEach((id, hh) => {
        if (id === null || id === undefined) { D.text(ctx, `${hh}  —`, x + 14, y, { size: 10, color: C.mut, mono: true }); y += 12; return; }
        const own = s.owners[id], two = own.holders.length > 1;
        D.text(ctx, `${hh}  end ${id}: ${DIR(os, id)}${two ? '  (2 holders)' : ''}`, x + 14, y, { size: 10, mono: true, color: two ? C.acc : C.ink }); y += 12;
      });
      y += 6;
    }
    if (!procs.length) D.text(ctx, 'no process', x + 8, y, { color: C.mut });
    const kept = s ? s.loc.map((l, ci) => (l === node ? ci : -1)).filter((ci) => ci >= 0) : [];
    D.label(ctx, 'channel state kept here', x + 8, 236);
    D.text(ctx, kept.length ? kept.map((ci) => `channel ${ci}`).join(', ') : 'none', x + 8, 252, { size: 10 });
  };
  panel(12, 'alpha'); panel(428, 'beta');
  // the link at time t: messages sent and not yet arrived
  const inFlight = s ? os.log.slice(0, s.i + 1).filter((e) => e.kind === 'msg' && e.t0 <= t && e.t1 > t) : [];
  D.label(ctx, 'on the link now', 224, 54);
  inFlight.slice(0, 6).forEach((m, j) => {
    const y = 76 + j * 30, right = m.from === 'alpha', x0 = right ? 222 : 418, x1 = right ? 418 : 222;
    const f = (t - m.t0) / (m.t1 - m.t0), xm = x0 + (x1 - x0) * f;
    ctx.strokeStyle = m.type === 'MOVE' ? C.acc : C.ink; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
    ctx.fillStyle = m.type === 'MOVE' ? C.acc : C.ink; ctx.beginPath(); ctx.arc(xm, y, 4, 0, 7); ctx.fill();
    D.text(ctx, `${m.type}${m.type === 'VAL' ? ' ' + m.value : m.type === 'END' ? ' end ' + m.end : ''}, ${m.bytes} B`, 320, y - 6, { size: 9.5, align: 'center', color: m.type === 'MOVE' ? C.acc : C.ink });
  });
  if (!inFlight.length) D.text(ctx, 'nothing', 224, 76, { color: C.mut });
  // counters and consoles
  const c = s ? s.counters : { messages: 0, bytes: 0 };
  D.rule(ctx, 0, 276, w, 276, C.hair);
  D.text(ctx, `messages ${c.messages}`, 12, 294, { mono: true, bold: true });
  D.text(ctx, `bytes ${c.bytes}`, 140, 294, { mono: true, bold: true });
  D.text(ctx, `most holders of one end so far ${s ? Math.max(...T.slice(0, k).map((x) => Math.max(...x.owners.map((o) => o.holders.length + (o.flying ? 1 : 0))))) : 0}`, w - 12, 294, { align: 'right', color: C.mut });
  D.text(ctx, `alpha: ${JSON.stringify(s ? s.out.alpha : '')}`, 12, 312, { mono: true, size: 10 });
  D.text(ctx, `beta: ${JSON.stringify(s ? s.out.beta : '')}`, 330, 312, { mono: true, size: 10 });
  D.rule(ctx, 0, 320, w, 320, C.hair);
  // the last events
  for (let j = Math.max(0, k - 7); j < k; j++) {
    const e = os.log[T[j].i], y = 336 + (j - Math.max(0, k - 7)) * 14;
    D.text(ctx, describe(os, e), 12, y, { size: 10, color: j === k - 1 ? C.acc : e.kind === 'msg' ? C.mut : C.ink });
  }
  if (k === 0) D.text(ctx, 'step forward: each event is a system call, a message, a wake-up or a move', 12, 336, { color: C.mut });
};
