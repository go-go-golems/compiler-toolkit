// explorer.js — the model checker of Chapter 22 (lib/verify22.js) exploring an OS-3-style scheduler, one state at a
// time. Left: every state found so far, in columns by depth; the state being expanded is outlined. When an invariant
// fails, the search stops and the shortest path to the failing state is drawn in red, and the trace is listed on the
// right. The policy is a WebAssembly module run on the teaching machine at every decision.
const D = require('book:lib/draw');
const P = require('book:lib/programs-22');
const V = require('book:lib/verify22');
const C = D.C;

exports.meta = {
  title: 'Model checker: a scheduler’s state space',
  chapter: '22',
  about: 'Breadth-first search over every state an OS-3-style scheduler can reach. Choose the policy, the processes’ weights, the bound k on waiting and whether the kernel has the wake-up bug.',
  size: [640, 420],
  params: {
    policy: { value: 'priority', options: ['rr', 'priority', 'aging'] },
    weights: { value: '100,200', options: ['100,200', '200,200', '100,200,300', '300,100,100'] },
    k: { value: 2, min: 1, max: 8, step: 1, label: 'k: the most decisions a process may wait' },
    bug: { value: 'none', options: ['none', 'wake'] },
    step: { value: -1, min: -1, max: 400, step: 1, label: 'states expanded (−1 plays)' },
    rate: { value: 6, min: 1, max: 30, step: 1, label: 'states per second' },
  },
};

exports.setup = ({ params }) => {
  const weights = params.weights.split(',').map(Number);
  const model = V.scheduler({ weights, policy: P[params.policy], k: params.k, wakeBug: params.bug === 'wake' });
  const r = V.check(model, { record: true, limit: 5000 });
  const nodes = r.graph.nodes, index = new Map(nodes.map((n, i) => [n.key, i]));
  const path = new Set(r.ok ? [] : r.trace.filter((t) => t.s).map((t) => model.key(t.s)));
  const maxDepth = Math.max(...nodes.map((n) => n.depth)), perDepth = [];
  nodes.forEach((n) => { n.row = perDepth[n.depth] = (perDepth[n.depth] || 0); perDepth[n.depth]++; });
  // edges, by the index of the state whose expansion produced them
  const edges = r.graph.edges.map((e) => ({ from: index.get(e.from), to: index.get(e.to) })).filter((e) => e.from !== undefined && e.to !== undefined && nodes[e.to].depth === nodes[e.from].depth + 1);   // edges to the next depth only
  return { r, model, nodes, edges, path, maxDepth, perDepth, frames: (r.ok ? nodes.length : r.expanded) + 1, weights, calls: model.runner.stats };
};

const qtext = (s) => (s.q.length ? s.q.map((p) => `${p}:${s.wait[p - 1]}`).join(' ') : 'empty');

exports.draw = (ctx, env) => {
  const { w, h, state: S, params } = env;
  const k = D.stepAt(env, S.frames, params.rate), done = k >= S.frames - 1;
  // a state is shown once the state whose expansion found it has been expanded (the start is always shown)
  const visible = (i) => S.nodes[i].parent === null || S.nodes.findIndex((n) => n.key === S.nodes[i].parent) < k;
  D.clear(ctx, w, h);
  D.text(ctx, `model checking · ${params.policy} · weights ${params.weights} · k = ${params.k}${params.bug === 'wake' ? ' · kernel with the wake-up bug' : ''}`, 12, 20, { bold: true, size: 12.5 });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  // the graph
  const gx = 12, gy = 52, gw = 400, gh = h - 110, cols = S.maxDepth + 1, colW = gw / cols;
  const maxRows = Math.max(...S.perDepth), big = maxRows > 7 || cols > 6;
  const nodeW = big ? 8 : Math.min(84, colW - 10), nodeH = big ? 8 : Math.min(26, gh / maxRows - 6);
  const pos = (n) => ({ x: gx + n.depth * colW, y: gy + (n.row / Math.max(1, maxRows)) * gh });
  D.label(ctx, `states by depth: ${S.nodes.filter((_, i) => visible(i)).length} found`, gx, 46);
  ctx.lineWidth = 1;
  for (const e of S.edges) {
    if (!(e.from < k) || !visible(e.to)) continue;
    const a = pos(S.nodes[e.from]), b = pos(S.nodes[e.to]), red = done && S.path.has(S.nodes[e.from].key) && S.path.has(S.nodes[e.to].key) && S.nodes[e.to].depth === S.nodes[e.from].depth + 1;
    ctx.strokeStyle = red ? C.acc : C.hair; ctx.lineWidth = red ? 2 : 1;
    ctx.beginPath(); ctx.moveTo(a.x + nodeW, a.y + nodeH / 2); ctx.lineTo(b.x, b.y + nodeH / 2); ctx.stroke();
  }
  S.nodes.forEach((n, i) => {
    if (!visible(i)) return;
    const p = pos(n), bad = done && !S.r.ok && n.key === S.r.bad, onPath = done && S.path.has(n.key), cur = i === k - 1 || (i === k && !done);
    D.box(ctx, p.x, p.y, nodeW, nodeH, bad ? C.sel : i < k ? C.fill : C.paper, bad || onPath ? C.acc : cur ? C.ink : C.hair);
    if (!big) D.text(ctx, qtext(n.s), p.x + 4, p.y + nodeH / 2 + 4, { mono: true, size: 9.5, color: bad ? C.acc : C.ink });
  });
  // right panel: counts, the verdict and the trace
  const rx = 430;
  D.label(ctx, 'search', rx, 52);
  D.text(ctx, `${Math.min(k, S.frames - 1)} states expanded`, rx, 70, { mono: true, size: 10.5 });
  D.text(ctx, 'policy code, for the whole search:', rx, 86, { size: 10.5, color: C.mut });
  D.text(ctx, `${S.calls.calls.toLocaleString('en-US')} calls, ${S.calls.steps.toLocaleString('en-US')} steps`, rx, 102, { mono: true, size: 10.5, color: C.mut });
  D.label(ctx, 'verdict', rx, 130);
  if (!done) D.text(ctx, 'searching…', rx, 148, { color: C.mut });
  else if (S.r.ok) { D.text(ctx, 'no violation: every reachable', rx, 148, { bold: true }); D.text(ctx, `state checked (${S.r.states} states)`, rx, 164, { bold: true }); }
  else {
    D.text(ctx, S.r.why, rx, 148, { bold: true, color: C.acc });
    D.label(ctx, `shortest counterexample, ${S.r.trace.length - 1} steps`, rx, 180);
    S.r.trace.slice(0, 12).forEach((t, i) => { D.text(ctx, t.label, rx, 198 + i * 15, { size: 10, color: i === S.r.trace.length - 1 ? C.acc : C.ink }); });
    if (S.r.trace.length > 12) D.text(ctx, `… ${S.r.trace.length - 12} more`, rx, 198 + 12 * 15, { size: 10, color: C.mut });
  }
  D.rule(ctx, 0, h - 36, w, h - 36, C.hair);
  D.text(ctx, 'a node is a state (its run queue as process:wait, head first); lines lead to the next depth · filled: expanded · red: the failing path', 12, h - 16, { size: 9.5, color: C.mut });
};
