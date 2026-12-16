// Figure 9.4 — the same k slow streams read readiness-style (poll, then read) and completion-style (submit every
// read, then wait for completions), measured on OS-4 with lib/fs9.js. Left: the crossings of each program for k = 4
// streams arriving one per tick, placed at the tick they happen. Right: crossings against k for two arrival
// patterns: one stream per tick (spread) and all at once (burst).
const S = require('../_svg.js');
const P = require('book:lib/programs-09');
const trace = (style, k, pattern) => { const ev = []; const kk = P.bootIO(style, k, pattern, { probe: (p, K, e) => { if (e && e.crossing) ev.push({ t: K.files.time, name: e.crossing.name, block: !!e.suspend }); } }); const r = kk.run(); return { ev, r }; };
const KS = [1, 2, 4, 8, 12, 16];
const measure = () => Object.fromEntries(['poll', 'uring'].flatMap((s) => ['spread', 'burst'].map((pt) => [`${s}-${pt}`, KS.map((k) => P.bootIO(s, k, pt).run().counters.crossings)])));
module.exports = () => {
  let b = S.text(16, 18, 'k = 4 streams, one arriving per tick', 'lbl mut');
  const X = (t) => 112 + t * 58;
  for (let t = 0; t <= 4; t++) b += S.line(X(t), 30, X(t), 150, 'hair', 1) + S.text(X(t), 164, `tick ${t}`, 'mut', 'middle', 'font-size="10"');
  [['poll', 'readiness'], ['uring', 'completion']].forEach(([style, label], row) => {
    const { ev, r } = trace(style, 4, 'spread'), y0 = 50 + row * 62;
    b += S.text(16, y0 + 4, label, 'b');
    b += S.text(16, y0 + 18, `${r.counters.crossings} crossings`, style === 'uring' ? 'acc' : 'mut', 'start', 'font-size="10"');
    const perTick = {};
    for (const e of ev) { const i = (perTick[e.t] = (perTick[e.t] || 0) + 1) - 1; const x = X(e.t) + 4 + (i % 2) * 26, y = y0 - 8 + Math.floor(i / 2) * 18; b += S.rect(x, y, 24, 14, e.block ? 'f-fill2' : 'f-paper', 'stroke="currentColor" stroke-width="0.6"') + S.text(x + 12, y + 10, e.name, style === 'uring' ? 'acc' : '', 'middle', 'font-size="8.5"'); }
  });
  b += S.text(16, 186, 'grey: the call blocks until the next tick; every count includes the kernel’s call of _start', 'mut', 'start', 'font-size="10"');
  // right: crossings against k
  const M = measure(), x0 = 420, y0 = 30, w = 220, h = 140, Xk = (k) => x0 + (k / 16) * w, Y = (v) => y0 + h - (v / 36) * h;
  b += S.text(x0 - 30, 18, 'crossings against k', 'lbl mut');
  for (const v of [0, 18, 36]) b += S.line(x0, Y(v), x0 + w, Y(v), 'hair', 1) + S.text(x0 - 6, Y(v) + 4, v, 'mut', 'end');
  for (const k of [1, 8, 16]) b += S.text(Xk(k), y0 + h + 14, k, 'mut', 'middle');
  const lines = [['poll-spread', 'ink', 'poll, spread: 2k + 1'], ['uring-spread', 'acc', 'completion, spread: k + 2'], ['poll-burst', 'mut dash', 'poll, burst: k + 2'], ['uring-burst', 'acc dash', 'completion, burst: 3']];
  lines.forEach(([key, cls, label], i) => {
    b += `<polyline points="${KS.map((k, j) => `${S.r(Xk(k))},${S.r(Y(M[key][j]))}`).join(' ')}" fill="none" class="${cls}" stroke-width="1.4"/>`;
    b += S.line(x0, 196 + i * 13, x0 + 18, 196 + i * 13, cls, 1.4) + S.text(x0 + 24, 200 + i * 13, label, cls.includes('acc') ? 'acc' : 'mut', 'start', 'font-size="10"');
  });
  return S.svg(680, 250, b);
};
module.exports.measure = measure; module.exports.trace = trace;
if (require.main === module) process.stdout.write(module.exports());
