// Figure 20.2 — a crash and a restart of the office run, against wall time. Each row is one run: a tick for every
// character as it reaches the screen, the checkpoints (every 10 ticks), the crash at wall time 28 (red cross), five
// ticks of downtime, and the screen at the end. Red characters are printed twice.
const S = require('../_svg.js');
const { office, crashAndRestart } = require('book:lib/os11');
module.exports = () => {
  const base = office({ every: 10 }).run();
  const runs = [
    { title: 'no crash', w: base, screen: base.screen.join(''), at: base.screenAt },
    ...['direct', 'commit'].map((output) => { const r = crashAndRestart({ crash: 28, downtime: 5, every: 10, output }); return { title: output === 'direct' ? 'output straight to the screen' : 'output held until its checkpoint commits', r, screen: r.screen, at: r.world.screenAt, output }; }),
  ];
  const X = (t) => 24 + (t / 190) * 640;
  let b = '', y = 18;
  for (const run of runs) {
    b += S.text(24, y, run.title, 'lbl mut');
    const ay = y + 22;
    b += S.line(X(0), ay, X(190), ay, 'mut', 1);
    for (let t = 0; t <= 180; t += 20) b += S.line(X(t), ay, X(t), ay + 4, 'mut', 1) + S.text(X(t), ay + 15, t, 'mut', 'middle', 'font-size="9"');
    // checkpoints, in wall time
    const cps = run.r ? [...run.r.old.trace.filter((x) => x.checkpoint && x.tick >= 0).map((x) => x.tick), ...run.r.world.trace.filter((x) => x.checkpoint).map((x) => x.tick - run.r.at.tick + 33)] : base.trace.filter((x) => x.checkpoint && x.tick >= 0).map((x) => x.tick);
    for (const t of cps) b += S.rect(X(t) - 1.5, ay - 13, 3, 9, 'f-mut', 'stroke="none"');
    // duplicates: characters after the crash that the screen already showed
    let dup = new Set();
    if (run.output === 'direct') { const n = run.r.before.screen.length, m = base.screenAt.filter((t) => t <= run.r.at.tick - 1).length; for (let i = n; i < n + (n - m); i++) dup.add(i); }
    run.at.forEach((t, i) => { b += S.line(X(t), ay - 3, X(t), ay - 11, dup.has(i) ? 'acc' : 'ink', dup.has(i) ? 1.6 : 1); });
    if (run.r) {
      b += S.text(X(28), ay + 2, '×', 'acc', 'middle', 'font-size="16"');
      b += S.rect(X(28), ay - 4, X(33) - X(28), 8, 'f-sel', 'stroke="none"');
      b += S.text(X(190), y, `crash at wall time 28, 5 ticks down, restart from the checkpoint of tick ${run.r.at.tick - 1}`, 'mut', 'end', 'font-size="9.5"');
    }
    // the screen at the end
    const chars = [...run.screen];
    chars.forEach((c, i) => { b += S.text(X(0) + i * 7.2 + 3.6, ay + 34, c, dup.has(i) ? 'acc b' : '', 'middle', S.mono + ' font-size="11"'); });
    b += S.text(X(190), ay + 34, run.screen === base.screen.join('') ? 'the same as without the crash' : `${chars.length - base.screen.length} characters too many`, run.screen === base.screen.join('') ? 'mut' : 'acc', 'end', 'font-size="10"');
    y = ay + 58;
  }
  return S.svg(680, y - 8, b);
};
if (require.main === module) process.stdout.write(module.exports());
