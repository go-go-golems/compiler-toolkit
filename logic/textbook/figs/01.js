// figs/01.js: the static figures and printed traces of Chapter 1, computed from the shared library.
const [N, E] = L.GRAPHS.cycle, RULES = L.graphRules(N, E), RUN = L.runBottomUp(RULES);
const cells = (set, x, y, size, prev, o = {}) => V.grid(x, y, N, N, size, (a, b) => { const f = `path(${a},${b})`, on = set.has(f), fresh = on && prev && !prev.has(f); return { cls: fresh ? 'f-acc' : on ? 'f-ink' : 'f-paper hair' }; }, o);
const proofFig = () => {
  const when = new Map(); RUN.rounds.forEach((s, i) => s.forEach((f) => { if (!when.has(f)) when.set(f, i + 1); }));
  const conv = (p) => ({ g: p.goal, kids: p.parts.map(conv) }), lay = V.layout(conv(L.prove(RULES, 'path(a,d)')), { width: (d) => V.cw(d.g) + 18, gapX: 22, gapY: 44, x: 60, y: 30 });
  let s = ''; for (const n of lay.nodes) if (n.parent) s += V.line(n.parent.x, n.parent.y + 6, n.x, n.y - 13, 'mut');
  for (const n of lay.nodes) { const leaf = !n.kids.length; s += V.rect(n.x - n.w / 2, n.y - 13, n.w, 19, leaf ? 'f-fill2 hair' : 'f-paper ink') + V.code(n.x, n.y + 1, n.d.g, '', { a: 'middle' }) + V.text(n.x + n.w / 2 + 5, n.y + 1, when.get(n.d.g), 'mut', { size: 10 }); }
  const h = 30 + lay.depth * 44; return V.svg(h + 30, s + V.line(470, 24, 470, h, 'ink', { arrow: true }) + V.text(482, 40, 'top-down reads it this way:', 'b') + V.text(482, 56, 'to prove the goal,') + V.text(482, 71, 'prove what it depends on') + V.line(452, h, 452, 24, 'acc', { arrow: 'ara' }) + V.text(482, h - 32, 'bottom-up reads it this way:', 'acc b') + V.text(482, h - 16, 'what is known in one round') + V.text(482, h - 1, 'gives the facts of the next'));
};
module.exports = {
  program: () => V.svg(196, V.label(24, 20, 'the graph') + V.graph(N, E, { cx: 100, cy: 104, r: 54 }) + V.label(232, 20, 'four facts') + E.map((e, i) => V.code(232, 58 + i * 22, `edge(${e[0]},${e[1]}).`, '', { size: 13 })).join('') + V.label(392, 20, 'what the two rules add') + cells(RUN.known, 430, 56, 28, null, { rowName: 'from', colName: 'to' }) + V.text(560, 84, '12 path facts:') + V.text(560, 100, 'd is reachable') + V.text(560, 116, 'from everywhere') + V.text(560, 132, 'except from d.')),
  closed: () => {
    const [v, e] = L.GRAPHS['two parts'], rules = L.graphRules(v, e), close = (extra) => { let s = new Set([...e.map((x) => `edge(${x[0]},${x[1]})`), ...extra]); for (;;) { const bad = L.isClosed(rules, s); if (!bad.length) return s; bad.forEach((r) => s.add(r.head)); } };
    const A = close(['path(b,a)']), B = close(['path(d,c)']), least = L.runBottomUp(rules).known, I = new Set([...A].filter((f) => B.has(f))), g = (set, x) => V.grid(x, 56, v, v, 26, (a, b) => { const f = `path(${a},${b})`; return { cls: set.has(f) ? (least.has(f) ? 'f-ink' : 'f-mut') : 'f-paper hair' }; }, { colName: 'to' });
    if (L.isClosed(rules, I).length || [...I].sort().join() !== [...least].sort().join()) throw new Error('the intersection should be the least model');
    return V.svg(182, V.label(24, 20, 'the graph') + V.graph(v, e, { cx: 84, cy: 106, r: 46 }) + V.label(192, 20, 'closed set A') + g(A, 210) + V.label(352, 20, 'closed set B') + g(B, 370) + V.label(512, 20, 'in both') + g(I, 530));
  },
  rounds: () => V.svg(150, RUN.rounds.map((s, i) => V.text(34 + i * 132, 18, `round ${i + 1}`, 'b') + cells(s, 40 + i * 132, 40, 22, i ? RUN.rounds[i - 1] : new Set()) + V.text(40 + i * 132, 144, i === 0 ? '4 edge facts' : i === 4 ? 'nothing new: stop' : `${s.size - RUN.rounds[i - 1].size} new path facts`, i && i < 4 ? 'acc' : 'mut')).join('')),
  proof: proofFig,
  work: () => { const pts = (k, f) => { const o = []; for (let n = 3; n <= 9; n++) { const [v, e] = L.makeGraph(k, n), r = L.graphRules(v, e); o.push([n, f(r, `path(${v[0]},${v[n - 1]})`)]); } return o; }, up = (r) => L.runBottomUp(r).checks, down = (r, g) => L.runTopDown(r, g, 1e6).checks;
    const p = (x, k, t) => V.text(x, 18, t, 'b') + V.plot({ x, y: 46, w: 170, h: 150, logy: true, xmin: 3, xmax: 9, ymin: 1, ymax: 65536, xticks: [3, 5, 7, 9], yticks: [1, 16, 256, 4096, 65536], xlab: 'nodes', ylab: 'rule checks (log scale)', series: [{ name: 'bottom-up', pts: pts(k, up), cls: 'ink' }, { name: 'top-down', pts: pts(k, down), cls: 'acc' }] });
    return V.svg(236, p(60, 'chain', 'chain, last node reachable') + p(400, 'two parts', 'two parts, last node not reachable')); },
  trace: () => traceOf('path(c,b)').join('\n'),
  waste: () => { const t = traceOf('path(a,d)'), k = t.findIndex((l, i) => i > 3 && l === '   edge(a,d)  is not a fact') + 1; return [...t.slice(0, k), `… and ${t.length - k} more lines`].join('\n'); },
};
function traceOf(goal) { const out = [], go = (g, open, pad) => { if (open.includes(g)) { out.push(`${pad}${g}  is already being proved above`); return false; } for (const r of RULES.filter((q) => q.head === g)) { if (!r.body.length) { out.push(`${pad}${g}  is a fact`); return true; } out.push(`${pad}${g} :- ${r.body.join(', ')}`); if (r.body.every((b) => go(b, [...open, g], pad + '   '))) { out.push(`${pad}${g}  is proved`); return true; } } if (g.startsWith('edge')) out.push(`${pad}${g}  is not a fact`); return false; }; go(goal, [], ''); return out; }
