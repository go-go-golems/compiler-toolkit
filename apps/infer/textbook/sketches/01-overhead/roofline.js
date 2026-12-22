// The roofline of the book's machine or of this one: two limits, and the vector-times-matrix kernel under them.
const D = require('book:lib/draw'), M = require('book:lib/measured'), W = require('book:lib/wasm-kernels'), B = require('book:lib/bench');
exports.meta = {
  title: 'Roofline', chapter: '1', size: [640, 420], still: true,
  about: 'What a kernel can reach, given its FLOP per byte. Choose your own machine to measure its two limits here (about a second).',
  params: { machine: { value: 'the book’s', options: ['the book’s', 'this one'] }, rows: { value: 1, min: 1, max: 8, step: 1, label: 'rows per pass, R' }, weights: { value: '64 MB', options: ['256 KB', '64 MB'] } },
};
let mine = null;
function measure() {                                   // short runs: enough to see the shape
  const best = (f, n) => { let b = Infinity; for (let i = 0; i < 6; i++) { const t = B.now(); for (let k = 0; k < n; k++) f(); b = Math.min(b, (B.now() - t) / n); } return b; };
  const e = W.instantiate(W.peak), peak = 96 * 20000 / best(() => e.run(20000, 16), 20), r = W.instantiate(W.read), F = new Float32Array(r.memory.buffer); F.fill(1);
  const read = [[262144, 262144 / best(() => r.run(64, 65536, 16), 400)], [67108864, 67108864 / best(() => r.run(64, 16777216, 16), 1)]], rows = {};
  for (const N of [256, 4096]) rows[N] = [1, 2, 4, 8].map((R) => { const k = W.instantiate(W.rows[N][R]), X = 64, Y = X + 4 * R * N, w = Math.ceil((Y + 4 * R * N) / 64) * 64; new Float32Array(k.memory.buffer).fill(0.5); return [R, 2 * R * N * N / best(() => k.run(X, w, Y), N === 256 ? Math.ceil(200 / R) : 1)]; });
  return { peak, read, rows };
}
exports.setup = ({ params }) => { if (params.machine === 'this one' && !mine) { try { mine = measure(); } catch (e) { mine = { error: e.message }; } } return params.machine === 'this one' ? mine : M; };
exports.draw = (ctx, env) => {
  const m = env.state, { rows: R, weights } = env.params; D.clear(ctx, env.w, env.h);
  if (m.error) { D.text(ctx, 'This machine could not be measured: ' + m.error, 20, 40, { color: D.C.acc }); return; }
  const N = weights === '64 MB' ? 4096 : 256, bw = (N === 4096 ? m.read[m.read.length - 1] : m.read.find(([b]) => b === 262144))[1], I = R / 2, roof = Math.min(m.peak, I * bw);
  const x0 = 56, y0 = 46, w = 400, h = 260, lx = [0.125, 16], ly = [1, Math.max(64, m.peak * 1.6)], X = (v) => x0 + w * Math.log(v / lx[0]) / Math.log(lx[1] / lx[0]), Y = (v) => y0 + h - h * Math.log(v / ly[0]) / Math.log(ly[1] / ly[0]);
  for (const v of [0.125, 0.25, 0.5, 1, 2, 4, 8, 16]) { D.rule(ctx, X(v), y0, X(v), y0 + h); D.text(ctx, v < 1 ? `1/${1 / v}` : v, X(v), y0 + h + 15, { size: 10, color: D.C.mut, align: 'center' }); }
  for (const v of [1, 2, 5, 10, 20, 50, 100]) if (v <= ly[1]) { D.rule(ctx, x0, Y(v), x0 + w, Y(v)); D.text(ctx, v, x0 - 6, Y(v) + 4, { size: 10, color: D.C.mut, align: 'right' }); }
  D.label(ctx, 'GFLOP/s', x0, y0 - 10); D.text(ctx, 'arithmetic intensity, FLOP per byte', x0 + w, y0 + h + 32, { color: D.C.mut, align: 'right' });
  ctx.strokeStyle = D.C.ink; ctx.lineWidth = 2; ctx.beginPath(); const s0 = Math.max(lx[0], 1 / bw); ctx.moveTo(X(s0), Y(s0 * bw)); ctx.lineTo(X(m.peak / bw), Y(m.peak)); ctx.lineTo(X(16), Y(m.peak)); ctx.stroke();
  D.rule(ctx, X(I), y0, X(I), y0 + h, D.C.acc);
  for (const [r, g] of m.rows[N]) { ctx.fillStyle = r === R ? D.C.acc : D.C.ink; ctx.beginPath(); ctx.arc(X(r / 2), Y(g), 4, 0, 7); ctx.fill(); }
  const t = (y, a, b, c) => { D.text(ctx, a, 476, y, { color: D.C.mut }); D.text(ctx, b, 476, y + 17, { bold: true, color: c || D.C.ink }); };
  t(62, 'arithmetic limit P', `${m.peak.toFixed(1)} GFLOP/s`); t(106, `memory limit B, ${weights}`, `${bw.toFixed(1)} GB/s`); t(150, 'intensity I = R / 2', `${I} FLOP per byte`); t(194, 'limit min(P, I · B)', `${roof.toFixed(1)} GFLOP/s`, D.C.acc);
  t(238, 'held back by', I * bw < m.peak ? 'memory' : 'arithmetic');
  const hit = m.rows[N].find(([r]) => r === R); if (hit) t(282, 'measured', `${hit[1].toFixed(1)} GFLOP/s, ${(100 * hit[1] / roof).toFixed(0)} % of the limit`);
  D.text(ctx, 'Line: the limit. Dots: X · W measured with 1, 2, 4 and 8 rows of X per pass over W.', 20, 370, { color: D.C.mut });
  D.text(ctx, env.params.machine === 'this one' ? 'Measured in this page, a few milliseconds each.' : `Recorded: ${M.cpu}, one core, Wasm.`, 20, 390, { color: D.C.mut });
};
