// rpc.js — a program on one of two OS-1-style kernels (lib/net16.js), event by event: each system call the guest
// makes, each message on the link (lost ones crossed out), each execution on the server, each timeout and each
// duplicate the server suppresses. Left: a sequence diagram of the last events. Right: the counters of the guest
// (steps, crossings, bytes copied) and of the link (messages, round trips, bytes, clock), and the console.
const N = require('book:lib/net16');
const P = require('book:lib/programs-16');
const D = require('book:lib/draw');
const C = D.C;
const FILES = { motd: '/etc/motd', notes: '/home/ada/notes.txt', thesis: '/home/ada/thesis.txt' };

exports.meta = {
  title: 'RPC between two kernels',
  chapter: '16',
  about: 'A program runs on alpha or beta; every system call on a file stored on the other node becomes a remote procedure call. Step through the messages, lose some, and compare the three call semantics.',
  size: [640, 440],
  params: {
    program: { value: 'cat', options: ['cat', 'journal'] },
    node: { value: 'alpha', options: ['alpha', 'beta'] },
    file: { value: 'notes', options: ['motd', 'notes', 'thesis'] },
    k: { value: 64, min: 16, max: 1024, step: 16, label: 'cat: read buffer k (bytes)' },
    latency: { value: 500, min: 50, max: 2000, step: 50, label: 'one-way latency L (µs)' },
    loss: { value: 0, min: 0, max: 0.5, step: 0.05, label: 'probability a message is lost' },
    protocol: { value: 'at-most-once', options: ['maybe', 'at-least-once', 'at-most-once'] },
    seed: { value: 2, min: 1, max: 20, step: 1, label: 'seed of the losses' },
    step: { value: -1, min: -1, max: 3000, step: 1, label: 'event (−1 plays)' },
    rate: { value: 6, min: 1, max: 30, step: 1, label: 'events per second' },
  },
};

exports.setup = ({ params: q }) => {
  const w = N.world({ latency: q.latency, loss: q.loss, seed: q.seed, protocol: q.protocol });
  const journal = () => { const f = w.beta.files.get('/home/ada/journal.txt'); return (String.fromCharCode(...f).match(/entry\n/g) || []).length; };
  const node = w[q.node], other = q.node === 'alpha' ? 'beta' : 'alpha';
  const src = q.program === 'cat' ? P.cat(FILES[q.file], q.k) : P.journal(20);
  let p = null;
  const push = w.net.log.push.bind(w.net.log);
  w.net.log.push = (e) => {                 // record the counters as they stand after every event
    e.snap = { ...w.net.counters, clock: w.net.clock, steps: p ? p.machine.counters.steps : 0, crossings: p ? p.machine.counters.crossings : 0, copied: p ? p.stats.bytesCopied : 0, out: node.con.out.length, lines: journal() };
    return push(e);
  };
  p = node.spawn(src);
  w.run(p);
  const events = w.net.log.filter((e) => ['enter', 'sys', 'msg', 'exec', 'timeout', 'duplicate', 'failed'].includes(e.kind));
  return { w, p, events, node: q.node, other, out: node.con.text(), path: q.program === 'cat' ? FILES[q.file] : '/home/ada/journal.txt' };
};

const NAME = (e) => e.name === 'open' ? 'open(path)' : e.name === 'read' ? `read(${e.args[0]}, buf, ${e.args[1]})` : e.name === 'write' ? `write(${e.args[0]}, buf, n)` : e.name === 'close' ? `close(${e.args[0]})` : e.name === 'putc' ? `putc(${e.args[0]})` : e.name;

exports.draw = (ctx, env) => {
  const { w, h, state: S, params: q } = env, E = S.events;
  const k = D.stepAt(env, E.length, q.rate);
  const last = k > 0 ? E[k - 1] : null, snap = last ? last.snap : { messages: 0, bytes: 0, roundTrips: 0, lost: 0, retransmissions: 0, clock: 0, steps: 0, crossings: 1, copied: 0, out: 0, lines: 0 };
  D.clear(ctx, w, h);
  D.text(ctx, `${q.program === 'cat' ? 'cat ' + S.path + `, k = ${q.k}` : 'journal: 20 appends to ' + S.path} on ${S.node}`, 12, 20, { bold: true, size: 12 });
  D.text(ctx, `event ${k} of ${E.length} · ${q.protocol}, L = ${q.latency} µs, loss ${q.loss}`, w - 12, 20, { align: 'right', color: C.mut });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  // lanes
  const X = { guest: 40, own: 190, other: 360 }, top = 74, row = 23, rows = Math.floor((h - top - 20) / row);
  D.label(ctx, `guest on ${S.node}`, X.guest - 28, 46); D.label(ctx, `kernel ${S.node}`, X.own - 34, 46); D.label(ctx, `kernel ${S.other}`, X.other - 34, 46);
  for (const x of Object.values(X)) D.rule(ctx, x, 52, x, h - 14, C.hair);
  const first = Math.max(0, k - rows);
  const lane = (n) => (n === S.node ? X.own : X.other);
  for (let i = first; i < k; i++) {
    const e = E[i], y = top + (i - first) * row, hot = i === k - 1, col = hot ? C.acc : C.ink;
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = hot ? 1.6 : 1;
    const arrow = (x0, y0, x1, y1, dash) => { ctx.setLineDash(dash ? [4, 3] : []); ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); ctx.setLineDash([]); const a = Math.atan2(y1 - y0, x1 - x0); ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x1 - 7 * Math.cos(a - 0.4), y1 - 7 * Math.sin(a - 0.4)); ctx.lineTo(x1 - 7 * Math.cos(a + 0.4), y1 - 7 * Math.sin(a + 0.4)); ctx.fill(); };
    if (e.kind === 'enter') { arrow(X.guest, y, X.own, y); D.text(ctx, `step ${e.step}: os.${NAME(e)}`, X.guest + 4, y - 4, { size: 9.5, color: col }); }
    else if (e.kind === 'sys') { arrow(X.own, y, X.guest, y); D.text(ctx, `→ ${e.result}${e.roundTrips ? `, ${e.roundTrips} round trip${e.roundTrips > 1 ? 's' : ''}` : ', no message'}`, X.guest + 4, y - 4, { size: 9.5, color: hot ? C.acc : C.mut }); }
    else if (e.kind === 'msg') {
      const x0 = lane(e.from), x1 = lane(e.to), lab = e.type === 'call' ? `${e.proc}${e.attempt ? ' (again)' : ''}, ${e.bytes} B` : `reply ${e.result}, ${e.bytes} B`;
      if (e.lost) { const xm = (x0 + x1) / 2; arrow(x0, y - 8, xm, y + 2, true); ctx.strokeStyle = C.acc; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(xm - 5, y - 8); ctx.lineTo(xm + 5, y + 2); ctx.moveTo(xm - 5, y + 2); ctx.lineTo(xm + 5, y - 8); ctx.stroke(); }
      else arrow(x0, y - 8, x1, y + 6);
      D.text(ctx, lab, (x0 + x1) / 2, y - 10, { size: 9.5, align: 'center', color: e.lost ? C.acc : col });
    } else if (e.kind === 'exec') { ctx.beginPath(); ctx.arc(X.other, y, 3.5, 0, 7); ctx.fill(); D.text(ctx, `${e.proc} runs → ${e.result}`, X.other + 8, y + 4, { size: 9.5, color: col }); }
    else if (e.kind === 'duplicate') { ctx.strokeStyle = col; ctx.beginPath(); ctx.arc(X.other, y, 3.5, 0, 7); ctx.stroke(); D.text(ctx, 'duplicate: resend', X.other + 8, y + 4, { size: 9.5, color: col }); }
    else if (e.kind === 'timeout') { D.rule(ctx, X.own - 6, y, X.own + 6, y, col); D.text(ctx, `timeout at ${Math.round(e.t)} µs`, X.own - 10, y + 4, { size: 9.5, align: 'right', color: hot ? C.acc : C.mut }); }
    else if (e.kind === 'failed') D.text(ctx, `call failed: −110`, X.own + 10, y + 4, { size: 9.5, color: C.acc });
  }
  if (k === 0) D.text(ctx, 'step forward: each event is a system call, a message, or what a server does', X.guest, top + 10, { color: C.mut });
  // counters
  const cx = 490; D.rule(ctx, cx - 12, 40, cx - 12, h - 10, C.hair);
  const line = (y, a, v, hot) => { D.text(ctx, a, cx, y, { color: C.mut }); D.text(ctx, String(v), w - 12, y, { align: 'right', mono: true, bold: true, color: hot ? C.acc : C.ink }); };
  D.label(ctx, 'guest', cx, 54);
  line(72, 'machine steps', snap.steps); line(88, 'crossings', snap.crossings); line(104, 'bytes copied', snap.copied);
  D.label(ctx, 'link', cx, 130);
  line(148, 'messages', snap.messages); line(164, 'lost', snap.lost, snap.lost > 0); line(180, 'calls sent', snap.roundTrips, last && last.kind === 'msg'); line(196, 'bytes on the link', snap.bytes); line(212, 'clock (µs)', Math.round(snap.clock));
  D.label(ctx, `console of ${S.node}`, cx, 240);
  const out = S.out.slice(0, snap.out), lines = out.split('\n');
  lines.slice(-6).forEach((l, i) => D.text(ctx, l.slice(0, 22), cx, 258 + i * 13, { mono: true, size: 9.5 }));
  if (q.program === 'journal') { D.label(ctx, 'lines in journal.txt', cx, 352); D.text(ctx, String(snap.lines), cx, 372, { mono: true, bold: true, size: 14, color: snap.lines > 20 ? C.acc : C.ink }); }
  if (k === E.length) D.text(ctx, `done: ${S.p.machine.status}`, cx, h - 16, { bold: true });
};
