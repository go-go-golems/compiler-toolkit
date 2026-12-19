// Figure 20.4 — what the checkpoint interval costs, measured on the office run of OS-11 for intervals of 2 to 40
// ticks. Left: bytes copied out of the processes' linear memories into the store over the whole run, writing every
// block at every checkpoint (full) or only the blocks that changed (incremental); logarithmic scale. Right: the steps
// a crash throws away, averaged over a crash after every tick of the run, against the line s(I − 1)/2.
const S = require('../_svg.js');
const { office } = require('book:lib/os11');
const IS = [2, 5, 10, 20, 40];
function lostCurve(w) {
  const ticks = w.trace.filter((x) => 'screen' in x), cps = w.trace.filter((x) => x.checkpoint);
  return ticks.map((x) => x.steps - cps.filter((c) => c.tick <= x.tick).pop().steps);
}
function measure() {
  const base = office({ every: 0 }).run(), total = base.procs().reduce((s, p) => s + p.machine.counters.steps, 0), rate = total / base.tick;
  return { rate, ticks: base.tick, total, rows: IS.map((I) => {
    const inc = office({ every: I }).run(), full = office({ every: I, incremental: false }).run(), lost = lostCurve(inc);
    return { I, commits: inc.nodes.A.store.commits().length, inc: inc.nodes.A.store.copied, full: full.nodes.A.store.copied, disk: inc.nodes.A.store.bytes, lost: lost.reduce((a, b) => a + b, 0) / lost.length };
  }) };
}
module.exports = () => {
  const M = measure(); let b = '';
  const XI = (P, I) => P.x + (I / 40) * P.w;
  // left: bytes copied, log scale
  const L = { x: 70, y: 30, w: 240, h: 150 }, lo = 3, hi = 7.3, YL = (v) => L.y + L.h - ((Math.log10(v) - lo) / (hi - lo)) * L.h;
  b += S.text(L.x - 50, L.y - 14, 'bytes copied into the store, whole run', 'lbl mut');
  for (const e of [3, 4, 5, 6, 7]) b += S.line(L.x - 4, YL(10 ** e), L.x + L.w, YL(10 ** e), 'hair', 1) + S.text(L.x - 8, YL(10 ** e) + 4, ['1 KB', '10 KB', '100 KB', '1 MB', '10 MB'][e - 3], 'mut', 'end', 'font-size="9.5"');
  for (const I of [0, 10, 20, 30, 40]) b += S.text(XI(L, I), L.y + L.h + 16, I, 'mut', 'middle');
  b += S.text(L.x + L.w, L.y + L.h + 32, 'checkpoint interval I, ticks', 'mut', 'end');
  const poly = (P, Y, k, cls) => `<polyline points="${M.rows.map((r) => `${S.r(XI(P, r.I))},${S.r(Y(r[k]))}`).join(' ')}" fill="none" class="${cls}" stroke-width="1"/>`;
  b += poly(L, YL, 'full', 'ink') + poly(L, YL, 'inc', 'acc');
  for (const r of M.rows) b += `<circle cx="${S.r(XI(L, r.I))}" cy="${S.r(YL(r.full))}" r="2.6" class="f-ink"/><circle cx="${S.r(XI(L, r.I))}" cy="${S.r(YL(r.inc))}" r="2.6" class="f-acc"/>`;
  b += S.text(XI(L, 9), YL(M.rows[0].full) + 2, 'full: every block, every checkpoint', '', 'start', 'font-size="10"');
  b += S.text(XI(L, 6), YL(M.rows[0].inc) - 10, 'incremental: changed blocks only', 'acc', 'start', 'font-size="10"');
  // right: steps lost
  const R = { x: 420, y: 30, w: 236, h: 150 }, ymax = 2000, YR = (v) => R.y + R.h - (v / ymax) * R.h;
  b += S.text(R.x - 40, R.y - 14, 'steps a crash throws away, on average', 'lbl mut');
  for (const v of [0, 500, 1000, 1500, 2000]) b += S.line(R.x - 4, YR(v), R.x + R.w, YR(v), 'hair', 1) + S.text(R.x - 8, YR(v) + 4, v, 'mut', 'end', 'font-size="9.5"');
  for (const I of [0, 10, 20, 30, 40]) b += S.text(XI(R, I), R.y + R.h + 16, I, 'mut', 'middle');
  b += S.text(R.x + R.w, R.y + R.h + 32, 'checkpoint interval I, ticks', 'mut', 'end');
  b += S.line(XI(R, 1), YR(0), XI(R, 40), YR(M.rate * 39 / 2), 'acc dash', 1);
  for (const r of M.rows) b += `<circle cx="${S.r(XI(R, r.I))}" cy="${S.r(YR(r.lost))}" r="2.6" class="f-ink"/>`;
  b += S.text(XI(R, 1.5), YR(1750), `s(I − 1)/2, s = ${M.rate.toFixed(1)} steps per tick`, 'acc', 'start', 'font-size="10"');
  return S.svg(680, 222, b);
};
module.exports.measure = measure;
module.exports.lostCurve = lostCurve;
if (require.main === module) process.stdout.write(module.exports());
