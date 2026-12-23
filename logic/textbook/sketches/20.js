// Chapter 20's interactives: merging by hand, congruence, repairs, rules that add, matching as a join, saturation, extraction, merged pointers.
// Every model comes from lib/20.js. EQ20 is shared with the figures, the playground and the checks.
const EQ20 = {
  four: 'X*2 -> X+X.\n(X*Y)/Z -> X*(Y/Z).\n2/2 -> 1.\nX*1 -> X.\n',
  factor: 'X*Y -> Y*X.\n(X*Y)+(X*Z) -> X*(Y+Z).\n',
  term: (s) => typeof s === 'string' ? L.parseTerm(s).term : s,
  num: (n) => n.toLocaleString('en-US'),
  many: (n, one, more = one + 's') => `${EQ20.num(n)} ${n === 1 ? one : more}`,
  cache: {}, once: (key, f) => EQ20.cache[key] ||= f(),
  key: (id, n) => `${id}|${Equal.showNode(n)}`,
  // the facts of §14.1 for queues of the given lengths
  queues: (sizes) => { const f = []; sizes.forEach((m, q) => { const s = sizes.length > 1 ? 'abcdefghijklmnop'[q] : '', c = (x) => x + s; f.push(`new(${c('head')},n0${s}). copy(${c('tail')},${c('head')}).`); for (let i = 1; i <= m; i++) f.push(`new(item${i}${s},n${i}${s}). store(${c('tail')},next,item${i}${s}). copy(${c('tail')},item${i}${s}).`); f.push(`copy(${c('cur')},${c('head')}). load(${c('cur')},${c('cur')},next).`); }); return f.join('\n') + '\n'; },
  merged: 'pt(P) = obj(O)         :- new(P,O).\npt(P) = pt(Q)          :- copy(P,Q).\npt(P) = field(pt(Q),F) :- load(P,Q,F).\nfield(pt(P),F) = pt(Q) :- store(P,F,Q).\n',
  explicit: 'eq(P,O) :- new(P,O).\neq(P,Q) :- copy(P,Q).\nfld(Q,F,P) :- load(P,Q,F).\nfld(P,F,Q) :- store(P,F,Q).\neq(Y,Z) :- fld(X,F,Y), fld(W,F,Z), eq(X,W).\neq(X,X) :- fld(X,F,Y).\neq(Y,Y) :- fld(X,F,Y).\neq(X,X) :- eq(X,Y).\neq(Y,X) :- eq(X,Y).\neq(X,Z) :- eq(X,Y), eq(Y,Z).\n',
  kept: 'pts(P,O) :- new(P,O).\npts(P,O) :- copy(P,Q), pts(Q,O).\npts(P,O) :- load(P,Q,F), pts(Q,R), field(R,F,O).\nfield(R,F,O) :- store(P,F,Q), pts(P,R), pts(Q,O).\n',
};
globalThis.EQ20 = EQ20;

/* An e-graph: a dashed box for each class that has a node, one frame for each node. A node names its arguments, and an arrow leads from it to the box
   of each argument that has only a class number. best: class -> { node } fills the nodes of the term chosen for the root and shades the choices of the
   other classes; fresh: a set of node keys drawn in red; pick(id, i) gives the action of a node. */
EQ20.draw = (graph, { root, best, fresh = new Set(), pick, W = 660, x0 = 10, y0 = 8, arrows = true, S = 11.5 } = {}) => {
  const boxes = graph.filter((g) => g.nodes.length), at = new Map(boxes.map((g) => [g.id, g])), kids = (g) => [...new Set(g.nodes.flatMap((n) => n.args))].filter((x) => at.has(x) && x !== g.id);
  const level = new Map(), order = [], seen = new Set(), visit = (g, path) => { if (seen.has(g.id)) return; seen.add(g.id); path.add(g.id); for (const k of kids(g)) if (!path.has(k)) visit(at.get(k), path); path.delete(g.id); order.unshift(g); };
  const used = new Set(boxes.flatMap(kids)), tops = [...(at.has(root) ? [at.get(root)] : []), ...boxes.filter((g) => !used.has(g.id) && g.id !== root), ...boxes]; for (const g of [...tops].reverse()) if (!used.has(g.id) || g.id === root) visit(g, new Set()); for (const g of boxes) visit(g, new Set());
  const place = new Map(order.map((g, i) => [g.id, i])); for (const g of order) { if (!level.has(g.id)) level.set(g.id, 0); for (const k of kids(g)) if (place.get(k) > place.get(g.id)) level.set(k, Math.max(level.get(k) || 0, level.get(g.id) + 1)); }
  const name = (g) => g.constants.length ? Equal.show(L.con(g.constants[0])) : g.id, size = (g) => {
    const cells = [...g.constants.map((c) => ({ t: Equal.show(L.con(c)), c })), ...g.nodes.map((n, i) => ({ t: Equal.showNode(n), n, i }))], rows = [[]]; let w = 0;
    for (const c of cells) { c.w = V.cw(c.t, S) + 12; if (w + c.w > 250 && rows[rows.length - 1].length) { rows.push([]); w = 0; } rows[rows.length - 1].push(c); w += c.w + 8; }
    g.rows = rows; g.w = Math.max(V.cw(name(g), 11) + 24, ...rows.map((r) => r.reduce((a, c) => a + c.w + 8, -8) + 20)); g.h = 24 + rows.length * 26;
  };
  boxes.forEach(size); let y = y0, body = '', front = '', width = W; const depth = Math.max(0, ...level.values());
  for (let l = 0; l <= depth; l++) {
    const here = order.filter((g) => level.get(g.id) === l), mid = (g) => { const up = boxes.filter((p) => p.x !== undefined).flatMap((p) => p.rows.flat().flatMap((c) => c.n ? c.n.args.flatMap((id, i) => id === g.id ? [c.x + c.w * (i + 1) / (c.n.args.length + 1)] : []) : [])); return up.length ? up.reduce((a, b) => a + b, 0) / up.length : 0; }; here.sort((a, b) => mid(a) - mid(b));
    const lines = [[]]; let w = 0; for (const g of here) { if (w + g.w > W && lines[lines.length - 1].length) { lines.push([]); w = 0; } lines[lines.length - 1].push(g); w += g.w + 34; }
    for (const line of lines) { const total = line.reduce((a, g) => a + g.w + 34, -34); let x = x0 + Math.max(0, (W - total) / 2); width = Math.max(width, total); for (const g of line) { g.x = x; g.y = y; for (const r of g.rows) { let cx = x + 10; for (const c of r) { c.x = cx; cx += c.w + 8; } } x += g.w + 34; } y += Math.max(...line.map((g) => g.h)) + 34; }
  }
  const live = new Set(), use = (id) => { if (live.has(id)) return; live.add(id); const b = best && best.get(id); if (b) b.node.args.forEach(use); }; if (root !== undefined) use(root); else graph.forEach((g) => live.add(g.id));
  for (const g of boxes) {
    const hot = best && best.get(g.id); body += V.rect(g.x, g.y, g.w, g.h, 'f-paper mut dash') + V.code(g.x + 8, g.y + 14, name(g), 'mut', { size: 11 });
    g.rows.forEach((r, j) => { for (const c of r) { const x = c.x, inTerm = live.has(g.id), ny = g.y + 20 + j * 26, chosen = c.n ? hot && Equal.showNode(hot.node) === c.t : best && g.constants.length && c.c === g.constants[0], isNew = c.n && fresh.has(EQ20.key(g.id, c.n)), act = c.n && pick ? pick(g.id, c.i) : undefined;
      front += V.rect(x, ny, c.w, 19, chosen && inTerm ? 'f-ink ink' : isNew ? 'f-paper acc' : chosen ? 'f-fill2 ink' : isNew ? 'f-paper acc' : 'f-paper ink', { sw: isNew ? 1.8 : 1, act, name: c.t }) + V.code(x + c.w / 2, ny + 13.5, c.t, chosen && inTerm ? 'f-paper b' : isNew ? 'acc b' : '', { a: 'middle', size: S, act });
      if (c.n && arrows) c.n.args.forEach((id, i) => { const k = at.get(id); if (!k || id === g.id || k.constants.length) return; const sx = x + c.w * (i + 1) / (c.n.args.length + 1), sy = ny + 19, down = k.y > g.y, tx = Math.max(k.x + 8, Math.min(k.x + k.w - 8, sx)), a = chosen && inTerm ? ['ink', true] : isNew ? ['acc', 'ara'] : ['mut', 'arm'];
        body += down ? V.path(`M${V.n(sx)},${V.n(sy)} C${V.n(sx)},${V.n(sy + 22)} ${V.n(tx)},${V.n(k.y - 24)} ${V.n(tx)},${V.n(k.y - 1)}`, a[0], { arrow: a[1], sw: chosen && inTerm ? 1.6 : 1 }) : V.path(`M${V.n(sx)},${V.n(sy)} V${V.n(g.y + g.h + 10)} H${V.n(k.x + k.w + 14)} V${V.n(k.y + 12)} H${V.n(k.x + k.w + 1)}`, a[0], { arrow: a[1] }); }); } });
  }
  return { svg: body + front, h: y - 34 + 14, w: width + 2 * x0 };
};

/* ------------------------------------------------------------------ merging by hand */
EQ20.places = { 'the running graph': ['abcd', ['ab', 'bc', 'ca', 'cd']], 'six places': ['abcdef', ['ab', 'bc', 'cd', 'de', 'ef', 'fb']] };
Book.sketch('20/by-hand', {
  title: 'You unite the classes and repair the rows', kind: 'builder', about: 'Select two names that turn out to mean the same. Then select every row that needs a new name.',
  params: { graph: { value: 'the running graph', options: Object.keys(EQ20.places) } },
  setup: ({ graph }) => ({ names: EQ20.places[graph][0], edges: EQ20.places[graph][1] }), init: (m) => ({ c: new Equal.Classes(), rows: m.edges.map((e) => [...e]), pick: null, hot: -1, note: '' }),
  draw({ m, s }) {
    const find = (x) => s.c.find(x), reps = [...m.names].filter((x) => find(x) === x), H = 60 + m.names.length * 28; let o = V.label(20, 18, 'names, select two') + V.label(210, 18, 'rows of edge, select to rewrite') + V.label(450, 18, 'the graph that the rows describe');
    [...m.names].forEach((x, i) => { const y = 28 + i * 28, lost = find(x) !== x; o += V.rect(20, y, 28, 22, s.pick === x ? 'f-sel acc' : lost ? 'f-fill2 hair' : 'f-paper ink', { act: 'name:' + x, name: 'name ' + x, sw: s.pick === x ? 1.8 : 1 }) + V.text(34, y + 15, x, lost ? 'mut' : 'b', { a: 'middle', size: 13, act: 'name:' + x }) + (lost ? V.line(52, y + 11, 78, y + 11, 'mut', { arrow: 'arm' }) + V.text(84, y + 15, find(x), 'b', { size: 13 }) + V.text(100, y + 15, 'stands for it', 'mut') : ''); });
    s.rows.forEach((r, i) => { const y = 28 + i * 28; o += V.rect(210, y, 120, 22, i === s.hot ? 'f-sel acc' : 'f-paper ink', { act: 'row:' + i, name: `row ${i + 1}` }) + V.code(222, y + 15, `edge(${r.join(',')})`, '', { act: 'row:' + i }); });
    const seen = [...m.names].filter((x) => find(x) === x || s.rows.some((r) => r.includes(x))); o += V.graph(seen.join(''), [...new Set(s.rows.map((r) => r.join('')))], { cx: 545, cy: 26 + H / 2 - 12, r: Math.min(62, H / 2 - 34), size: 11 });
    const sizes = reps.map((x) => (s.c.members.get(x) || [x]).length), pairs = sizes.reduce((a, n) => a + (n > 1 ? n * n : 0), 0), refs = m.names.length - reps.length; o += V.line(20, H + 2, 660, H + 2, 'hair') + V.text(20, H + 20, `Equality takes ${refs} reference${refs === 1 ? '' : 's'} here. As a relation, same would have ${pairs} row${pairs === 1 ? '' : 's'}.`, '', { size: 12 });
    return V.svg(H + 30, o);
  },
  say: ({ m, s }) => s.note || (m.names.length === 4 ? 'Suppose that a and d are the same place. Select a, then d.' : 'Unite two names, repair the rows, and unite two more.'),
  actions: [{ act: 'again', label: 'Start over' }],
  act(a, { s, m }) {
    const find = (x) => s.c.find(x), late = () => s.rows.filter((r) => r.some((x) => find(x) !== x)).length; s.hot = -1;
    if (a === 'again') { Object.assign(s, { c: new Equal.Classes(), rows: m.edges.map((e) => [...e]), pick: null, note: '' }); return; }
    if (a.startsWith('name:')) {
      const x = find(a.slice(5)); if (s.pick === null) { s.pick = x; s.note = `Which name means the same as ${x}?`; return; } if (s.pick === x) { s.pick = null; s.note = 'That is one class already. Select two different ones.'; return; }
      const y = s.pick; s.pick = null; s.c.unite(y, x); const stays = find(x), lost = stays === x ? y : x, n = late(); s.note = `${stays} stands for both now, and the name ${lost} is given up. ${n ? `Which rows still mention it?` : 'No row mentions it.'}`; return;
    }
    const i = +a.slice(4), r = s.rows[i]; if (!r) return; const now = r.map(find), t = (q) => `\`edge(${q.join(',')})\``; if (now.every((x, j) => x === r[j])) { s.note = `${t(r)} mentions no name that was given up. It stays as it is.`; return; }
    const twin = s.rows.findIndex((q, j) => j !== i && q.join() === now.join()); if (twin >= 0) { s.rows.splice(i, 1); s.hot = twin > i ? twin - 1 : twin; } else { s.rows[i] = now; s.hot = i; }
    const n = late(); s.note = `${t(r)} becomes ${t(now)}${twin >= 0 ? ', which is there already. One row is left of the two' : ''}. ${n ? `${n} more row${n === 1 ? ' has' : 's have'} to be repaired.` : `Every row is up to date: ${s.rows.length} rows, where there were ${m.edges.length}.`}`;
  },
});

/* ------------------------------------------------------------------ congruence by hand */
EQ20.given = {
  'a = b': { eqs: [['a', 'b']], terms: ['g(f(a),c)', 'g(f(b),c)', 'g(f(a),d)'] },
  'f(a,b) = a': { eqs: [['f(a,b)', 'a']], terms: ['f(f(a,b),b)'] },
  'a = b, other functions': { eqs: [['a', 'b']], terms: ['f(a,c)', 'f(b,d)', 'g(a)', 'h(b)'] },
  'three and five': { eqs: [['f(f(f(a)))', 'a'], ['f(f(f(f(f(a)))))', 'a']], terms: ['f(f(f(f(f(a)))))'] },
};
EQ20.closure = (name) => { const g = EQ20.given[name], store = new Equal.Store(), rows = []; const add = (t) => { t.args?.forEach(add); const n = store.made, id = store.add(t); if (store.made > n) rows.push({ term: Equal.show(t), f: t.name, args: t.args.map((x) => store.add(x)), val: id }); return id; }; const ids = g.eqs.map((e) => e.map((t) => add(EQ20.term(t)))); g.terms.forEach((t) => add(EQ20.term(t))); return { g, rows, ids }; };
EQ20.clash = (rows, find) => { for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) if (rows[i].f === rows[j].f && rows[i].args.every((x, k) => find(x) === find(rows[j].args[k])) && find(rows[i].val) !== find(rows[j].val)) return [i, j]; return null; };
Book.sketch('20/congruence', {
  title: 'Find everything that follows', kind: 'builder', about: 'The given equation is already carried out. Select two rows that force two classes to be one. Stop when nothing more follows.',
  params: { given: { value: 'a = b', options: Object.keys(EQ20.given) } },
  setup: ({ given }) => EQ20.closure(given), init: (m) => { const c = new Equal.Classes(); m.ids.forEach(([x, y]) => c.unite(x, y)); return { c, pick: null, done: false, merges: 0, note: '' }; },
  draw({ m, s }) {
    const find = (x) => s.c.find(x), sh = (x) => Equal.show(Equal.asTerm(find(x))), text = (r) => `${r.f}(${r.args.map(sh).join(',')}) = ${sh(r.val)}`; let o = V.label(20, 18, 'given') + V.code(66, 18, m.g.eqs.map((e) => e.join(' = ')).join(',  '), 'b') + V.label(20, 44, 'rows of the functions') + V.label(200, 44, 'made for the term') + V.label(450, 44, 'classes with several members');
    m.rows.forEach((r, i) => { const y = 54 + i * 27, twin = m.rows.slice(0, i).findIndex((q) => text(q) === text(r)), on = s.pick === i; o += V.rect(20, y, 160, 21, on ? 'f-sel acc' : twin >= 0 ? 'f-fill2 hair' : 'f-paper ink', { act: 'row:' + i, name: `row ${i + 1}`, sw: on ? 1.8 : 1 }) + V.code(30, y + 15, text(r), twin >= 0 ? 'mut' : '', { act: 'row:' + i }) + V.code(200, y + 15, r.term, 'mut', { size: 11 }) + (twin >= 0 ? V.text(350, y + 15, `same as row ${twin + 1}`, 'mut') : ''); });
    const groups = [...s.c.members.values()].filter((l) => l.length > 1); if (!groups.length) o += V.text(450, 68, 'none', 'mut'); groups.forEach((l, i) => { o += V.code(450, 68 + i * 20, V.cut(l.join(' = '), 28), 'b'); });
    const h = 54 + Math.max(m.rows.length, 5) * 27; return V.svg(h + 24, o + V.text(20, h + 14, `${s.merges} merge${s.merges === 1 ? '' : 's'} by you`, 'mut') + (s.done ? V.text(660, h + 14, 'nothing more follows', 'acc b', { a: 'end', size: 12 }) : ''));
  },
  say: ({ s }) => s.note || 'Look for two rows with the same function and the same arguments, but different classes on the right.',
  actions: [{ act: 'none', label: 'Nothing more follows' }, { act: 'again', label: 'Start over' }],
  act(a, { s, m }) {
    const find = (x) => s.c.find(x), sh = (x) => `\`${Equal.show(Equal.asTerm(find(x)))}\``;
    if (a === 'again') { const c = new Equal.Classes(); m.ids.forEach(([x, y]) => c.unite(x, y)); Object.assign(s, { c, pick: null, done: false, merges: 0, note: '' }); return; }
    if (a === 'none') { s.pick = null; s.done = !EQ20.clash(m.rows, find); s.note = s.done ? `Right. No two rows have equal left sides and different right sides. ${s.merges ? `You needed ${s.merges} merge${s.merges === 1 ? '' : 's'}.` : 'The equation has no consequences for these terms.'}` : 'Not yet. There are still two rows with equal left sides and different right sides.'; return; }
    const i = +a.slice(4); if (s.pick === null) { s.pick = i; s.note = `Row ${i + 1}. Now the row that conflicts with it.`; return; } if (s.pick === i) { s.pick = null; s.note = ''; return; }
    const p = m.rows[s.pick], q = m.rows[i]; s.pick = null; if (p.f !== q.f) { s.note = `These rows belong to different functions, \`${p.f}\` and \`${q.f}\`. Nothing follows.`; return; }
    const k = p.args.findIndex((x, j) => find(x) !== find(q.args[j])); if (k >= 0) { s.note = `The arguments differ: ${sh(p.args[k])} and ${sh(q.args[k])} are different classes. The rows may have different values.`; return; }
    if (find(p.val) === find(q.val)) { s.note = 'These rows say the same thing already.'; return; } const x = sh(p.val), y = sh(q.val); s.c.unite(p.val, q.val); s.merges++; s.note = `Equal arguments, so ${x} and ${y} are one class. The figure has rewritten all rows. Does more follow?`;
  },
});

/* ------------------------------------------------------------------ repair now or later */
EQ20.repair = (n, each) => { const st = new Equal.Store(); for (let i = 1; i <= n; i++) st.add(EQ20.term(`g(f(x${i}))`)); for (let i = 2; i <= n; i++) { st.unite('x1', `x${i}`); if (each) Equal.rebuild(st); } Equal.rebuild(st); return { ...st.count, rows: st.size }; };
Book.sketch('20/repair', {
  title: 'Repair after every merge, or once', kind: 'race', about: 'The store holds g(f(x1)) to g(f(xn)), and all n names turn out to be equal. The cost is the number of rows that rebuild looks at.',
  params: { n: { value: 12, min: 2, max: 30, step: 1, label: 'n, names' } }, setup: () => ({ rows: EQ20.once('repair', () => Array.from({ length: 29 }, (_, i) => ({ n: i + 2, now: EQ20.repair(i + 2, true), later: EQ20.repair(i + 2, false) }))) }),
  draw({ m, p }) {
    const r = m.rows[p.n - 2], top = m.rows[28].now.looked, bar = (y, t, q, cls) => V.text(24, y, t, 'b', { size: 12 }) + V.rect(24, y + 8, Math.max(2, q.looked / top * 320), 14, cls) + V.text(24, y + 38, `${EQ20.many(q.looked, 'row')} looked at, in ${EQ20.many(q.passes, 'pass', 'passes')}`, 'mut');
    return V.svg(206, V.text(24, 24, `${p.n - 1} merges of names, ${2 * p.n} rows at the start, 2 at the end`, '', { size: 12 }) + bar(56, 'repair after every merge', r.now, 'f-ink') + bar(120, 'repair once, after the last merge', r.later, 'f-acc') + V.plot({ x: 440, y: 34, w: 130, h: 126, xmin: 2, xmax: 30, ymin: 0, ymax: Math.ceil(top / 500) * 500, xticks: [2, 10, 20, 30], yticks: [0, 1000, 2000].filter((t) => t <= Math.ceil(top / 500) * 500), xlab: 'n', ylab: 'rows', mark: p.n, series: [{ name: 'every merge', pts: m.rows.map((q) => [q.n, q.now.looked]), cls: 'ink' }, { name: 'once', pts: m.rows.map((q) => [q.n, q.later.looked]), cls: 'acc' }] }));
  },
  say: ({ m, p }) => { const r = m.rows[p.n - 2]; return `Both ways end with the same store. The first looks at ${EQ20.num(r.now.looked)} rows, the second at ${r.later.looked}.`; },
});

/* ------------------------------------------------------------------ rules as replacements, in an order */
EQ20.orders = (term) => EQ20.once('orders ' + term, () => { const perms = (l) => l.length < 2 ? [l] : l.flatMap((x, i) => perms([...l.slice(0, i), ...l.slice(i + 1)]).map((q) => [x, ...q])), rules = Equal.program(EQ20.four).rules, by = new Map(); for (const p of perms(rules)) { const t = Equal.replaceAll(p, EQ20.term(term)).steps.pop().term, k = Equal.show(t); if (!by.has(k)) by.set(k, { term: k, cost: Equal.costOf(t), orders: [] }); by.get(k).orders.push(p.map((r) => r.n)); } return [...by.values()].sort((a, b) => a.cost - b.cost); });
Book.sketch('20/order', {
  title: 'Can a fixed order of rules find the cheapest term?', kind: 'puzzle', about: 'At each step, the first rule in your list that fits anywhere replaces what it fits. Select a rule to move it to the top.',
  params: { term: { value: '(a*2)/2', options: ['(a*2)/2', '(a*2)/c', '((a*2)/2)+((b*2)/c)'] } },
  setup: ({ term }) => ({ term, rules: Equal.program(EQ20.four).rules, best: Equal.simplify(term, EQ20.four) }), init: () => ({ order: [1, 2, 3, 4], all: false }),
  draw({ m, s }) {
    let o = V.label(20, 18, 'your order, select to move up'); s.order.forEach((n, i) => { const y = 28 + i * 28; o += V.rect(20, y, 210, 22, 'f-paper ink', { act: 'up:' + n, name: 'rule ' + n }) + V.text(30, y + 15, n, 'mut', { act: 'up:' + n }) + V.code(46, y + 15, m.rules[n - 1].text, '', { act: 'up:' + n }); });
    const run = Equal.replaceAll(s.order.map((n) => m.rules[n - 1]), EQ20.term(m.term)); o += V.label(270, 18, 'the term') + V.label(560, 18, 'by rule') + V.label(660, 18, 'cost', 'mut', { a: 'end' });
    run.steps.forEach((q, i) => { const y = 42 + i * 21, end = i === run.steps.length - 1; o += V.code(270, y, Equal.show(q.term), end ? 'b' : '', { size: 12.5 }) + V.text(578, y, q.rule || '', 'mut', { size: 12, a: 'middle' }) + V.text(660, y, Equal.costOf(q.term), end ? 'b' : 'mut', { size: 12, a: 'end' }); });
    const c = Equal.costOf(run.steps[run.steps.length - 1].term); o += V.line(20, 178, 660, 178, 'hair') + V.text(20, 198, `Your order ends at cost ${c}. The cheapest equal term costs ${m.best.cost}.`, c === m.best.cost ? 'b' : 'acc b', { size: 12 });
    if (s.all) EQ20.orders(m.term).forEach((q, i) => { o += V.code(20, 222 + i * 19, q.term, '', { size: 12 }) + V.text(270, 222 + i * 19, `cost ${q.cost}, reached by ${q.orders.length} of the 24 orders`); }); return V.svg(270, o);
  },
  say: ({ m, s }) => { if (!s.all) return 'No rule fits the last term any more, so the run is over. Is there an order that does better?'; const l = EQ20.orders(m.term); return l[0].cost === m.best.cost ? `${l[0].orders.length} of the 24 orders reach the cheapest term. The others end somewhere else.` : `No order reaches cost ${m.best.cost}. The two halves of the term need opposite orders of rules 1 and 2.`; },
  actions: [{ act: 'all', label: 'Try all 24 orders' }], act(a, { s }) { if (a === 'all') { s.all = true; return; } const n = +a.slice(3); s.order = [n, ...s.order.filter((x) => x !== n)]; },
});

/* ------------------------------------------------------------------ growing an e-graph */
EQ20.grown = { '(a*2)/2': EQ20.four, '(a*b)+(c*a)': EQ20.factor, '((a*2)/2)+((b*2)/c)': EQ20.four, 'a*8': 'X*8 -> (X*4)+(X*4).\nX*4 -> (X*2)+(X*2).\nX*2 -> X+X.\nX+X -> X*2.\n' };
Book.sketch('20/grow', {
  title: 'Grow an e-graph, rule by rule', kind: 'explorer', about: 'Select a rule. It is applied at every place where it fits, and then the store is repaired. A dashed box is a class.',
  params: { term: { value: '(a*2)/2', options: Object.keys(EQ20.grown) }, cheapest: { value: false, label: 'show the cheapest term' } },
  setup: ({ term }) => { const p = Equal.program(EQ20.grown[term]), done = Equal.simplify(term, EQ20.grown[term]), end = EQ20.draw(done.store.graph(), { root: done.root }), st = Equal.start(p), r = st.add(EQ20.term(term)); return { p, term, high: Math.max(end.h, EQ20.draw(st.graph(), { root: r }).h, 150), wide: end.w }; },
  init: (m) => { const store = Equal.start(m.p), root = store.add(EQ20.term(m.term)); return { store, root, graph: store.graph(), fresh: new Set(), note: '', cheap: Equal.cheapest(store) }; },
  draw({ m, s, p }) {
    let o = V.label(20, 18, 'rules'); m.p.rules.forEach((r, i) => { const x = 20 + (i % 2) * 326, y = 26 + Math.floor(i / 2) * 27; o += V.rect(x, y, 312, 22, 'f-paper ink', { act: 'rule:' + i, name: 'rule ' + (i + 1) }) + V.text(x + 10, y + 15, i + 1, 'mut', { act: 'rule:' + i }) + V.code(x + 26, y + 15, r.text, '', { act: 'rule:' + i }); });
    const top = 34 + Math.ceil(m.p.rules.length / 2) * 27, d = EQ20.draw(s.graph, { root: s.store.find(s.root), fresh: s.fresh, best: p.cheapest ? s.cheap : undefined, y0: top + 14 }); return V.svg(top + m.high + 6, o + V.line(20, top, 660, top, 'hair') + d.svg);
  },
  say: ({ s, p }) => { const root = s.store.find(s.root), t = Equal.extract(root, s.cheap), n = s.graph.reduce((a, g) => a + g.nodes.length, 0); return (s.note || 'This is only the term itself, with one node in each class. ') + (p.cheapest ? `The filled nodes give the cheapest term so far: \`${Equal.show(t)}\`, cost ${Equal.costOf(t)}.` : `The store has ${n} nodes.`); },
  actions: [{ act: 'all', label: 'All rules until nothing changes' }, { act: 'again', label: 'Back to the term' }],
  act(a, { s, m }) {
    if (a === 'again') { Object.assign(s, Book.sketches['20/grow'].init(m)); return; }
    const before = [...s.store.nodes()], rules = a === 'all' ? m.p.rules : [m.p.rules[+a.slice(5)]]; s.store.log = []; Equal.saturate(s.store, rules, { rounds: a === 'all' ? 12 : 1, naive: true });
    const unions = s.store.log.filter((e) => e.unite).length; s.store.log = null; const f = (x) => s.store.find(x), old = new Set(before.map((n) => EQ20.key(f(n.id), { op: n.op, args: n.args.map(f) })));
    s.graph = s.store.graph(); s.fresh = new Set(s.graph.flatMap((g) => g.nodes.map((n) => EQ20.key(g.id, n))).filter((k) => !old.has(k))); s.cheap = Equal.cheapest(s.store); const made = s.fresh.size, what = a === 'all' ? 'All rules together' : `Rule ${+a.slice(5) + 1}`;
    s.note = !made && !unions ? `${what} ${a === 'all' ? 'find' : 'finds'} nothing that is not there already. ` : `${what} ${[made ? `${a === 'all' ? 'add' : 'adds'} ${EQ20.many(made, 'node')}` : '', unions ? `${a === 'all' ? 'unite' : 'unites'} ${unions === 1 ? 'two classes' : `classes ${unions} times`}` : ''].filter(Boolean).join(' and ')}. No node was taken out. `;
  },
});

/* ------------------------------------------------------------------ a pattern as a join */
EQ20.patterns = { '(X*Y)+(X*Z)': 'X*(Y+Z)', '(X*Y)+Z': null, 'X*b': null };
EQ20.matching = (pattern) => EQ20.once('match ' + pattern, () => {
  const p = Equal.program('X*Y -> Y*X.\n'), store = Equal.start(p); const root = store.add(EQ20.term('(a*b)+(c*a)')); Equal.saturate(store, p.rules); const goals = [], out = Equal.flatten(EQ20.term(pattern), goals), parts = store.parts(), sources = goals.map((g) => [...parts.get(g.rel).old, ...parts.get(g.rel).delta]);
  const order = Joins.chooseOrder(goals, sources.map((s) => s.length)), body = order.map((i) => goals[i]), run = Joins.recordIndexJoin(body, order.map((i) => sources[i])); const frames = [{ kind: 'start', env: {}, i: -1 }];
  for (const e of run.events) { if (e.kind === 'row') frames.push({ kind: 'row', i: e.i, row: e.row, next: e.next, env: e.next || frames[frames.length - 1].env, full: e.next && e.i === body.length - 1 }); else frames.push({ ...e, kind: 'look' }); }
  return { store, root, goals, out, body, frames, tables: ['+', '*'].map((n) => ({ n, rows: [...store.tables.get(n).rows.values()] })), walk: Equal.walk(EQ20.term(pattern), store), work: run.work };
});
Book.sketch('20/match', {
  title: 'Matching a pattern by a join', kind: 'stepper', about: 'The store holds (a*b)+(c*a), after the rule X*Y -> Y*X. Each goal of the body asks the table of one function.',
  params: { pattern: { value: '(X*Y)+(X*Z)', options: Object.keys(EQ20.patterns) } }, setup: ({ pattern }) => EQ20.matching(pattern), steps: (m) => m.frames.length - 1, k0: 4,
  draw({ m, k, p }) {
    const f = m.frames[k], found = m.frames.slice(1, k + 1).filter((q) => q.full), sh = (x) => Equal.show(Equal.asTerm(x)); let o = V.label(20, 18, 'pattern') + V.code(20, 38, p.pattern, 'b', { size: 14 }) + V.label(20, 66, 'its goals, in the order of matching');
    m.body.forEach((g, i) => { const on = i === f.i; if (on) o += V.rect(16, 74 + i * 24, 176, 21, 'f-sel'); o += V.text(24, 89 + i * 24, i + 1, on ? 'acc b' : 'mut') + V.code(40, 89 + i * 24, Equal.showGoal(g), on ? 'b' : ''); });
    const y1 = 166; o += V.label(20, y1, 'known so far'); const env = Object.entries(f.env); if (!env.length) o += V.text(20, y1 + 20, 'nothing', 'mut'); env.forEach(([v, x], i) => { o += V.code(20 + (i % 3) * 62, y1 + 20 + Math.floor(i / 3) * 18, `${v} = ${sh(x)}`, '', { size: 11.5 }); });
    m.tables.forEach((t, j) => { const x = 230 + j * 150; o += V.label(x, 18, `rows of ${t.n}`); t.rows.forEach((r, i) => { const hot = f.kind === 'row' && m.body[f.i].rel === t.n && r.join() === f.row.join(), asked = f.kind === 'look' && m.body[f.i].rel === t.n && f.columns.every((c, q) => r[c] === f.values[q]); o += V.rect(x, 26 + i * 25, 128, 20, hot ? (f.next ? 'f-ink ink' : 'f-fill2 ink') : asked ? 'f-sel acc' : 'f-paper hair') + V.code(x + 10, 40 + i * 25, Equal.showRow(t.n, r, { fun: true }), hot && f.next ? 'f-paper b' : asked ? 'b' : ''); }); });
    o += V.label(534, 18, 'matches found'); if (!found.length) o += V.text(534, 40, 'none yet', 'mut'); found.forEach((q, i) => { o += V.code(534, 40 + i * 20, ['X', 'Y', 'Z'].filter((v) => q.env[v] !== undefined).map((v) => `${v}=${sh(q.env[v])}`).join(' '), 'b', { size: 11.5 }); });
    return V.svg(214, o);
  },
  say({ m, k, p }) {
    const f = m.frames[k], sh = (x) => Equal.show(Equal.asTerm(x)); if (f.kind === 'start') return `The pattern has ${EQ20.many(m.body.length, 'function')}, so its body has ${EQ20.many(m.body.length, 'goal')}. \`_1\`, \`_2\` and so on are variables for classes.`; const g = m.body[f.i], t = Equal.showGoal(g);
    const hits = f.kind === 'look' && f.columns.length ? m.tables.find((q) => q.n === g.rel).rows.filter((r) => f.columns.every((c, q) => r[c] === f.values[q])).length : 0;
    if (f.kind === 'look') return f.columns.length ? `Goal ${f.i + 1} looks up the rows of \`${g.rel}\` that fit what is known. ${hits ? `${hits === 1 ? 'There is one' : `There are ${hits}`}, shown in red.` : 'There is none, so this way leads to no match.'}` : `Goal ${f.i + 1} goes through all rows of \`${g.rel}\`.`;
    if (!f.next) return `This row does not fit \`${t}\`.`; const to = EQ20.patterns[p.pattern]; return f.full ? `The row fits, and all goals hold: a match. ${to ? `The rule would add \`${to.replace(/[XYZ]/g, (v) => sh(f.env[v]))}\` to the class \`${sh(f.env[m.out.var])}\`.` : `The pattern occurs in the class \`${sh(f.env[m.out.var])}\`.`}` : `The row fits \`${t}\`. The next goal uses what it says.`;
  },
});

/* ------------------------------------------------------------------ does it end? */
EQ20.endings = [
  { rules: 'X+Y -> Y+X.', term: 'a+b', why: 'The right side has no term inside another one. The new node goes into the class that was matched, so there is never a new class.' },
  { rules: 'f(X,Y) -> f(Y,g(X)).', term: 'f(a,b)', why: '`g(X)` is marked. It becomes the second argument of f, in the next round the first one, and then g is applied to it again.' },
  { rules: 'X+Y -> (X+Y)+0.', term: 'a+b', why: 'The inner `X+Y` occurs on the left side, so nothing is marked. Its class gets the node `#1+0`, which refers to the class itself. As a replacement, this rule would never end.' },
  { rules: 'f(X) -> g(h(X)).\ng(X) -> f(X).', term: 'f(a)', why: '`h(X)` is marked. The rules take turns: `g(h(a))` gives `f(h(a))`, and that gives `h(h(a))`. Each new term contains the one before. Either rule alone would end.' },
  { rules: 'X -> (X+1)-1.', term: 'f(a)', why: '`X+1` is marked. It makes a new class for every class X, also for the one that was made a round before.' },
  { rules: 'X -> neg(neg(X)).', term: 'f(a)', why: '`neg(X)` is marked and makes a new class. But for the class `neg(X)`, the rule asks for `neg(neg(X))`, which is X again. The new class leads back to an old one.' },
  { rules: 'X*Y -> Y*X.\n(X*Y)*Z -> X*(Y*Z).', term: '((a*b)*c)*d', why: '`Y*Z` is marked, and its class can be used again. But each class is a product of some of the four letters, and there are only 15 such products.' },
  { rules: 'f(g(X)) -> g(f(X)).', term: 'f(g(g(a)))', why: '`f(X)` is marked, and the rule may fit it again. But the new terms are `f(g(a))` and then `f(a)`. They get smaller, so there is a last one.' },
];
EQ20.ending = (i) => EQ20.once('ending ' + i, () => { const c = EQ20.endings[i], r = Equal.simplify(c.term, c.rules, { rounds: 8 }), rounds = [...r.rounds]; return { c, ends: r.why === 'saturated', counts: rounds.map((q) => q.classes), last: rounds.length }; });
Book.sketch('20/ends', {
  title: 'Does the run end?', kind: 'drill', paper: { show: true }, about: 'The rules are applied to the term until nothing changes. Decide first. The bars then show the number of classes after each round.',
  params: { n: { value: 2, min: 1, max: EQ20.endings.length, step: 1, label: 'case' }, show: { value: false, label: 'show the run' } }, setup: ({ n }) => EQ20.ending(n - 1), init: () => ({ said: null }),
  draw({ m, s, p }) {
    let o = V.label(20, 18, 'rules') + m.c.rules.split('\n').map((t, i) => V.code(20, 40 + i * 20, t, 'b', { size: 13 })).join('') + V.label(20, 96, 'term') + V.code(20, 116, m.c.term, '', { size: 13 }); const open = p.show || s.said !== null;
    [['yes', 'It ends'], ['no', 'It never ends']].forEach(([a, t], i) => { const on = s.said === a, right = (a === 'yes') === m.ends; o += V.rect(20 + i * 126, 138, 116, 26, open && right ? 'f-ink ink' : on ? 'f-sel acc' : 'f-paper ink', { act: 'say:' + a, name: t }) + V.text(78 + i * 126, 155, t, open && right ? 'f-paper b' : 'b', { a: 'middle', size: 12, act: 'say:' + a }); });
    o += V.label(330, 18, 'classes after each round'); if (!open) return V.svg(180, o + V.rect(330, 28, 330, 136, 'f-fill hair') + V.text(495, 100, 'decide first', 'mut', { a: 'middle' }));
    const top = Math.max(...m.counts, 6); m.counts.forEach((c, i) => { const h = c / top * 96, x = 340 + i * 40; o += V.rect(x, 144 - h, 26, h, m.ends && i === m.last - 1 ? 'f-mut' : 'f-ink') + V.text(x + 13, 138 - h, c, '', { a: 'middle' }) + V.text(x + 13, 158, i + 1, 'mut', { a: 'middle' }); }); o += V.line(334, 144, 660, 144, 'ink') + (m.ends ? '' : V.text(660, 172, 'and so on', 'acc b', { a: 'end' })); return V.svg(180, o);
  },
  say: ({ m, s, p }) => { if (!p.show && s.said === null) return 'Look for a term inside the right side. Write down the first two or three new terms. Does each contain the one before?'; const right = s.said === null ? '' : (s.said === 'yes') === m.ends ? 'Right. ' : 'No. '; return `${right}${m.ends ? `The run ends after ${m.last} rounds.` : 'The run never ends.'} ${m.c.why}`; },
  act(a, { s }) { s.said = a.slice(4); },
});

/* ------------------------------------------------------------------ extraction by hand */
EQ20.puzzles = { '((a*b)+(c*a))*1': EQ20.factor + 'X*1 -> X.\n', '((a*2)/c)+((b*2)/c)': EQ20.four + '(X/Z)+(Y/Z) -> (X+Y)/Z.\n(X*Z)+(Y*Z) -> (X+Y)*Z.\n' };
Book.sketch('20/extract', {
  title: 'Choose one node for each class', kind: 'puzzle', about: 'Select a node to choose it for its class. The choices give a term for the class at the top. + costs 1, * costs 3, / costs 8.',
  params: { term: { value: '((a*b)+(c*a))*1', options: Object.keys(EQ20.puzzles) } }, setup: ({ term }) => { const r = Equal.simplify(term, EQ20.puzzles[term]); return { r, graph: r.store.graph() }; }, init: () => ({ pick: {}, note: '' }),
  draw({ m, s }) {
    const best = new Map(Object.entries(s.pick).map(([id, i]) => [id, { node: m.graph.find((g) => g.id === id).nodes[i] }])), d = EQ20.draw(m.graph, { root: m.r.root, best, pick: (id, i) => `pick:${id}:${i}` }), t = EQ20.build(m.r.root, best);
    return V.svg(d.h + 46, d.svg + V.line(20, d.h + 4, 660, d.h + 4, 'hair') + V.label(20, d.h + 22, 'your term') + V.code(100, d.h + 22, V.cut(t.text, 56), 'b', { size: 13 }) + V.text(660, d.h + 22, t.circle ? 'no term' : t.open ? 'not complete' : `cost ${t.cost}`, t.circle ? 'acc b' : 'b', { a: 'end', size: 13 }));
  },
  say({ m, s }) { const best = new Map(Object.entries(s.pick).map(([id, i]) => [id, { node: m.graph.find((g) => g.id === id).nodes[i] }])), t = EQ20.build(m.r.root, best); if (s.note) return s.note; if (!best.size) return `Begin with the class at the top, \`${m.r.root}\`. The cheapest term costs ${m.r.cost}.`; return t.circle ? 'This choice goes round in a circle: a class would contain itself, and no finite term comes out.' : t.open ? 'A question mark stands for a class without a choice.' : t.cost === m.r.cost ? 'That is the cheapest term.' : `The term is right, and it costs ${t.cost}. The cheapest one costs ${m.r.cost}.`; },
  actions: [{ act: 'best', label: 'Let the engine choose' }, { act: 'again', label: 'Start over' }],
  act(a, { s, m }) { s.note = ''; if (a === 'again') { s.pick = {}; return; } if (a === 'best') { s.pick = {}; for (const g of m.graph) { const b = m.r.best.get(g.id); if (b) s.pick[g.id] = g.nodes.findIndex((n) => Equal.showNode(n) === Equal.showNode(b.node)); } s.note = `The engine's choice, one node for every class. The shaded ones belong to classes that the term does not use.`; return; } const [, id, i] = a.split(':'); s.pick = { ...s.pick, [id]: +i }; },
});
EQ20.build = (x, best, path = []) => {                       // the term that the choices give: { text, cost, open, circle }
  const go = (x, path) => { if (!Equal.isNumbered(x)) return L.con(x); if (path.includes(x)) { out.circle = true; return L.mkvar('…'); } const b = best.get(x); if (!b) { out.open = true; return L.mkvar('?'); } return L.cmp(b.node.op, ...b.node.args.map((y) => go(y, [...path, x]))); }, out = { open: false, circle: false }, t = go(x, path); return { ...out, text: Equal.show(t), cost: out.open || out.circle ? null : Equal.costOf(t) };
};

/* ------------------------------------------------------------------ pointers that are merged */
EQ20.statements = [['let head = new Node();', 'new(head,n0).'], ['let tail = head;', 'copy(tail,head).'], ['const item = new Node();', 'new(item,n1).'], ['tail.next = item;', 'store(tail,next,item).'], ['const end = new Node();', 'new(end,n2).'], ['item.next = end;', 'store(item,next,end).'], ['const cur = head.next;', 'load(cur,head,next).'], ['const log = new Log();', 'new(log,n3).'], ['tail = item;', 'copy(tail,item).']];
EQ20.pointers = { names: ['head', 'tail', 'item', 'end', 'cur', 'log'], objects: ['n0', 'n1', 'n2', 'n3'] };
EQ20.NONE = 'new(z,z0). copy(z,z). load(z,z,z). store(z,z,z).\n';                      // so that every relation exists when a statement is taken out
EQ20.compare = (facts) => EQ20.once('compare ' + facts, () => {
  const src = facts + '\n', r = Equal.run(EQ20.NONE + src + EQ20.merged), D = Datalog.record(EQ20.NONE + src + EQ20.kept, { keep: false, join: Joins.planned(Joins.indexJoin), relation: Joins.relation }), names = EQ20.pointers.names.filter((x) => new RegExp(`\\b${x}\\b`).test(src)), objects = EQ20.pointers.objects.filter((x) => src.includes(x));
  return { names, objects, may: (p, o) => Equal.same(r.store, `pt(${p})`, `obj(${o})`) === true, kept: (p, o) => D.db.get('pts').has([p, o]) };
});
Book.sketch('20/points', {
  title: 'Keep the objects apart, or merge them', kind: 'map', about: 'Select a statement to take it out or put it back. Filled: both analyses say that the name can refer to the object. Red: only the one that merges.',
  params: {}, setup: () => ({}), init: () => ({ out: [] }),
  draw({ s }) {
    let o = V.label(20, 18, 'program'); EQ20.statements.forEach(([t], i) => { const off = s.out.includes(i), y = 28 + i * 25; o += V.rect(20, y, 230, 21, off ? 'f-paper hair' : 'f-paper ink', { act: 'line:' + i, name: `statement ${i + 1}` }) + V.text(30, y + 14.5, i + 1, 'mut', { act: 'line:' + i }) + V.code(46, y + 14.5, t, off ? 'mut' : '', { size: 11.5, act: 'line:' + i }) + (off ? V.line(44, y + 10.5, 46 + V.cw(t, 11.5), y + 10.5, 'mut') : ''); });
    const c = EQ20.compare(EQ20.statements.filter((_, i) => !s.out.includes(i)).map((q) => q[1]).join(' ')), { names, objects: objs } = EQ20.pointers; let both = 0, more = 0;
    o += V.label(300, 18, 'name and object'); objs.forEach((x, j) => { o += V.code(362 + j * 32 + 13, 46, x, c.objects.includes(x) ? 'b' : 'mut', { a: 'middle', size: 11 }); });
    names.forEach((p, i) => { o += V.code(346, 71 + i * 30, p, c.names.includes(p) ? 'b' : 'mut', { a: 'end' }); objs.forEach((x, j) => { const k = c.kept(p, x), m = c.may(p, x); if (k) both++; else if (m) more++; o += V.rect(362 + j * 32, 54 + i * 30, 26, 24, k ? 'f-ink ink' : m ? 'f-acc ink' : 'f-paper hair'); }); });
    o += V.label(518, 18, 'counts') + V.text(518, 46, `${both} pairs in both`) + V.rect(506, 38, 7, 7, 'f-ink ink') + V.text(518, 68, `${more} only when merged`) + V.rect(506, 60, 7, 7, 'f-acc ink') + V.text(518, 98, more ? 'The merged classes' : 'Merging loses nothing', 'b') + V.text(518, 114, more ? 'are less precise.' : 'for this program.', 'b'); return V.svg(262, o);
  },
  say: ({ s }) => { const c = EQ20.compare(EQ20.statements.filter((_, i) => !s.out.includes(i)).map((q) => q[1]).join(' ')), extra = c.names.flatMap((p) => c.objects.filter((o) => c.may(p, o) && !c.kept(p, o)).map((o) => `${p} and ${o}`)); return extra.length ? `Merged classes add ${extra.length === 1 ? `the pair ${extra[0]}` : `${extra.length} pairs, for example ${extra[0]}`}. No pair of the finer analysis is missing.` : 'Both analyses give the same pairs.'; },
  actions: [{ act: 'again', label: 'All statements' }], act(a, { s }) { if (a === 'again') { s.out = []; return; } const i = +a.slice(5); s.out = s.out.includes(i) ? s.out.filter((x) => x !== i) : [...s.out, i]; },
});
