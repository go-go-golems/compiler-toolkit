// A fresh copy of the book's program, timed from its first request on, in this browser.
const D = require('book:lib/draw'), N = require('book:lib/digits'), T = require('book:lib/tensor'), K = require('book:lib/kernels'), M = require('book:lib/measured');
exports.meta = {
  title: 'A program gets faster', chapter: '1', size: [640, 400], still: true,
  about: 'Your browser’s JavaScript engine starts to run a function as it is and compiles it once it has been called often. This measures a new copy of the digit network from its first request. Press Restart for another copy.',
  params: { requests: { value: 3000, min: 200, max: 10000, step: 100, label: 'requests' } },
};
let copies = 0;
// a new function has not been compiled yet, even if its text is the same (the comment makes the text new as well)
const fresh = () => new Function('size', `/* copy ${++copies} ${Math.random()} */ const f = Math.fround;\n${K.matmul}\n${K.add}\n${K.relu}\nconst t = (s) => ({ shape: s, data: new Float32Array(size(s)) });
  return (x, W1, b1, W2, b2) => { const h0 = t([1, 32]), h1 = t([1, 32]), h = t([1, 32]), y0 = t([1, 10]), y = t([1, 10]); matmul(h0, x, W1); add(h1, h0, b1); relu(h, h1); matmul(y0, h, W2); add(y, y0, b2); return y; };`)(T.size);
exports.setup = ({ params }) => {
  const net = fresh(), { W1, b1, W2, b2 } = N.weights, x = Array.from({ length: 16 }, (_, i) => N.image(i)), points = []; let i = 0, sum = 0; const start = performance.now();
  // the clock of a browser moves in steps, so time blocks that grow with the number of requests, at least 0.2 ms long
  while (i < params.requests) { const from = i, t0 = performance.now(); let t = t0; do { sum += net(x[i++ & 15], W1, b1, W2, b2).data[0]; t = performance.now(); } while (i < params.requests && (t - t0 < 0.2 || i - from < from / 12)); points.push([from + 1, i, 1000 * (t - t0) / (i - from)]); }
  return { points, total: performance.now() - start, sum };
};
exports.draw = (ctx, env) => {
  const { points, total } = env.state, n = points[points.length - 1][1], lo = 1, hi = 5000, X = (v) => 70 + 540 * Math.log(v) / Math.log(n), Y = (v) => 320 - 270 * Math.log(Math.max(lo, Math.min(hi, v)) / lo) / Math.log(hi / lo);
  D.clear(ctx, env.w, env.h); D.label(ctx, 'time per request', 70, 28);
  for (const [v, t] of [[1, '1 µs'], [10, '10 µs'], [100, '100 µs'], [1000, '1 ms']]) { D.rule(ctx, 70, Y(v), 610, Y(v), D.C.hair); D.text(ctx, t, 62, Y(v) + 4, { align: 'right', color: D.C.mut }); }
  for (let v = 1; v <= n; v *= 10) { D.rule(ctx, X(v), 50, X(v), 320, D.C.rule); D.text(ctx, v.toLocaleString('en'), X(v), 336, { align: 'center', color: D.C.mut }); } D.text(ctx, 'request number', 610, 352, { align: 'right', color: D.C.mut });
  ctx.strokeStyle = D.C.acc; ctx.lineWidth = 2; ctx.beginPath(); points.forEach(([a, b, t], i) => { ctx[i ? 'lineTo' : 'moveTo'](X(a), Y(t)); ctx.lineTo(X(b), Y(t)); }); ctx.stroke();
  const last = points.slice(-3).reduce((a, p) => a + p[2], 0) / Math.min(3, points.length), first = points[0][2]; ctx.fillStyle = D.C.acc; ctx.beginPath(); ctx.arc(X(1), Y(first), 4, 0, 7); ctx.fill();
  D.text(ctx, `first ${first >= 1000 ? (first / 1000).toFixed(1) + ' ms' : first.toFixed(0) + ' µs'}${points[0][1] > 1 ? ` (mean of ${points[0][1]})` : ''}, last ${last.toFixed(1)} µs, ${(first / last).toFixed(0)} times faster`, 70, 376, { bold: true });
  D.text(ctx, `${points.length} blocks of requests in ${total.toFixed(0)} ms`, 610, 376, { align: 'right', color: D.C.mut }); D.text(ctx, `dashed: ${(M.steps.eager / 1000).toFixed(1)} µs, the book’s machine after warm-up`, 610, 28, { align: 'right', color: D.C.mut });
  ctx.setLineDash([4, 3]); D.rule(ctx, 70, Y(M.steps.eager / 1000), 610, Y(M.steps.eager / 1000), D.C.mut); ctx.setLineDash([]);
};
