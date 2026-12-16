// Figure 4.5 — the run of parent under lib/proc4.js: one lane per process against the kernel's clock (steps executed
// by all processes). Bars are the steps each process executed (from the kernel's schedule), thin lines its lifetime
// from spawn to collection (from the kernel's log), red the parent's calls of wait.
const S = require('../_svg.js');
const P4 = require('book:lib/programs-04'), { Proc4 } = require('book:lib/proc4');
module.exports = () => {
  const r = new Proc4({ programs: P4 }).run('parent'), T = r.sched.length, pids = r.table.map((p) => p.pid);
  const x0 = 110, W = 520, X = (t) => x0 + (t / T) * W, lane = (pid) => 40 + (pid - 1) * 46;
  let b = S.text(x0, 16, `parent under lib/proc4.js: ${T} steps`, 'lbl mut');
  for (const p of r.table) {
    const y = lane(p.pid);
    b += S.text(16, y + 4, `pid ${p.pid} ${p.name}`, 'b');
    const born = r.log.find((e) => e.kind === 'spawn' && e.text.includes(`spawns pid ${p.pid} `)).clock;
    const gone = (r.log.find((e) => (e.kind === 'reap' && e.text.includes(`collects pid ${p.pid}:`)) || (e.kind === 'exit' && e.pid === p.pid && e.text.includes('kernel collects'))) || { clock: T }).clock;
    b += S.line(X(born), y, X(gone), y, 'mut', 1);
    // runs of consecutive steps
    for (let t = 0; t < T;) { if (r.sched[t] !== p.pid) { t++; continue; } let e = t; while (e < T && r.sched[e] === p.pid) e++; b += S.rect(X(t), y - 7, Math.max(1, X(e) - X(t)), 14, 'f-ink', 'stroke="none"'); t = e; }
  }
  // the parent's waits: from the call to the collection
  const waits = r.log.filter((e) => e.kind === 'wait'), reaps = r.log.filter((e) => e.kind === 'reap');
  waits.forEach((w, i) => {
    const y = lane(1), t1 = reaps[i].clock;
    b += S.line(X(w.clock), y, X(t1), y, 'acc', 2.4);
    const child = +w.text.match(/for pid (\d+)/)[1];
    b += S.line(X(w.clock), y + 9, X(w.clock), lane(child) - 9, 'acc dot', 1);
    b += S.text(X(w.clock) + 3, y - 12, `wait(${child})`, 'acc');
  });
  r.log.filter((e) => e.kind === 'spawn' && e.pid > 1).forEach((e, i) => { b += S.line(X(e.clock), lane(1) + 8, X(e.clock), lane(1) + 12, 'ink', 1) + S.text(X(e.clock) + i * 56, lane(1) + 24, `spawn → ${e.text.match(/spawns pid (\d+)/)[1]}`, 'mut', 'start', 'font-size="10"'); });
  for (const e of r.log.filter((e) => e.kind === 'exit' && e.pid > 1)) b += S.text(X(e.clock), lane(e.pid) - 12, `exit ${e.text.match(/status (\d+)/)[1]}`, 'mut', 'end', 'font-size="10"');
  const yb = lane(pids.length) + 30;
  b += S.line(x0, yb, x0 + W, yb, 'ink', 1);
  for (const t of [0, 50, 100, 150, T]) b += S.line(X(t), yb, X(t), yb + 4, 'ink', 1) + S.text(X(t), yb + 16, t, 'mut', 'middle');
  b += S.text(x0 + W, yb + 30, 'clock: steps executed by all processes', 'mut', 'end');
  return S.svg(680, yb + 38, b);
};
if (require.main === module) process.stdout.write(module.exports());
