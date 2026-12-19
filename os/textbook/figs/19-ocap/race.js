// Figure 19.5 — the race that distributed garbage collection must survive. Two users on K1 get the same shared object
// from K2; user1 finishes and K1 drops its import while K2's answer to user2, carrying the same export position, is
// already on the link. Left: counted drops (OS-10's default). Right: a naive drop that deletes the export at once.
// Every message from the network log of real runs, latency 4, user2 starting at t = 13.
const S = require('../_svg.js');
const { race } = require('book:lib/os10');
const { seq } = require('./_seq.js'), { short } = require('./_label.js');
const NAMES = { 1: 'get', 2: 'read' };
module.exports = () => {
  let b = '';
  const H = 330, tmax = 32;
  for (const [i, gc] of [[0, 'counted'], [1, 'naive']]) {
    const r = race({ gc });
    const log = r.net.log.filter((e) => e.msg.op !== 'finish' && e.at <= tmax);
    const x = 24 + i * 340;
    const late = (e) => e.sent >= 21 && e.sent <= 25 && (e.msg.op === 'deliver' || e.msg.op === 'resolve');
    const s = seq({ x, y: 8, w: 316, h: H, log, lanes: ['K1', 'K2'], at: [104, 194], tmax, ticks: 4,
      laneNames: { K1: 'K1: users', K2: 'K2: shared' }, title: gc === 'counted' ? 'counted drop (OS-10)' : 'naive drop',
      hot: (e) => late(e) && gc === 'naive', label: (e) => short(e, NAMES), place: () => 'from' });
    b += s.svg;
    // the export entry e1 on K2, replayed from the log: +1 per answer that carries it, −wire per drop that arrives
    const ev = [];
    for (const e of r.net.log) {
      if (e.msg.op === 'resolve' && e.msg.value && e.msg.value.import === 1) ev.push({ t: e.sent, d: +1 });
      if (e.msg.op === 'drop' && e.at <= tmax) ev.push({ t: e.at, d: gc === 'naive' ? 'del' : -e.msg.wire[0] });
    }
    ev.sort((a, c) => a.t - c.t);
    let n = 0; const cx = s.X.K2 + 66;
    b += S.text(cx, s.T(0) - 2, 'e1 on K2', 'mut', 'start', 'font-size="9.5"');
    for (const v of ev) {
      n = v.d === 'del' ? 0 : n + v.d;
      const gone = v.d === 'del' || n === 0;
      b += S.text(cx, s.T(v.t) + 3.5, gone ? 'deleted' : `sent ${n}×`, gone && gc === 'naive' ? 'acc' : 'mut', 'start', 'font-size="9.5"');
    }
    const u1 = r.u1, u2 = r.u2;
    b += S.text(x + 150, H + 24, `user1 prints ${u1.output} · user2 prints ${u2.output}${u2.output === '!' ? ' (its read broke: -9, EBADF)' : ''}`, u2.output === '!' ? 'acc' : 'mut', 'middle');
  }
  return S.svg(680, H + 34, b);
};
if (require.main === module) process.stdout.write(module.exports());
