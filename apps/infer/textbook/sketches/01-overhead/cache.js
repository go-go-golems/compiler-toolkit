// A small cache under the six loop orders: which reads find their number in it, and which have to wait for memory.
const D = require('book:lib/draw');
const ORDERS = ['i j k', 'i k j', 'j i k', 'j k i', 'k i j', 'k j i'];
exports.meta = {
  title: 'A small cache at work', chapter: '1', size: [640, 440],
  about: 'The processor asks for one number, and the cache fetches the whole line of neighbours. When it is full, the line that was unused for longest goes. Change the loop order and count the misses.',
  params: { order: { value: 'i j k', options: ORDERS }, n: { value: 12, min: 4, max: 20, step: 1, label: 'rows and columns' }, line: { value: 4, options: [1, 2, 4, 8, 16], label: 'numbers in a line' }, lines: { value: 8, min: 3, max: 48, step: 1, label: 'lines in the cache' }, step: { value: -1, min: -1, max: 8000, step: 1, label: 'step (−1 plays)' }, rate: { value: 40, min: 5, max: 400, step: 5, label: 'steps per second' } },
};
// every step reads a[i][k] and b[k][j] and changes c[i][j]
function run({ order, n, line, lines }, until = Infinity) {
  const names = order.split(' '), cache = new Map(), miss = [0, 0, 0], per = Math.ceil(n * n / line), recent = []; let t = 0, last = null;   // cache: line number → true, oldest first
  for (let p = 0; p < n; p++) for (let q = 0; q < n; q++) for (let r = 0; r < n; r++) {
    if (t++ > until) return { cache, miss, recent, last, per };
    const v = { [names[0]]: p, [names[1]]: q, [names[2]]: r }, at = [v.i * n + v.k, v.k * n + v.j, v.i * n + v.j]; last = { at, hit: [] };
    at.forEach((e, m) => { const id = m * per + Math.floor(e / line), hit = cache.delete(id); cache.set(id, true); last.hit.push(hit); if (!hit) { miss[m]++; if (cache.size > lines) cache.delete(cache.keys().next().value); } if (until < Infinity && t > until - 60) recent.push(hit); });
  }
  return { cache, miss, recent, last, per };
}
exports.setup = ({ params }) => ({ totals: ORDERS.map((order) => run({ ...params, order }).miss.reduce((a, b) => a + b, 0)) });
exports.draw = (ctx, env) => {
  const p = env.params, { n, line } = p, N = n ** 3, s = D.stepAt(env, N - 1, p.rate), { cache, miss, recent, last, per } = run(p, s), sum = miss.reduce((a, b) => a + b, 0), c = Math.min(11, 150 / n);
  D.clear(ctx, env.w, env.h); D.label(ctx, 'grey: in the cache. asked for now: black if found, red if not', 20, 22);
  ['A', 'B', 'C'].forEach((t, m) => {
    const X = 20 + 206 * m; D.text(ctx, t, X, 42, { bold: true, size: 13 });
    for (let e = 0; e < n * n; e++) { const x = X + (e % n) * c, y = 50 + Math.floor(e / n) * c, have = cache.has(m * per + Math.floor(e / line)); ctx.fillStyle = have ? '#b9b9b9' : D.C.paper; ctx.fillRect(x, y, c, c); ctx.strokeStyle = D.C.hair; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, c - 1, c - 1); }
    const e = last.at[m]; ctx.lineWidth = 2; ctx.strokeStyle = ctx.fillStyle = last.hit[m] ? D.C.ink : D.C.acc; ctx.fillRect(X + (e % n) * c + 1, 50 + Math.floor(e / n) * c + 1, c - 2, c - 2);
    D.text(ctx, `${miss[m]} misses`, X + 20, 42, { color: D.C.mut });
  });
  const y0 = 62 + n * c + 14; D.label(ctx, 'the last 180 requests: a red one had to wait for memory', 20, y0); recent.slice(-180).forEach((hit, i) => { ctx.fillStyle = hit ? D.C.hair : D.C.acc; ctx.fillRect(20 + i * 3.3, y0 + 7, 2.4, 16); });
  D.text(ctx, `${(3 * (s + 1)).toLocaleString('en')} requests, ${sum.toLocaleString('en')} misses: ${(100 * sum / (3 * (s + 1))).toFixed(0)} %`, 20, y0 + 44, { bold: true });
  const y1 = Math.max(y0 + 66, 286), top = Math.max(...env.state.totals), least = Math.min(...env.state.totals); D.label(ctx, 'misses of the whole product, by loop order', 20, y1);
  ORDERS.forEach((o, i) => { const y = y1 + 10 + 20 * i, v = env.state.totals[i], me = o === p.order; D.text(ctx, o, 20, y + 11, { mono: true, bold: me, color: me ? D.C.acc : D.C.ink }); ctx.fillStyle = me ? D.C.acc : v === least ? D.C.ink : '#a8a8a8'; ctx.fillRect(76, y + 1, 440 * v / top, 13); D.text(ctx, v.toLocaleString('en'), 84 + 440 * v / top, y + 12, { bold: me }); });
};
exports.pointer = (env, type) => {
  if (type !== 'down') return; const n = env.params.n, c = Math.min(11, 150 / n), y1 = Math.max(62 + n * c + 80, 286);
  const i = Math.floor((env.mouse.y - y1 - 10) / 20); if (i >= 0 && i < 6) { env.params.order = ORDERS[i]; return true; }
};
