// t(B) = a + s · B, measured in this page for the book's framework, beside the recorded PyTorch run.
const D = require('book:lib/draw'), N = require('book:lib/digits'), E = require('book:lib/eager'), B = require('book:lib/bench'), M = require('book:lib/measured');
exports.meta = {
  title: 'Overhead or arithmetic', chapter: '1', size: [640, 430],
  about: 'Measures eager.js in this page for requests of 1 to 128 images and fits a line. PyTorch’s points were recorded on the book’s machine.',
  params: { images: { value: 1, min: 1, max: 256, step: 1, label: 'images in the request' } },
};
const SIZES = [1, 2, 4, 8, 16, 32, 64, 128];
exports.setup = () => { const f = E.model(N.weights), xs = SIZES.map((n) => N.batch(0, n)); for (let i = 0; i < 300; i++) f(xs[0]); return { f, xs, clock: B.clockStep(), best: SIZES.map(() => Infinity), k: 0, rounds: 0 }; };
const T = (ns) => (ns >= 1e6 ? (ns / 1e6).toFixed(2) + ' ms' : ns >= 1e3 ? (ns / 1e3).toFixed(ns < 1e4 ? 2 : 1) + ' µs' : ns.toFixed(0) + ' ns');
exports.draw = (ctx, env) => {
  const s = env.state, stop = B.now() + 12e6;
  while (s.rounds < 60 && (B.now() < stop || s.rounds < 1)) {      // one size at a time, the smallest time of all rounds
    const i = s.k, want = Math.max(20 * s.clock, 3e5); let n = 0; const a = B.now(); do { s.f(s.xs[i]); n++; } while (B.now() - a < want);
    s.best[i] = Math.min(s.best[i], (B.now() - a) / n); s.k = (i + 1) % SIZES.length; if (!s.k) s.rounds++;
  }
  const mine = SIZES.map((n, i) => [n, s.best[i]]), f = B.fitLine(mine), p = B.fitLine(M.torchBatch);
  D.clear(ctx, env.w, env.h);
  const x0 = 60, y0 = 40, w = 360, h = 230, lo = 2e3, hi = 5e6, X = (n) => x0 + w * Math.log2(n) / 8, Y = (t) => y0 + h - h * Math.log(t / lo) / Math.log(hi / lo);
  for (const n of [1, 4, 16, 64, 256]) { D.rule(ctx, X(n), y0, X(n), y0 + h); D.text(ctx, n, X(n), y0 + h + 15, { size: 10, color: D.C.mut, align: 'center' }); }
  for (const t of [1e4, 1e5, 1e6]) { D.rule(ctx, x0, Y(t), x0 + w, Y(t)); D.text(ctx, T(t).replace(/\.0+ /, ' '), x0 - 6, Y(t) + 4, { size: 10, color: D.C.mut, align: 'right' }); }
  D.label(ctx, 'time of a request', x0, y0 - 10); D.text(ctx, 'images in the request', x0 + w, y0 + h + 31, { color: D.C.mut, align: 'right' });
  for (const [q, pts, c] of [[f, mine, D.C.ink], [p, M.torchBatch, D.C.acc]]) {
    ctx.strokeStyle = c; ctx.lineWidth = 1.4; ctx.beginPath(); for (let e = 0; e <= 32; e++) { const n = 2 ** (e / 4), t = Math.max(lo, q.a + q.b * n); e ? ctx.lineTo(X(n), Y(t)) : ctx.moveTo(X(n), Y(t)); } ctx.stroke();
    ctx.fillStyle = c; for (const [n, t] of pts) { ctx.beginPath(); ctx.arc(X(n), Y(Math.max(lo, t)), 3, 0, 7); ctx.fill(); }
  }
  const say = (y, name, q, c) => { D.text(ctx, name, 446, y, { bold: true, color: c }); D.text(ctx, `a = ${T(Math.max(0, q.a))}`, 446, y + 18); D.text(ctx, `s = ${T(q.b)} per image`, 446, y + 34); D.text(ctx, `half and half at B = ${Math.max(0, q.a / q.b).toFixed(q.a / q.b < 10 ? 1 : 0)}`, 446, y + 50, { color: D.C.mut }); };
  say(56, 'eager.js, this page', f, D.C.ink); say(150, 'PyTorch, recorded', p, D.C.acc);
  const n = env.params.images; D.rule(ctx, X(n), y0, X(n), y0 + h, D.C.ink);
  D.text(ctx, `One request of ${n} image${n > 1 ? 's' : ''}: where its time goes`, 20, 326, { bold: true });
  [[f, D.C.ink, 'eager.js'], [p, D.C.acc, 'PyTorch']].forEach(([q, c, name], i) => {
    const yy = 342 + 40 * i, a = Math.max(0, q.a), share = a / (a + q.b * n); D.text(ctx, name, 20, yy + 14, { color: c });
    D.box(ctx, 90, yy, 400, 20, D.C.fill2, null); ctx.fillStyle = c; ctx.fillRect(90, yy, 400 * share, 20);
    D.text(ctx, `${(100 * share).toFixed(0)} % overhead`, 500, yy + 14);
  });
  D.text(ctx, s.rounds < 60 ? `measuring, round ${s.rounds} of 60` : 'measured: the smallest of 60 rounds', 446, 256, { color: D.C.mut });
};
