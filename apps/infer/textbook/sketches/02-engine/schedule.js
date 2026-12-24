// Run the nodes yourself: click one whose inputs exist. How many tensors have to be kept at the same time?
const D = require('book:lib/draw'), G = require('book:lib/graphs');
exports.meta = {
  title: 'You choose the order', chapter: '2', size: [640, 430], still: true,
  about: 'Click any node whose inputs all exist (red frame). Click the last one in the list to take it back. Every order that you can complete is a topological order. They differ in how many numbers must be kept at once.',
  params: { graph: { value: 'two branches', options: ['two branches', 'digit network', 'random'], label: 'graph' }, seed: { value: 1, min: 1, max: 200, step: 1, label: 'random graph number' } },
};
function random(seed) {                                          // 4 columns of 1 to 3 nodes; every node reads one or two earlier ones
  const r = D.seeded(seed * 77), nodes = [], at = {}; let before = [];
  for (let c = 0; c < 4; c++) { const n = c === 3 ? 1 : 1 + Math.floor(3 * r()), now = []; for (let i = 0; i < n; i++) { const name = 'abcdefghijkl'[nodes.length], pick = () => before[Math.floor(r() * before.length)], a = before.length ? pick() : 'x', b = before.length > 1 && r() < 0.6 ? pick() : null, inputs = b && b !== a ? [a, b] : [a]; nodes.push({ op: inputs.length > 1 ? 'Add' : 'Relu', inputs, outputs: [name] }); at[name] = [c, i + (3 - n) / 2]; now.push(name); } before = [...before, ...now]; }
  const read = new Set(nodes.flatMap((n) => n.inputs)), last = nodes[nodes.length - 1]; for (const n of nodes) if (n !== last && !read.has(n.outputs[0])) last.inputs.push(n.outputs[0]); last.inputs = [...new Set(last.inputs)]; if (last.inputs.length > 1) last.op = 'Sum'; return { nodes, at, known: ['x'] };
}
exports.setup = ({ params }) => {
  const g = params.graph === 'random' ? random(params.seed) : params.graph === 'digit network' ? G.DIGITS : G.BRANCHES, r = D.seeded(params.seed + 5), nodes = g.nodes.map((n) => ({ ...n, id: n.outputs[0], from: n.inputs.filter((t) => g.at[t]) }));
  const size = Object.fromEntries(nodes.map((n) => [n.id, params.graph === 'digit network' ? (n.id[0] === 'h' ? 32 : 10) : 10 * (1 + Math.floor(r() * 6))])), n = nodes.length, bit = Object.fromEntries(nodes.map((x, i) => [x.id, 1 << i]));
  // a tensor must be kept until its last reader has run; the result must be kept to the end
  const readers = Object.fromEntries(nodes.map((x) => [x.id, nodes.filter((y) => y.from.includes(x.id)).reduce((m, y) => m | bit[y.id], 0)])), live = (done) => nodes.filter((x) => done & bit[x.id] && (!readers[x.id] || (readers[x.id] & ~done))).map((x) => x.id), bytes = (ids) => ids.reduce((a, i) => a + size[i], 0);
  const need = (done, x) => bytes(live(done)) + size[x.id], ready = (done) => nodes.filter((x) => !(done & bit[x.id]) && x.from.every((t) => done & bit[t])), memo = new Map();
  const best = (done) => { if (memo.has(done)) return memo.get(done); const rs = ready(done); let ways = rs.length ? 0 : 1, low = rs.length ? Infinity : 0, high = 0; for (const x of rs) { const b = best(done | bit[x.id]), m = need(done, x); ways += b.ways; low = Math.min(low, Math.max(m, b.low)); high = Math.max(high, m, b.high); } const v = { ways, low, high }; memo.set(done, v); return v; };
  const xs = nodes.map((x) => g.at[x.id][0]), ys = nodes.map((x) => g.at[x.id][1]), W = Math.min(100, 380 / (Math.max(...xs) + 1)), pos = (id) => [20 + g.at[id][0] * W, 60 + g.at[id][1] * 62];
  return { nodes, size, bit, live, bytes, need, ready, best, pos, W, order: [], n };
};
const done = (s) => s.order.reduce((m, id) => m | s.bit[id], 0);
exports.draw = (ctx, env) => {
  const s = env.state, d = done(s), live = new Set(s.live(d)), rs = new Set(s.ready(d).map((x) => x.id)), w = s.W - 24; D.clear(ctx, env.w, env.h); D.label(ctx, 'graph: number of elements under each name', 20, 22);
  for (const x of s.nodes) for (const t of x.from) { const [a, b] = s.pos(t), [c, e] = s.pos(x.id); ctx.strokeStyle = live.has(t) && !s.order.includes(x.id) ? D.C.acc : D.C.hair; ctx.lineWidth = live.has(t) ? 1.6 : 1; ctx.beginPath(); ctx.moveTo(a + w, b + 20); ctx.lineTo(c, e + 20); ctx.stroke(); }
  for (const x of s.nodes) { const [X, Y] = s.pos(x.id), ran = s.order.includes(x.id), can = rs.has(x.id); D.box(ctx, X, Y, w, 40, ran ? (live.has(x.id) ? D.C.sel : D.C.fill2) : D.C.paper, can ? D.C.acc : D.C.hair); if (can) { ctx.lineWidth = 2; ctx.strokeStyle = D.C.acc; ctx.strokeRect(X + 1, Y + 1, w - 2, 38); } D.text(ctx, x.id, X + w / 2, Y + 17, { bold: true, align: 'center', color: can ? D.C.acc : D.C.ink, size: 12 }); D.text(ctx, `${x.op} · ${s.size[x.id]}`, X + w / 2, Y + 32, { align: 'center', size: 9.5, color: D.C.mut }); if (ran) D.text(ctx, s.order.indexOf(x.id) + 1, X + 5, Y - 4, { bold: true }); }
  D.label(ctx, 'your order', 440, 22); D.label(ctx, 'elements kept', 510, 22); let m = 0, peak = 0; const all = s.best(0), top = Math.max(all.high, 1);
  s.order.forEach((id, i) => { const x = s.nodes.find((q) => q.id === id), v = s.need(m, x); peak = Math.max(peak, v); m |= s.bit[id]; const y = 34 + 22 * i; D.text(ctx, `${i + 1}. ${id}`, 440, y + 11, { bold: i === s.order.length - 1 }); ctx.fillStyle = v === all.low ? D.C.ink : v > all.low ? D.C.acc : '#a8a8a8'; ctx.fillRect(510, y + 2, 80 * v / top, 11); D.text(ctx, v, 516 + 80 * v / top, y + 12, { size: 10 }); });
  const here = s.best(d), y = 330; D.rule(ctx, 20, y - 22, 620, y - 22, D.C.hair); const end = s.order.length === s.n;
  D.text(ctx, `This graph has ${all.ways} topological order${all.ways === 1 ? '' : 's'}.${s.order.length && !end ? ` ${here.ways} begin${here.ways === 1 ? 's' : ''} like yours.` : ''}`, 20, y, { bold: true, size: 12.5 });
  D.text(ctx, end ? `Your order needs room for ${peak} elements at once.` : `While a node runs, its inputs, its result and everything still needed later must be kept.`, 20, y + 22, { size: 12 });
  if (end) D.text(ctx, peak === all.low ? 'No order needs less.' : `The best order needs ${all.low}. Can you find it?`, 20, y + 42, { size: 12, color: peak === all.low ? D.C.ink : D.C.acc, bold: true }); D.text(ctx, 'red frame: can run now     pink: kept in memory     grey: no longer needed', 20, 416, { color: D.C.mut });
};
exports.pointer = (env, type) => {
  if (type !== 'down') return; const s = env.state, w = s.W - 24, hit = s.nodes.find((x) => D.inside(env.mouse, ...s.pos(x.id), w, 40));
  if (hit && s.ready(done(s)).includes(hit)) s.order.push(hit.id); else if ((hit && s.order[s.order.length - 1] === hit.id) || D.inside(env.mouse, 436, 34 + 22 * (s.order.length - 1), 184, 22)) s.order.pop();
};
