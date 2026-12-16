// Figure 22.5 — the whole search the explorer sketch animates: lib/verify22.js on priority with weights 100 and 200 and
// k = 2. Every reachable state it found, by depth, with the edges between distinct states; the shortest path to the
// violation is red. A node shows the run queue as process:wait, and the blocked processes.
const S = require('../_svg.js');
const P = require('book:lib/programs-22'), V = require('book:lib/verify22');
function search() { return V.check(V.scheduler({ weights: [100, 200], policy: P.priority, k: 2 }), { record: true }); }
function layout(r, { x0 = 16, w = 648, y0 = 34, nodeW = 118, nodeH = 34, gap = 12 } = {}) {
  const cols = {}; for (const n of r.graph.nodes) (cols[n.depth] ||= []).push(n);
  const D = Math.max(...Object.keys(cols).map(Number)), step = D ? (w - nodeW) / D : 0, pos = new Map();
  for (const [d, ns] of Object.entries(cols)) ns.forEach((n, i) => pos.set(n.key, { x: x0 + d * step, y: y0 + i * (nodeH + gap), n }));
  return { pos, nodeW, nodeH, rows: Math.max(...Object.values(cols).map((c) => c.length)) };
}
const qtext = (s) => (s.q.length ? s.q.map((p) => `${p}:${s.wait[p - 1]}`).join('  ') : 'empty');
const btext = (s) => { const b = s.blocked.map((v, i) => (v ? i + 1 : 0)).filter(Boolean); return b.length ? `blocked {${b.join(', ')}}` : 'none blocked'; };
module.exports = () => {
  const r = search(), L = layout(r), path = new Set(r.trace.map((t) => V.scheduler({ weights: [100, 200], policy: P.priority, k: 2 }).key(t.s)));
  let b = S.text(16, 16, 'states by depth (breadth-first order); queue shown as process:wait, head first', 'lbl mut');
  const drawn = new Set();
  for (const e of r.graph.edges) {
    if (e.from === e.to || drawn.has(e.from + '>' + e.to)) continue; drawn.add(e.from + '>' + e.to);
    const a = L.pos.get(e.from), c = L.pos.get(e.to); if (!a || !c || c.n.depth !== a.n.depth + 1) continue;   // forward edges only
    const red = path.has(e.from) && path.has(e.to) && c.n.depth === a.n.depth + 1;
    b += S.line(a.x + L.nodeW, a.y + L.nodeH / 2, c.x, c.y + L.nodeH / 2, red ? 'acc' : 'hair', red ? 1.6 : 1);
  }
  for (const [k, p] of L.pos) {
    const bad = k === r.bad, on = path.has(k);
    b += S.rect(p.x, p.y, L.nodeW, L.nodeH, bad ? 'f-sel acc' : on ? 'f-paper acc' : 'f-paper', bad || on ? 'stroke-width="1"' : '');
    b += S.text(p.x + 6, p.y + 14, qtext(p.n.s), bad ? 'acc b' : 'b', 'start', S.mono) + S.text(p.x + 6, p.y + 28, btext(p.n.s), bad ? 'acc' : 'mut');
  }
  const H = 34 + L.rows * (L.nodeH + 12);
  b += S.text(16, H + 8, `${r.states} states, ${r.graph.edges.length} transitions (only those to the next depth are drawn); ${r.why} at depth ${r.trace.length - 1}`, 'acc');
  return S.svg(680, H + 18, b);
};
module.exports.search = search; module.exports.layout = layout;
if (require.main === module) process.stdout.write(module.exports());
