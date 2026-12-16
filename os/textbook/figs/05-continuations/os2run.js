// Figure 5.2 — the mix of upper, ticker and dozer under OS-2 (policy fibers) and under the same kernel without
// continuations (policy blocking): one lane per process against the clock, from lib/os2.js's schedule and log.
const S = require('../_svg.js');
const P = require('book:lib/programs'), P5 = require('book:lib/programs-05'), { os2 } = require('book:lib/os2');
const MIX = [{ name: 'upper', src: P.upper }, { name: 'ticker', src: P5.ticker('a', 5) }, { name: 'dozer', src: P5.dozer('z', 150, 3) }];
const INPUT = [[200, 'h'], [400, 'i'], [600, '!']];
const run = (policy) => os2(MIX, { input: INPUT, policy });
module.exports = () => {
  const runs = [['fibers', 'OS-2: a wait gives the processor away'], ['blocking', 'without continuations: a wait holds the processor']].map(([p, t]) => [p, t, run(p)]);
  const T = Math.max(...runs.map(([, , r]) => r.counters.clock));
  const x0 = 80, W = 570, X = (t) => x0 + (t / T) * W;
  let b = '', y0 = 22;
  for (const [policy, title, r] of runs) {
    b += S.text(x0, y0, `${title}: ${r.counters.clock.toLocaleString('en-US')} ticks, console ${JSON.stringify(r.output)}`, 'b');
    for (const [t] of INPUT) b += S.line(X(t), y0 + 8, X(t), y0 + 18, 'acc', 2);
    r.procs.forEach((p, i) => {
      const y = y0 + 34 + i * 26;
      b += S.text(16, y + 4, p.name, '', 'start', S.mono);
      const start = r.log.find((e) => e.kind === 'run' && e.pid === p.pid).clock;
      b += S.line(X(start), y, X(p.end), y, 'mut', 1);                      // alive: runs, waits or is ready
    });
    // running bars: replay the schedule against the clock, inserting the jumps the log records
    const jumps = r.log.filter((e) => e.kind === 'idle' || e.kind === 'busy').map((e) => ({ at: e.clock, to: e.kind === 'idle' ? +e.text.match(/to (\d+)/)[1] : e.until, kind: e.kind, pid: e.pid }));
    // the clock moves one tick per step, and jumps at the idle and busy events of the log
    const jumpAt = new Map(); for (const j of jumps) jumpAt.set(j.at, (jumpAt.get(j.at) || []).concat(j));
    const steps = [];                                                       // [tick, pid] of every step
    for (let clock = 0, si = 0; si < r.sched.length; si++) {
      for (const j of jumpAt.get(clock) || []) if (!j.done) {
        j.done = true;
        if (j.kind === 'busy') { const i = r.procs.findIndex((p) => p.pid === j.pid), y = y0 + 34 + i * 26; b += S.rect(X(clock), y - 6, X(j.to) - X(clock), 12, 'f-acc', 'stroke="none"'); }
        clock = j.to;
      }
      steps.push([clock, r.sched[si]]); clock++;
    }
    for (let i = 0; i < steps.length;) {
      let e = i; while (e < steps.length && steps[e][1] === steps[i][1] && steps[e][0] === steps[i][0] + (e - i)) e++;
      const pi = r.procs.findIndex((p) => p.pid === steps[i][1]), y = y0 + 34 + pi * 26;
      b += S.rect(X(steps[i][0]), y - 6, Math.max(1, X(steps[e - 1][0] + 1) - X(steps[i][0])), 12, 'f-ink', 'stroke="none"');
      i = e;
    }
    y0 += 34 + r.procs.length * 26 + 22;
  }
  b += S.line(x0, y0 - 18, x0 + W, y0 - 18, 'ink', 1);
  for (const t of [0, 200, 400, 600, 800, 1000, T]) b += S.line(X(t), y0 - 18, X(t), y0 - 14, 'ink', 1) + S.text(X(t), y0 - 2, t.toLocaleString('en-US'), 'mut', 'middle');
  b += S.text(x0 + W, y0 + 14, 'ticks; red marks at the top of each panel: input arrives', 'mut', 'end');
  return S.svg(680, y0 + 22, b);
};
module.exports.run = run; module.exports.MIX = MIX; module.exports.INPUT = INPUT;
if (require.main === module) process.stdout.write(module.exports());
