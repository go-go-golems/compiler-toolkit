// Figure 14.2 — hot code loading in OS-8: three generations of a client program loaded at ticks 0, 60 and 120, and
// the processes that run them. Drawn from the kernel's tick log of the run (lib/liveupdate14.js, hotLoading).
const S = require('../_svg.js');
const { hotLoading } = require('book:lib/liveupdate14');
module.exports = () => {
  const k = hotLoading(), end = k.tick;
  const X0 = 110, W = 480, X = (t) => X0 + (t / end) * W;
  const rows = [['P', 'P · generation 1'], ['Q', 'Q · generation 2'], ['R', 'R · generation 3'], ['meter', 'meter (serves all)']];
  let b = S.text(X0, 16, 'processes and the generation each runs, by tick', 'lbl mut');
  rows.forEach(([name, label], i) => {
    const y = 34 + i * 30, p = k.byName(name);
    b += S.text(16, y + 13, label, name === 'meter' ? 'mut' : '');
    b += S.line(X0, y + 9, X0 + W, y + 9, 'hair', 1);
    // runs of consecutive steps, drawn as bars
    const ts = k.ticks.filter((t) => t.proc === name).map((t) => t.tick);
    let s = null, prev = null;
    const flush = () => { if (s !== null) b += S.rect(X(s), y + 3, Math.max(1, X(prev + 1) - X(s)), 12, name === 'meter' ? 'f-fill2' : 'f-mut', 'stroke-width="0"'); };
    for (const t of ts) { if (prev === null || t > prev + 1) { flush(); s = t; } prev = t; }
    flush();
    if (p.status === 'killed') b += S.line(X(p.killed), y, X(p.killed), y + 18, 'acc', 2) + S.text(X(p.killed) + 5, y + 13, `killed at tick ${p.killed}: generation 3 loaded`, 'acc');
    else if (p.ended) b += S.text(X(p.ended) + 5, y + 13, `ends ${p.ended}`, 'mut');
  });
  const yb = 34 + rows.length * 30;
  k.loads.forEach((l, i) => { const y = yb + 14 + (k.loads.length - 1 - i) * 15; b += S.line(X(l.tick), 24, X(l.tick), y - 4, 'mut dash', 1) + S.text(X(l.tick) + 4, y, `load generation ${l.gen}, launch ${['P', 'Q', 'R'][i]}`, 'mut'); });
  const ya = yb + 14 + k.loads.length * 15 + 6;
  for (const t of [0, 100, 200, 300, 400]) b += S.text(X(t), ya, t, 'mut', 'middle');
  b += S.text(X0 + W, ya, 'tick', 'mut', 'end');
  return S.svg(680, ya + 10, b);
};
