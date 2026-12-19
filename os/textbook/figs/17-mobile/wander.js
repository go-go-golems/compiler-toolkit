// Figure 17.3 — the wanderer (lib/programs-17.js) starts on alpha reading from a producer on beta and moves to beta
// after five values; under linear and alias ends, where it runs and every message, against the link's clock.
const S = require('../_svg.js');
const F = require('./_lib.js');
const SC = require('book:lib/scenarios-17');
module.exports = () => {
  const runs = ['linear', 'alias'].map((ends) => ({ ends, os: SC.wander({ ends }) }));
  const tMax = Math.max(...runs.map((r) => r.os.clock)), G = { x: 64, w: 590 }, X = (t) => G.x + (t / tMax) * G.w;
  let b = '', y = 12;
  for (const { ends, os } of runs) {
    const log = os.log, mv = log.find((e) => e.kind === 'move'), arr = log.find((e) => e.kind === 'arrive'), end = log.find((e) => e.kind === 'end' && e.pid === 2);
    b += S.text(16, y + 10, `ends: ${ends}`, 'b');
    b += S.text(G.x + G.w, y + 10, `${os.counters.messages} messages, ${F.fmt(os.clock)} µs`, 'mut', 'end');
    const row = { alpha: y + 34, beta: y + 92 };
    for (const [k, ry] of Object.entries(row)) b += S.text(16, ry + 4, k, 'mut') + S.line(G.x, ry, G.x + G.w, ry, 'hair', 1);
    b += S.rect(X(0), row.alpha - 10, X(mv.t) - X(0), 6, 'f-ink', 'stroke-width="0"');
    b += S.rect(X(arr.t), row.beta + 4, Math.max(2, X(end.t) - X(arr.t)), 6, 'f-ink', 'stroke-width="0"');
    for (const e of log.filter((e) => e.kind === 'msg')) b += S.line(X(e.t0), row[e.from], X(e.t1), row[e.to], e.type === 'MOVE' ? 'acc' : e.type === 'ACK' ? 'mut' : 'ink', e.type === 'MOVE' ? 1.6 : 0.9);
    const after = log.slice(log.indexOf(mv)).filter((e) => e.kind === 'msg').length;
    b += S.text(X(arr.t) + 4, row.beta + 24, `MOVE, ${mv.bytes + 1} bytes; ${after} messages from the move on`, 'acc');
    y += 128;
  }
  y += 4;
  for (const t of [0, 2000, 4000, 6000, 8000, 10000]) if (t <= tMax) b += S.line(X(t), y - 14, X(t), y - 8, 'mut', 1) + S.text(X(t), y + 4, `${t / 1000} ms`, 'mut', 'middle');
  y += 22;
  b += S.line(G.x, y - 4, G.x + 22, y - 4, 'ink', 1) + S.text(G.x + 26, y, 'values and requests', 'mut');
  b += S.line(G.x + 160, y - 4, G.x + 182, y - 4, 'mut', 1) + S.text(G.x + 186, y, 'acknowledgements', 'mut');
  b += S.line(G.x + 320, y - 4, G.x + 342, y - 4, 'acc', 1.6) + S.text(G.x + 346, y, 'the move', 'mut');
  return S.svg(680, y + 8, b);
};
if (require.main === module) process.stdout.write(module.exports());
