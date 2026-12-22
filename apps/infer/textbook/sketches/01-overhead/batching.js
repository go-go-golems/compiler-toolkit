// A server that answers in batches: what a longer batch does to the number of requests per second and to the waiting.
const D = require('book:lib/draw'), { percentile } = require('book:lib/bench');
exports.meta = {
  title: 'Waiting for company', chapter: '1', size: [640, 430],
  about: 'Requests arrive at random times. Whenever the program is free it takes everyone who is waiting, up to the largest batch, and needs t(B) = a + s · B. The starting values are PyTorch’s from §1.4.',
  params: { a: { value: 6.5, min: 0, max: 30, step: 0.5, label: 'constant part a, µs' }, s: { value: 0.055, min: 0.005, max: 5, step: 0.005, label: 'per image s, µs' }, gap: { value: 4, min: 0.1, max: 40, step: 0.1, label: 'mean time between requests, µs' }, limit: { value: 8, options: [1, 2, 4, 8, 16, 32, 64, 128], label: 'largest batch' } },
};
function serve({ a, s, gap, limit }, n) {
  const r = D.seeded(7), arrive = []; let t = 0; for (let i = 0; i < n; i++) arrive.push(t += -Math.log(1 - r()) * gap);
  const batches = [], wait = []; let free = 0, i = 0;
  while (i < n) { const start = Math.max(free, arrive[i]); let B = 0; while (B < limit && i + B < n && arrive[i + B] <= start) B++; free = start + a + s * B; batches.push({ start, end: free, from: i, B }); for (let k = 0; k < B; k++) wait.push(free - arrive[i + k]); i += B; }
  return { arrive, batches, wait, end: free };
}
exports.setup = ({ params }) => { const r = serve(params, 4000), sorted = [...r.wait].sort((x, y) => x - y), late = r.wait.slice(-400).reduce((x, y) => x + y, 0) / 400, early = r.wait.slice(0, 400).reduce((x, y) => x + y, 0) / 400;
  return { ...r, sorted, overload: late > 8 * early && late > 20 * (params.a + params.s), perLimit: [1, 2, 4, 8, 16, 32, 64, 128].map((limit) => { const q = serve({ ...params, limit }, 4000); return { limit, p99: percentile([...q.wait].sort((x, y) => x - y), 0.99), rate: limit / (params.a + params.s * limit) }; }) }; };
exports.draw = (ctx, env) => {
  const { arrive, batches, sorted, overload, perLimit } = env.state, p = env.params, span = 160, t1 = 30 + (env.t * 14) % Math.max(60, arrive[arrive.length - 1] - span), X = (t) => 20 + 600 * (t - t1 + span * 0.8) / span, us = (v) => (v < 10 ? v.toFixed(1) : v < 1e4 ? v.toFixed(0) : (v / 1000).toFixed(0) + ',000') + ' µs';
  D.clear(ctx, env.w, env.h); D.label(ctx, 'requests arrive', 20, 20); D.label(ctx, 'and are answered in batches', 20, 72);
  arrive.forEach((t) => { const x = X(t); if (x > 20 && x < 620 && t <= t1) D.arrow(ctx, x, 28, x, 50, D.C.ink); });
  for (const b of batches) { if (b.start > t1 || X(b.end) < 20) continue; const x0 = Math.max(20, X(b.start)), xa = Math.min(X(Math.min(t1, b.start + p.a)), 620), x1 = Math.min(620, X(Math.min(t1, b.end))); ctx.fillStyle = D.C.acc; ctx.fillRect(x0, 80, Math.max(0, xa - x0), 26); ctx.fillStyle = D.C.ink; ctx.fillRect(Math.max(x0, xa), 80, Math.max(0.5, x1 - Math.max(x0, xa)), 26); if (x1 - x0 > 14) D.text(ctx, b.B, (x0 + x1) / 2, 97, { color: D.C.paper, align: 'center', bold: true }); }
  const waiting = arrive.filter((t, i) => t <= t1 && batches.find((b) => i >= b.from && i < b.from + b.B).start > t1).length; D.text(ctx, `${waiting} waiting`, 620, 124, { align: 'right', color: waiting > 5 ? D.C.acc : D.C.mut }); D.text(ctx, 'red: the constant part', 20, 124, { color: D.C.acc }); D.text(ctx, 'black: arithmetic', 146, 124); D.text(ctx, 'number: images in the batch', 246, 124, { color: D.C.mut });
  // latencies
  const med = percentile(sorted, 0.5), p99 = percentile(sorted, 0.99), hi = Math.max(20, percentile(sorted, 0.995) * 1.1), bins = new Array(56).fill(0); sorted.forEach((v) => { const i = Math.floor(56 * v / hi); if (i < 56) bins[i]++; });
  D.label(ctx, 'latency of 4,000 requests, waiting included', 20, 158); const top = Math.max(...bins); bins.forEach((b, i) => { ctx.fillStyle = D.C.ink; const h = 80 * b / top; ctx.fillRect(20 + 5 * i, 252 - h, 4, h); }); D.rule(ctx, 20, 252.5, 300, 252.5, D.C.ink); D.text(ctx, '0', 20, 268, { color: D.C.mut }); D.text(ctx, us(hi), 300, 268, { align: 'right', color: D.C.mut });
  for (const [v, n] of [[med, 'median'], [p99, 'p99']]) { const x = 20 + 280 * v / hi; D.rule(ctx, x, 166, x, 252, D.C.acc); D.text(ctx, n, Math.min(x + 3, 268), n === 'p99' ? 188 : 174, { color: D.C.acc }); }
  D.text(ctx, `median ${us(med)}`, 20, 296, { bold: true }); D.text(ctx, `p99 ${us(p99)}`, 150, 296, { bold: true });
  const most = p.limit / (p.a + p.s * p.limit), asked = 1 / p.gap; [['requests per second', asked], ['at most answered per second', most]].forEach(([n, v], i) => { D.text(ctx, n, 20, 322 + 18 * i); D.text(ctx, (v * 1e6).toLocaleString('en', { maximumFractionDigits: 0 }), 300, 322 + 18 * i, { align: 'right', bold: true, color: overload || asked > most ? D.C.acc : D.C.ink }); }); D.para(ctx, overload || asked > most ? 'More arrive than can be answered. The queue grows without end, and so does the latency. Allow longer batches.' : 'The queue stays short. A request that has to wait shares the constant part with others.', 20, 370, 290, { color: overload || asked > most ? D.C.acc : D.C.ink });
  // by largest batch
  D.label(ctx, 'largest batch', 350, 158); D.label(ctx, 'can answer', 440, 158); D.text(ctx, 'P99 HERE', 622, 158, { align: 'right', size: 9.5, color: D.C.mut });
  perLimit.forEach((r, i) => { const y = 176 + 25 * i, me = r.limit === p.limit, m = Math.max(...perLimit.map((q) => q.rate)); D.text(ctx, r.limit, 350, y + 8, { bold: me, color: me ? D.C.acc : D.C.ink }); ctx.fillStyle = me ? D.C.acc : '#a8a8a8'; ctx.fillRect(440, y - 2, 90 * r.rate / m, 12); D.text(ctx, r.rate < asked ? 'queue grows' : us(r.p99), 622, y + 8, { align: 'right', bold: me, color: r.rate < asked ? D.C.acc : D.C.ink }); });
};
