// Figure 15.5 — the steps replayed to reach each step of race (40 ms) from the nearest earlier checkpoint, for three
// checkpoint intervals. Every point is Tape.seek(k).cost.steps (lib/replay15.js).
const S = require('../_svg.js');
const { wat } = require('book:lib/wat');
const R = require('book:lib/replay15'), P = require('book:lib/programs-15');
module.exports = () => {
  const B = wat(P.race(40)), host = R.consoleClock(), { log } = R.record(B, host.imports);
  const tapes = [[0, 'mut', 'none'], [1000, 'ink', 'every 1,000 steps'], [250, 'acc', 'every 250 steps']].map(([every, cls, label]) => ({ every, cls, label, tape: new R.Tape(B, log, { every }) }));
  const N = tapes[0].tape.end;
  const L = { x: 60, y: 24, w: 420, h: 190 }, X = (k) => L.x + (k / N) * L.w, Y = (v) => L.y + L.h - (v / N) * L.h;
  let s = S.text(L.x, 14, 'steps replayed to reach step k', 'lbl mut');
  for (const v of [0, 1000, 2000, 3000, 4000]) s += S.line(L.x - 4, Y(v), L.x + L.w, Y(v), 'hair', 1) + S.text(L.x - 8, Y(v) + 4, v.toLocaleString('en-US'), 'mut', 'end');
  for (const k of [0, 1000, 2000, 3000, 4000]) s += S.text(X(k), L.y + L.h + 16, k.toLocaleString('en-US'), 'mut', 'middle');
  s += S.text(L.x + L.w, L.y + L.h + 32, `k, step of the run (${N.toLocaleString('en-US')} steps)`, 'mut', 'end');
  for (const t of tapes) {
    const pts = []; for (let k = 0; k <= N; k += 7) pts.push(`${S.r(X(k))},${S.r(Y(t.tape.seek(k).cost.steps))}`);
    s += `<polyline points="${pts.join(' ')}" fill="none" class="${t.cls}" stroke-width="1.2"/>`;
    if (t.every) for (const c of t.tape.checkpoints) s += S.line(X(c.step), L.y + L.h + 2, X(c.step), L.y + L.h + 7, t.cls, 1.4);
  }
  s += S.text(L.x + L.w + 16, L.y, 'checkpoints', 'lbl mut');
  tapes.forEach((t, i) => {
    const y = L.y + 22 + i * 40;
    s += S.text(L.x + L.w + 16, y, t.label, t.cls === 'acc' ? 'acc' : t.cls === 'mut' ? 'mut' : 'b');
    s += S.text(L.x + L.w + 16, y + 14, `${t.tape.checkpoints.length} kept, ${(t.tape.bytesStored / 65536)} page${t.tape.checkpoints.length > 1 ? 's' : ''} of memory`, 'mut');
  });
  return S.svg(680, L.y + L.h + 42, s);
};
