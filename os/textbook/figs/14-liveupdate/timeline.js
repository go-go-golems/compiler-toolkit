// Figure 14.5 — ticks 160 to 250 of two runs, from the kernel's tick log: one mark per step, service steps labelled
// with their call and coloured by version; the update's due tick (dashed) and the swap (red).
const S = require('../_svg.js');
const { runMeter } = require('book:lib/liveupdate14');
const T0 = 160, T1 = 250;
function panel(k, y0, title) {
  const u = k.updates[0], X0 = 96, cw = 6, X = (t) => X0 + (t - T0) * cw;
  let b = S.text(16, y0, title, 'lbl mut');
  const rows = ['A', 'B', 'meter'];
  // the hold, shaded, then the due tick and the swap
  if (u.swapped > u.requested) b += S.rect(X(u.requested), y0 + 8, X(u.swapped) - X(u.requested), rows.length * 22 + 4, 'f-sel', 'stroke-width="0"');
  rows.forEach((name, i) => {
    const y = y0 + 12 + i * 22;
    b += S.text(16, y + 11, name === 'meter' ? 'meter' : `client ${name}`, name === 'meter' ? 'b' : '');
    b += S.line(X0, y + 7, X(T1), y + 7, 'hair', 1);
  });
  let lastCall = null;
  for (const t of k.ticks) {
    if (t.tick < T0 || t.tick >= T1) continue;
    const i = rows.indexOf(t.proc); if (i < 0) continue;
    const y = y0 + 12 + i * 22;
    const lost = t.kind === 'service' && t.call === u.lost;
    const cls = t.kind === 'client' ? 'f-fill2' : lost ? 'f-acc' : t.version === 1 ? 'f-mut' : 'f-ink';
    b += S.rect(X(t.tick) + 0.5, y + 1, cw - 1, 12, cls, 'stroke-width="0"');
    if (t.kind === 'service' && t.call !== lastCall) { b += S.text(X(t.tick), y + 26, `call ${t.call} · v${t.version}`, lost ? 'acc' : 'mut', 'start', 'font-size="9.5"'); lastCall = t.call; }
    // the two stores of add: count (pc 5) and total (pc 11)
    if (t.kind === 'service' && t.op === 'i32.store' && t.func === 0 && (t.pc === 5 || t.pc === 11)) b += S.text(X(t.tick) + cw / 2, y - 2, t.pc === 5 ? 'c' : 't', lost ? 'acc' : 'mut', 'middle', 'font-size="9"');
  }
  const yb = y0 + 12 + rows.length * 22 + 8;
  b += S.line(X(u.requested), y0 + 4, X(u.requested), yb, 'ink dash', 1) + S.text(X(u.requested) - 3, yb + 12, `due ${u.requested}`, '', 'end');
  b += S.line(X(u.swapped), y0 + 4, X(u.swapped), yb, 'acc', 1.6) + S.text(X(u.swapped) + 3, yb + 12, `swap ${u.swapped}`, 'acc');
  return { b, yb };
}
module.exports = () => {
  const a = panel(runMeter({}), 16, 'quiescence and transfer: hold, drain, swap');
  const z = panel(runMeter({ quiesce: false }), a.yb + 40, 'no quiescence: swap at once, call 7 abandoned');
  let b = a.b + z.b;
  const X = (t) => 96 + (t - T0) * 6;
  for (const t of [160, 180, 200, 220, 240]) b += S.text(X(t), z.yb + 30, t, 'mut', 'middle');
  b += S.text(X(T1), z.yb + 30, 'tick', 'mut', 'end');
  b += S.text(96, z.yb + 48, 'c, t: the stores of count and total in add. Grey: version 1; black: version 2; light: client steps.', 'mut');
  return S.svg(680, z.yb + 58, b);
};
