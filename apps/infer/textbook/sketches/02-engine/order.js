// topological() on three graphs, one choice per step.
const D = require('book:lib/draw'), { topological } = require('book:lib/engine2');
exports.meta = {
  title: 'Finding an order', chapter: '2', size: [640, 380],
  about: 'Each step takes the first waiting node whose inputs all exist. Change the order in which the file stores the nodes with the shuffle.',
  params: { graph: { value: 'digits', options: ['digits', 'two branches', 'a cycle'] }, shuffle: { value: 1, min: 0, max: 20, step: 1, label: 'shuffle (0 keeps the file’s order)' }, step: { value: 0, min: -1, max: 7, step: 1, label: 'step (−1 plays)' }, rate: { value: 1, min: 1, max: 4, step: 1, label: 'steps per second' } },
};
const n = (op, inputs, out) => ({ op, inputs, outputs: [out] });
const GRAPHS = {
  digits: { known: ['x', 'W1', 'b1', 'W2', 'b2'], at: { h0: [0, 1], h1: [1, 1], h: [2, 1], y0: [3, 1], y: [4, 1] }, nodes: [n('MatMul', ['x', 'W1'], 'h0'), n('Add', ['h0', 'b1'], 'h1'), n('Relu', ['h1'], 'h'), n('MatMul', ['h', 'W2'], 'y0'), n('Add', ['y0', 'b2'], 'y')] },
  'two branches': { known: ['x', 'W', 'V'], at: { a: [0, 1], b: [1, 0], c: [1, 2], d: [2, 0], e: [2, 2], f: [3, 1] }, nodes: [n('MatMul', ['x', 'W'], 'a'), n('Relu', ['a'], 'b'), n('MatMul', ['a', 'V'], 'c'), n('Relu', ['b'], 'd'), n('Relu', ['c'], 'e'), n('Add', ['d', 'e'], 'f')] },
  'a cycle': { known: ['x', 'W'], at: { a: [0, 1], b: [1, 1], c: [2, 1], d: [3, 1] }, nodes: [n('MatMul', ['x', 'W'], 'a'), n('Add', ['a', 'd'], 'b'), n('Relu', ['b'], 'c'), n('Relu', ['c'], 'd')] },
};
const rng = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
exports.setup = ({ params }) => {
  const g = GRAPHS[params.graph], nodes = [...g.nodes]; if (params.shuffle) { const r = rng(params.shuffle); for (let i = nodes.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [nodes[i], nodes[j]] = [nodes[j], nodes[i]]; } }
  let order = [], error = null; try { order = topological(nodes, g.known); } catch (e) { error = e.message; const have = new Set(g.known), left = [...nodes]; for (;;) { const i = left.findIndex((q) => q.inputs.every((t) => have.has(t))); if (i < 0) break; const [q] = left.splice(i, 1); order.push(q); have.add(q.outputs[0]); } }
  return { g, nodes, order, error };
};
exports.draw = (ctx, env) => {
  const { g, nodes, order, error } = env.state, last = order.length + (error ? 1 : 0), k = D.stepAt(env, last, env.params.rate), done = order.slice(0, Math.min(k, order.length)), have = new Set([...g.known, ...done.map((q) => q.outputs[0])]), stuck = error && k > order.length, next = stuck ? null : order[k];
  D.clear(ctx, env.w, env.h);
  const X = (q) => 30 + 122 * g.at[q.outputs[0]][0], Y = (q) => 40 + 52 * g.at[q.outputs[0]][1], by = Object.fromEntries(nodes.map((q) => [q.outputs[0], q]));
  for (const q of nodes) for (const t of q.inputs) if (by[t]) { const p = by[t], back = X(p) >= X(q); ctx.strokeStyle = have.has(t) ? D.C.ink : D.C.hair; ctx.lineWidth = 1.2; ctx.beginPath(); if (back) { ctx.moveTo(X(p) + 46, Y(p) + 34); ctx.lineTo(X(p) + 46, Y(p) + 58); ctx.lineTo(X(q) + 46, Y(q) + 58); ctx.lineTo(X(q) + 46, Y(q) + 36); } else { ctx.moveTo(X(p) + 92, Y(p) + 17); ctx.lineTo(X(q) - 2, Y(q) + 17); } ctx.stroke(); }
  for (const q of nodes) { const i = done.indexOf(q), on = q === next; D.box(ctx, X(q), Y(q), 92, 34, i >= 0 ? D.C.fill2 : on ? '#fbe3e6' : D.C.paper, on ? D.C.acc : D.C.ink); D.text(ctx, q.op, X(q) + 46, Y(q) + 15, { bold: true, align: 'center', color: on ? D.C.acc : D.C.ink }); D.text(ctx, `→ ${q.outputs[0]}`, X(q) + 46, Y(q) + 28, { size: 10, align: 'center', color: D.C.mut }); if (i >= 0) D.text(ctx, i + 1, X(q) + 4, Y(q) - 4, { bold: true }); }
  const y0 = 222; D.label(ctx, 'waiting, in the file’s order', 30, y0); nodes.filter((q) => !done.includes(q)).forEach((q, i) => { const miss = q.inputs.filter((t) => !have.has(t)); D.text(ctx, `${q.op}(${q.inputs.join(', ')})`, 30, y0 + 20 + 19 * i, { bold: q === next, color: q === next ? D.C.acc : D.C.ink }); D.text(ctx, miss.length ? `needs ${miss.join(', ')}` : q === next ? 'next' : 'could also go now', 170, y0 + 20 + 19 * i, { color: D.C.mut }); });
  D.label(ctx, 'order', 400, y0); done.forEach((q, i) => D.text(ctx, `${i + 1}. ${q.op} → ${q.outputs[0]}`, 400, y0 + 20 + 19 * i));
  D.text(ctx, stuck ? error : next ? `Step ${k + 1}: ${next.op} has every input it needs.` : 'Done: every node has a place.', 30, 366, { bold: true, color: stuck ? D.C.acc : D.C.ink });
};
