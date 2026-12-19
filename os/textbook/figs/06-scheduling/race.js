// Figure 6.3 — the workload of §6.4 (top) and five policies on it (below): which process runs at every step on OS-3
// with a 50-step quantum, and the mean turnaround and response time of each run (lib/sched-06.js).
const S = require('../_svg.js');
const X6 = require('book:lib/sched-06');
const fmt = (x) => Math.round(x).toLocaleString('en-US');
module.exports = () => {
  const runs = X6.POLICIES.map((p) => ({ p, r: X6.race(p) }));
  const T = Math.max(...runs.map((x) => x.r.now)), x0 = 84, w = 416, X = (t) => x0 + (t / T) * w;
  const names = X6.WORKLOAD.map((p) => p.name), rowH = 11;
  let b = S.text(16, 16, 'the workload', 'lbl mut');
  // workload: arrival, demand when alone, weight; C sleeps 200 steps before each of its 6 requests
  X6.WORKLOAD.forEach((p, j) => {
    const y = 26 + j * 16;
    b += S.text(16, y + 10, p.name, 'b') + S.text(30, y + 10, `weight ${p.weight}`, 'mut', 'start', 'font-size="9.5"');
    b += S.line(X(p.arrive), y - 1, X(p.arrive), y + 13, 'ink', 1.4);
    if (p.kind === 'job') { b += S.rect(X(p.arrive), y + 1, X(p.arrive + p.need) - X(p.arrive), 10, 'f-fill2'); b += S.text(X(p.arrive + p.need) + 6, y + 10, `${fmt(p.need)} steps of work${p.arrive ? `, arrives at ${p.arrive}` : ''}`, 'mut', 'start', 'font-size="9.5"'); }
    else { for (let k = 0, t = 9; k < p.requests; k++) { t += p.nap; b += S.rect(X(t), y + 1, Math.max(2, X(t + 19) - X(t)), 10, 'f-acc', 'stroke="none"'); t += 19; } b += S.text(X(1400), y + 10, `${p.requests} requests: sleep ${p.nap}, answer in about 20 steps`, 'mut', 'start', 'font-size="9.5"'); }
  });
  b += S.text(516, 98, 'means: turnaround · response', 'lbl mut');
  let y0 = 112;
  for (const { p, r } of runs) {
    b += S.line(16, y0 - 6, 664, y0 - 6, 'hair', 1);
    b += S.text(16, y0 + 10, X6.NAMES[p], 'b');
    names.forEach((n, j) => {
      const y = y0 + 16 + j * rowH, pid = j + 1;
      b += S.text(x0 - 8, y + 8, n, 'mut', 'end', 'font-size="9"');
      for (const s of r.slices.filter((s) => s.pid === pid)) b += S.rect(X(s.start), y, Math.max(0.8, X(s.end) - X(s.start)), rowH - 2, n === 'C' ? 'f-acc' : 'f-ink', 'stroke="none"');
      const pr = r.procs[j]; if (pr.finish !== null) b += S.line(X(pr.finish), y - 1, X(pr.finish), y + rowH - 1, 'mut', 1);
    });
    b += S.text(516, y0 + 30, `${fmt(r.m.meanTurnaround)} · ${r.m.meanResponse.toFixed(1)}`, '', 'start', S.mono);
    b += S.text(516, y0 + 46, `C waits ${r.m.response.C.toFixed(1)} on average`, 'acc', 'start', 'font-size="9.5"');
    y0 += 16 + names.length * rowH + 14;
  }
  for (const t of [0, 500, 1000, 1500, 2000, T]) b += S.line(X(t), y0 - 4, X(t), y0 + 2, 'mut', 1) + S.text(X(t), y0 + 14, t, 'mut', t === 0 ? 'start' : 'middle', 'font-size="9.5"');
  b += S.text(x0 + w / 2, y0 + 28, 'time, in steps', 'mut', 'middle');
  return S.svg(680, y0 + 36, b);
};
if (require.main === module) process.stdout.write(module.exports());
