// Figure 16.3 — link time of cat on alpha reading the 4,096-byte /home/ada/thesis.txt from beta, against the buffer
// size k, for two latencies: measured on the simulated link (dots) and the formula of §16.4 (lines).
const S = require('../_svg.js');
const F = require('./_lib.js');
const N = require('book:lib/net16'), P = require('book:lib/programs-16');
const n = 4096, KS = [16, 32, 64, 128, 256, 512, 1024, 2048, 4096], LS = [500, 50];
const measure = (L, k) => { const w = N.world({ latency: L }); const p = w.alpha.spawn(P.cat('/home/ada/thesis.txt', k)); w.run(p); return w.net.stats(); };
const formula = (L, k) => 2 * L * (Math.ceil(n / k) + 3) + n + 36 * Math.ceil(n / k) + 116;
module.exports = () => {
  const G = { x: 70, y: 24, w: 560, h: 250 };
  const lx = (k) => G.x + (Math.log2(k) - 4) / 8 * G.w;
  const ly = (t) => G.y + G.h - (Math.log10(t) - 3) / (6 - 3) * G.h;           // 1 ms … 1 s, logarithmic
  let b = '';
  for (const t of [1e3, 1e4, 1e5, 1e6]) b += S.line(G.x, ly(t), G.x + G.w, ly(t), 'hair', 1) + S.text(G.x - 6, ly(t) + 4, t >= 1e6 ? '1 s' : `${t / 1000} ms`, 'mut', 'end');
  for (const k of KS) b += S.line(lx(k), G.y + G.h, lx(k), G.y + G.h + 4, 'mut', 1) + S.text(lx(k), G.y + G.h + 16, F.fmt(k), 'mut', 'middle');
  b += S.text(G.x + G.w, G.y + G.h + 32, 'buffer size k, bytes per read', 'mut', 'end');
  b += S.text(G.x, G.y - 8, 'link time for 4,096 bytes', 'lbl mut');
  for (const L of LS) {
    // the formula, evaluated densely (it has steps where n/k is not whole), then the measured runs
    const pts = []; for (let e = 4; e <= 12.0001; e += 1 / 64) { const k = Math.round(2 ** e); pts.push(`${S.r(lx(2 ** e))},${S.r(ly(formula(L, k)))}`); }
    b += `<polyline points="${pts.join(' ')}" fill="none" class="${L === 500 ? 'ink' : 'mut'}" stroke-width="1"/>`;
    for (const k of KS) { const t = measure(L, k).time; b += `<circle cx="${S.r(lx(k))}" cy="${S.r(ly(t))}" r="3" class="${L === 500 ? 'f-ink' : 'f-mut'}"/>`; }
    const ks = 2 * L + 36; b += S.line(lx(ks), ly(formula(L, ks)) - 10, lx(ks), ly(formula(L, ks)) + 10, 'acc', 2);
    b += S.text(lx(ks) + 6, ly(formula(L, ks)) - 10, `k = 2L + 36 = ${F.fmt(ks)}`, 'acc');
    b += S.text(lx(16) + 8, ly(formula(L, 16)) + (L === 500 ? -8 : 26), `L = ${L} µs`, L === 500 ? 'b' : 'mut');
  }
  b += S.text(G.x + G.w, ly(2.6e5), 'T(k) = 2L(⌈n/k⌉ + 3) + n + 36⌈n/k⌉ + 116', 'mut', 'end');
  return S.svg(680, G.y + G.h + 40, b);
};
module.exports.measure = measure; module.exports.formula = formula;
if (require.main === module) process.stdout.write(module.exports());
