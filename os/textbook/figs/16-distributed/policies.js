// Figure 16.5 — wc started on alpha and moved to beta at step 1,000 (memory changed), under the two policies of
// §16.7: which node the process runs on, every message on the link, and the MIGRATE call, against the link's clock.
const S = require('../_svg.js');
const F = require('./_lib.js');
const N = require('book:lib/net16'), P = require('book:lib/programs-16');
const runPolicy = (policy) => { const w = N.world(), p = w.alpha.spawn(P.wc()); const q = w.run(p, { migrate: { at: 1000, to: 'beta', policy, memory: 'changed' } }); return { w, q, log: w.net.log, stats: w.net.stats() }; };
module.exports = () => {
  const runs = ['home', 'transfer'].map((policy) => ({ policy, ...runPolicy(policy) }));
  const tMax = Math.max(...runs.map((r) => r.stats.time)), G = { x: 64, w: 590 }, X = (t) => G.x + (t / tMax) * G.w;
  let b = '', y = 12;
  for (const r of runs) {
    const mg = r.log.find((e) => e.kind === 'migrate');
    b += S.text(16, y + 10, `policy ${r.policy}`, 'b');
    b += S.text(G.x + G.w, y + 10, `${r.stats.roundTrips} round trips, ${F.fmt(r.stats.time)} µs`, 'mut', 'end');
    const row = { alpha: y + 34, beta: y + 92 };
    for (const [k, ry] of Object.entries(row)) b += S.text(16, ry + 4, k, 'mut') + S.line(G.x, ry, G.x + G.w, ry, 'hair', 1);
    b += S.text(16, (row.alpha + row.beta) / 2 + 4, 'link', 'lbl mut');
    // where the process is: a band beside its node's line
    b += S.rect(X(0), row.alpha - 10, X(mg.t) - X(0), 6, 'f-ink', 'stroke-width="0"');
    b += S.rect(X(mg.t1), row.beta + 4, X(r.stats.time) - X(mg.t1), 6, 'f-ink', 'stroke-width="0"');
    // every message: a line from its sender's row at the time it was sent to its receiver's row when it arrived
    for (const e of r.log.filter((e) => e.kind === 'msg')) {
      const inMig = e.t0 >= mg.t && e.t1 <= mg.t1;
      const file = ['OPEN', 'READ', 'WRITE', 'CLOSE'].includes(e.proc);
      b += S.line(X(e.t0), row[e.from], X(e.t1), row[e.to], inMig ? 'acc' : file ? 'mut dash' : 'ink', inMig ? 1.6 : 0.9);
    }
    b += S.text(X(mg.t1) + 4, row.beta + 24, `MIGRATE at step ${mg.step}: ${mg.bytes} bytes`, 'acc');
    y += 128;
  }
  y += 4;
  for (const t of [0, 10000, 20000, 30000]) b += S.line(X(t), y - 14, X(t), y - 8, 'mut', 1) + S.text(X(t), y + 4, `${t / 1000} ms`, 'mut', 'middle');
  y += 22;
  b += S.line(G.x, y - 4, G.x + 22, y - 4, 'mut dash', 1) + S.text(G.x + 26, y, 'messages of file calls (OPEN, READ, CLOSE)', 'mut');
  b += S.line(G.x + 290, y - 4, G.x + 312, y - 4, 'ink', 1) + S.text(G.x + 316, y, 'forwarded system calls (SYS) and console output', '');
  return S.svg(680, y + 8, b);
};
module.exports.runPolicy = runPolicy;
if (require.main === module) process.stdout.write(module.exports());
