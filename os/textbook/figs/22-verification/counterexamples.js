// Figure 22.3 — the two shortest counterexamples lib/verify22.js finds: priority with weights 100 and 200 (k = 8), and
// round-robin with one process on the buggy kernel. One column per state; each queue entry shows its process and wait.
const S = require('../_svg.js');
const P = require('book:lib/programs-22'), V = require('book:lib/verify22');
function traces() {
  const a = V.check(V.scheduler({ weights: [100, 200], policy: P.priority, k: 8 }));
  const b = V.check(V.scheduler({ weights: [100], policy: P.rr, k: 8, wakeBug: true }));
  return { starve: a, dupe: b };
}
module.exports = () => {
  const { starve, dupe } = traces(), k = 8;
  let b = S.text(12, 16, `priority, weights 100 and 200: ${starve.why}`, 'lbl mut');
  const col = (x, y, s, i, hot) => {
    let g = S.text(x + 25, y - 6, i, 'mut', 'middle');
    s.q.forEach((p, j) => { const w = s.wait[p - 1], red = hot(p, j, s); g += S.rect(x, y + j * 24, 50, 22, red ? 'f-sel acc' : 'f-fill2', red ? 'stroke-width="1"' : ''); g += S.text(x + 6, y + j * 24 + 15, p, red ? 'acc b' : 'b') + S.text(x + 44, y + j * 24 + 15, `w ${w}`, red ? 'acc' : 'mut', 'end'); });
    return g;
  };
  starve.trace.forEach((t, i) => { b += col(12 + i * 66, 40, t.s, i, (p, j, s) => p === 1 && s.wait[0] > k); });
  b += S.text(12, 104, 'state 0 is the start; every step is "run 2; requeue": process 2 has the larger weight, and the workload never blocks it', 'mut');
  b += S.text(12, 140, `round-robin, one process, the buggy kernel: ${dupe.why}`, 'lbl mut');
  dupe.trace.forEach((t, i) => {
    const x = 12 + i * 220, dup = t.s.q.length > 1;
    b += col(x, 164, t.s, i, () => dup);
    b += S.text(x + 58, 179, t.label, i ? 'b' : 'mut');
    b += S.text(x + 58, 195, `blocked {${t.s.blocked.map((v, j) => (v ? j + 1 : 0)).filter(Boolean).join(', ')}}, timer ${t.s.timer[0] ? 'armed' : 'off'}`, dup ? 'acc' : 'mut');
  });
  return S.svg(680, 222, b);
};
module.exports.traces = traces;
if (require.main === module) process.stdout.write(module.exports());
