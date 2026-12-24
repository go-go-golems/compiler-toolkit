// Chapter 14's interactives: a points-to analysis, cache lines, a B-tree by hand, four structures, index orders, classes, two threads, workers. The model always comes from lib/14.js.
const J14 = {
  num: (n) => n.toLocaleString('en-US'),
  rules: 'pts(P,O) :- new(P,O).\npts(P,O) :- copy(P,Q), pts(Q,O).\npts(P,O) :- load(P,Q,F), pts(Q,R), field(R,F,O).\nfield(R,F,O) :- store(P,F,Q), pts(P,R), pts(Q,O).\n',
  // the six statements of §14.1: what they say in the program, and as a fact
  small: [['let head = new Node();', 'new(head,n0).'], ['let tail = head;', 'copy(tail,head).'], ['const item = new Node();', 'new(item,n1).'], ['tail.next = item;', 'store(tail,next,item).'], ['tail = item;', 'copy(tail,item).'], ['const cur = head.next;', 'load(cur,head,next).']],
  // the facts of a program with several queues: queue number q gets sizes[q] items, one after the other, and a loop walks along it
  queues: (sizes) => { const f = []; sizes.forEach((m, q) => { const s = sizes.length > 1 ? (q > 25 ? 'x' : '') + 'abcdefghijklmnopqrstuvwxyz'[q % 26] : '', c = (x) => x + s; f.push(`new(${c('head')},n0${s}). copy(${c('tail')},${c('head')}).`); for (let i = 1; i <= m; i++) f.push(`new(item${i}${s},n${i}${s}). store(${c('tail')},next,item${i}${s}). copy(${c('tail')},item${i}${s}).`); f.push(`copy(${c('cur')},${c('head')}). load(${c('cur')},${c('cur')},next).`); }); return f.join('\n') + '\n'; },
  perms: (l) => l.length < 2 ? [l] : l.flatMap((x, i) => J14.perms([...l.slice(0, i), ...l.slice(i + 1)]).map((q) => [x, ...q])),
  shuffle: (l, r) => { const o = [...l]; for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; } return o; },
  cache: {}, once: (key, f) => J14.cache[key] ||= f(),
};
const num = J14.num, S = Storage;
// One rule matched once against the finished relations of a program: its goals in the given order, indexes made beforehand.
J14.rule = (src, n, order) => J14.once(`rule ${n} ${order} ${src}`, () => { const x = S.run(src), rule = x.program.rules[n - 1], body = order.map((i) => rule.body[i]), sources = body.map((g) => x.db.get(g.rel)); for (const _ of Joins.indexJoin(body, sources)); return { x, rule: { ...rule, body, head: { ...rule.head, rel: 'out' } }, body, sources, out: rule.head.args.length, names: x.names }; });
// … with several threads that insert into an empty relation: the result of Storage.matchParallel
J14.race = (m, options) => { const db = new Map([...m.x.db].map(([n, rel]) => [n, new S.Merging(rel)])); db.set('out', new S.Merging(S.relationOf('B-tree')('out', m.out))); return S.matchParallel(m.rule, m.rule.body.map(() => 'all'), db, options); };

/* ---------------------------------------------------------------- 14.1 what can a pointer refer to */
J14.points = (on) => { const text = J14.small.filter((_, i) => on.includes(i)).map((q) => q[1]).join(' ') + '\n' + J14.rules; return Datalog.record(text, { join: Joins.planned(Joins.indexJoin), relation: Joins.relation }); };
Book.sketch('14/points', {
  title: 'What can each name refer to?', kind: 'explorer', about: 'Select a statement to take it out or to put it back. Every arrow on the right is a row that the four rules derive.',
  params: {}, init: () => ({ on: [0, 1, 2, 3, 4, 5], last: -1 }),
  draw({ s }) {
    const db = J14.points(s.on).db, has = (rel, ...row) => db.has(rel) && db.get(rel).has(row); let o = V.label(24, 18, 'statements') + V.label(330, 18, 'names') + V.label(490, 18, 'objects');
    J14.small.forEach(([t], i) => { const y = 44 + i * 30, on = s.on.includes(i); o += V.rect(24, y - 15, 228, 22, on ? 'f-paper ink' : 'f-paper hair', { act: 'line:' + i, name: `statement ${i + 1}` }) + V.text(34, y, i + 1, 'mut', { size: 11, act: 'line:' + i }) + V.code(52, y, t, on ? '' : 'mut', { size: 12, act: 'line:' + i }) + (on ? '' : V.line(50, y - 4, 54 + V.cw(t), y - 4, 'mut')); });
    const P = ['head', 'tail', 'item', 'cur'], py = (i) => 48 + i * 48, oy = { n0: 72, n1: 168 };
    P.forEach((p, i) => { o += V.chip(330, py(i), p, 'ink', { text: 'b' }).svg; for (const n of ['n0', 'n1']) if (has('pts', p, n)) o += V.line(330 + V.cw(p) + 14, py(i) - 4, 500, oy[n] - 4 + (i - 1.5) * 4, 'ink', { arrow: true, sw: 1.2 }); });
    for (const n of ['n0', 'n1']) if (db.has('new') && [...db.get('new')].some((r) => r[1] === n)) o += V.rect(502, oy[n] - 18, 44, 28, 'f-fill ink') + V.code(524, oy[n], n, 'b', { a: 'middle' });
    if (has('field', 'n0', 'next', 'n1')) o += V.line(524, oy.n0 + 12, 524, oy.n1 - 21, 'acc', { arrow: 'ara', sw: 1.6 }) + V.code(530, 122, 'next', 'acc', { size: 12 });
    if (has('field', 'n1', 'next', 'n1')) o += V.path(`M548,${oy.n1 - 10} C592,${oy.n1 - 36} 592,${oy.n1 + 30} 550,${oy.n1 + 4}`, 'acc', { arrow: 'ara', sw: 1.6 }) + V.code(586, oy.n1 + 1, 'next', 'acc', { size: 12 });
    return V.svg(224, o);
  },
  say: ({ s }) => { const db = J14.points(s.on).db, n = (r) => db.has(r) ? db.get(r).size : 0, cur = db.has('pts') ? [...db.get('pts')].filter((r) => r[0] === 'cur').map((r) => r[1]) : [], a = n('pts'), b = n('field'); return `${a} row${a === 1 ? '' : 's'} in \`pts\`, ${b} in \`field\`. ${cur.length ? `\`cur\` may refer to ${cur.join(' or ')}.` : '`cur` refers to nothing: no store brings an object into the field that statement 6 reads.'}`; },
  actions: [{ act: 'all', label: 'Put all statements back' }],
  act(a, { s }) { if (a === 'all') s.on = [0, 1, 2, 3, 4, 5]; if (a.startsWith('line:')) { const i = +a.slice(5); s.on = s.on.includes(i) ? s.on.filter((q) => q !== i) : [...s.on, i].sort(); } },
});

/* ---------------------------------------------------------------- 14.3 lines of memory */
Book.sketch('14/lines', {
  title: 'Which lines does a search touch?', kind: 'map', about: 'A sorted array of 16 lines. Every box is one row. Select a row to search for it. The red numbers give the order of the comparisons.',
  params: { columns: { value: 2, min: 1, max: 4, step: 1, label: 'columns in a row' } },
  setup: ({ columns: k }) => { const n = Math.floor(256 / k), t = new S.SortedRows(); for (let i = 0; i < n; i++) t.rows.push(Array.from({ length: k }, () => i)); return { n, k, t }; },
  init: (m) => ({ at: Math.floor(m.n * 0.32) }),
  draw({ m, s }) {
    const row = m.t.rows[s.at], seen = []; let low = 0, high = m.n; while (low < high) { const mid = (low + high) >> 1; seen.push(mid); if (S.compare(m.t.rows[mid], row) < 0) low = mid + 1; else high = mid; }
    const W = 25, H = 15, x0 = 62, y0 = 22, touched = new Set(seen.flatMap((i) => [i * m.k >> 4, (i * m.k + m.k - 1) >> 4])); let o = V.label(x0, 14, 'memory, one line in each row'), top = '';
    for (let l = 0; l < 16; l++) o += V.text(x0 - 8, y0 + l * H + 11, `line ${l}`, touched.has(l) ? 'acc b' : 'mut', { a: 'end', size: 10 });
    for (let i = 0; i < m.n; i++) for (let w = i * m.k; w < (i + 1) * m.k;) { const l = w >> 4, end = Math.min((i + 1) * m.k, (l + 1) * 16), hit = seen.indexOf(i), me = i === s.at, b = V.rect(x0 + (w % 16) * W, y0 + l * H, (end - w) * W, H, hit >= 0 ? 'f-sel acc' : i >= s.at ? 'f-fill hair' : 'f-paper hair', { act: 'row:' + i, name: `row ${i}`, sw: me ? 2.2 : hit >= 0 ? 1.6 : 1 }); if (hit >= 0) top += b + (w === i * m.k ? V.text(x0 + (w % 16) * W + (end - w) * W / 2, y0 + l * H + 11, hit + 1, 'acc b', { a: 'middle', size: 10.5, act: 'row:' + i }) : ''); else o += b; w = end; }
    const f = S.measure(() => m.t.has(row)), from = s.at * m.k >> 4, last = (m.n * m.k - 1) >> 4, x = 486;
    o += top + V.label(x, 34, 'search') + V.text(x, 54, `${f.compares} comparisons`, 'b', { size: 12 }) + V.text(x, 72, `${f.lines} lines touched`, 'acc b', { size: 12 }) + V.label(x, 112, 'a new row put here') + V.text(x, 132, `${m.n - s.at} rows move`, 'b', { size: 12 }) + V.text(x, 150, `lines ${from} to ${last} change: ${last - from + 1}`, 'b', { size: 12 }) + V.text(x, 190, `${m.n} rows of ${m.k}`, 'mut', { size: 12 }) + V.text(x, 206, `word${m.k > 1 ? 's' : ''}`, 'mut', { size: 12 });
    return V.svg(272, o);
  },
  say: ({ m, s }) => { const f = S.measure(() => m.t.has(m.t.rows[s.at])); return `${f.compares} comparisons touch ${f.lines} lines.${m.k === 3 ? ' A row of three words can lie across the end of a line, and then it touches two.' : ''} The shaded rows would have to move if a new row came before the selected one.`; },
  act(a, { s }) { if (a.startsWith('row:')) s.at = +a.slice(4); },
});

/* ---------------------------------------------------------------- 14.4 a B-tree by hand */
J14.keys = { 'the keys of Figure 14.2': [50, 20, 70, 30, 60, 10, 40, 80, 90, 65, 75, 95], 'keys in rising order': [10, 20, 30, 40, 50, 60, 70, 80, 90, 95], 'keys that need every split': [40, 80, 20, 60, 30, 10, 70, 50, 90, 25, 27] };
// a drawing of a tree whose rows are single numbers: { svg, height }; hot: a node to outline, keys: a Set of numbers to print in red; gap(i, node): an act for the place before row i
J14.tree = (tree, { x = 0, y = 20, w = 24, gapX = 10, gapY = 54, hot = null, keys = new Set(), gap, pick, size = 12, middle = null } = {}) => {
  const lay = V.layout(tree.root, { kids: (d) => d.children || [], width: (d) => Math.max(1, d.rows.length) * w + 12, gapX, gapY, x, y }); let o = '';
  for (const n of lay.nodes) if (n.parent) { const i = n.parent.d.children.indexOf(n.d), px = n.parent.x - (n.parent.w - 12) / 2 + i * w; o += V.line(px, n.parent.y + 13, n.x, n.y - 13, hot === n.parent.d ? 'ink' : 'mut'); }
  for (const n of lay.nodes) { const x0 = n.x - (n.w - 12) / 2, full = n.d.rows.length === tree.capacity; o += V.rect(n.x - n.w / 2, n.y - 13, n.w, 26, hot === n.d ? 'f-paper acc' : full ? 'f-fill ink' : 'f-paper ink', { sw: hot === n.d ? 2 : 1, act: pick && pick(n.d), name: `node ${n.d.rows.map((r) => r[0]).join(' ')}` }); n.d.rows.forEach((r, i) => { o += V.code(x0 + i * w + w / 2, n.y + 4, r[0], keys.has(r[0]) ? 'acc b' : '', { a: 'middle', size, act: pick && pick(n.d) }); }); if (gap && hot === n.d) for (let i = 0; i <= n.d.rows.length; i++) o += V.rect(x0 + i * w - 4, n.y - 10, 8, 20, 'f-sel hair', { act: gap(i), name: `place ${i}` }); }
  return { svg: o, width: lay.width, height: lay.depth * gapY + y + 20, lay };
};
Book.sketch('14/btree', {
  title: 'You insert the keys', kind: 'builder', about: 'At most three keys in a node. Select the place in the red node where the new key belongs. Before you enter a full node (shaded), split it: select the node itself.',
  params: { keys: { value: 'the keys of Figure 14.2', options: Object.keys(J14.keys) } },
  setup: ({ keys }) => ({ list: J14.keys[keys] }), init: (m) => ({ tree: new S.BTree(3), n: 0, node: null, splits: 0, note: '', bad: false, m }),
  draw({ m, s }) {
    const key = m.list[s.n], hot = s.n < m.list.length ? s.node || s.tree.root : null; let o = V.text(24, 22, key === undefined ? 'All keys are in the tree.' : 'insert', key === undefined ? 'b' : '', { size: 13 }) + (key === undefined ? '' : V.code(66, 22, key, 'acc b', { size: 15 }));
    o += (key === undefined ? '' : V.text(140, 22, `then: ${m.list.slice(s.n + 1).join(', ') || 'nothing more'}`, 'mut', { size: 12 })) + V.text(660, 22, `${s.tree.size} keys, ${s.splits} splits`, 'b', { a: 'end', size: 12 }) + V.line(16, 34, 664, 34, 'hair');
    const t = J14.tree(s.tree, { x: 0, y: 66, hot, gap: (i) => 'gap:' + i, pick: (d) => 'node:' + d.id, w: 26, gapX: 9 }), dx = Math.max(8, 340 - t.lay.root.x); return V.svg(214, o + `<g transform="translate(${V.n(Math.min(dx, 672 - t.width))},0)">${t.svg}</g>`);
  },
  say: ({ s, m }) => s.note || `The tree is one empty node. ${m.list[0]} goes into it: select the place inside the red node.`,
  actions: [{ act: 'one', label: 'Insert this key for me' }, { act: 'again', label: 'Start over' }],
  act(a, { s, m }) {
    if (a === 'again') { Object.assign(s, { tree: new S.BTree(3), n: 0, node: null, splits: 0, note: '' }); return; } if (s.n >= m.list.length) { s.note = `The tree holds ${s.tree.size} keys in ${s.tree.height()} levels, and all leaves are at the same depth.`; return; }
    const key = m.list[s.n], t = s.tree, node = s.node || t.root, i = S.place(node.rows, [key]), next = (how) => { s.n++; s.node = null; const k = m.list[s.n]; s.note = `${how}${k === undefined ? ` That was the last one: ${t.size} keys in ${t.height()} levels.` : ` Next: ${k}, from the top again${t.full(t.root) ? '. The top node is full' : ''}.`}`; };
    if (a === 'one') { const before = t.splits; t.insert([key]); s.splits += t.splits - before; t.splits = 0; next(`${key} is in.`); return; }
    if (a.startsWith('node:')) {
      const id = +a.slice(5), n = t.nodes().find((q) => q.node.id === id).node, below = node.children && node.children[i];
      if (!t.full(n)) s.note = 'This node still has room. Only a full node is split.'; else if (n === t.root) { const mid = n.rows[1][0]; t.grow(); s.splits++; s.node = null; s.note = `${mid} becomes a new top node, and the tree is one level higher. This is the only way in which it grows higher.`; }
      else if (n === below) { const mid = n.rows[1][0]; t.split(node, i); s.splits++; s.note = `The middle key ${mid} moves up into the red node. Keys smaller than ${mid} stay, larger ones form a new node beside it. Now compare ${key} with ${mid}.`; } else s.note = 'This node is full, but your way does not lead there. It is split when somebody wants to enter it.'; return;
    }
    if (!a.startsWith('gap:')) return; const g = +a.slice(4);
    if (t.full(t.root) && !s.node) { s.note = 'The top node is full. Split it before you go on: select the node itself.'; return; }
    if (g !== i) { const lo = node.rows[g - 1], hi = node.rows[g]; s.note = lo && lo[0] > key ? `${key} is smaller than ${lo[0]}, so it belongs further to the left.` : `${key} is larger than ${hi[0]}, so it belongs further to the right.`; return; }
    if (!node.children) { t.insert([key]); t.splits = 0; next(`${key} is in, between its neighbours.`); return; }
    const child = node.children[i]; if (t.full(child)) { s.note = `The node there is full (${child.rows.map((r) => r[0]).join(', ')}). Split it before you enter: select it.`; return; } s.node = child; s.note = `Down one level. ${child.children ? 'Which way now?' : 'This is a leaf: select the place for the key.'}`;
  },
});

/* ---------------------------------------------------------------- 14.5 four structures side by side */
J14.stores = [['sorted array', () => new S.SortedRows()], ['B-tree', () => new S.BTree(S.capacityFor(2))], ['hash table', () => { const h = new S.Hashed(2); h.table([0]); h.insert = h.add; h.range = (p) => h.find([0], p); return h; }], ['dense trie', () => new S.DenseTrie(2)]];
// side² rows with two columns: 'dense', each of `side` values with each other; 'sparse', drawn at random from a table that is much larger
J14.pairs = { 'dense: every pair of a few values': (side) => Array.from({ length: side * side }, (_, i) => [Math.floor(i / side), i % side]), 'sparse: few of many possible pairs': (side) => { const n = side * side, r = L.rng(5), all = new Map(); while (all.size < n) { const q = [Math.floor(r() * n / 4), Math.floor(r() * n)]; all.set(q.join(), q); } return [...all.values()]; } };
// average lines for one operation, over the last tenth of the insertions in a mixed order, and over 200 tests and 200 searches: { has, insert, range, given, stored }
J14.compare = (data, side) => J14.once(`compare ${data} ${side}`, () => {
  const r = L.rng(9), rows = J14.shuffle(J14.pairs[data](side), r), ask = J14.shuffle(rows, r).slice(0, 200);
  return J14.stores.map(([name, make]) => { const t = make(), k = ask.length, last = rows.slice(-rows.length / 10); rows.slice(0, -rows.length / 10).forEach((q) => t.insert(q)); const insert = S.measure(() => last.forEach((q) => t.insert(q))).lines / last.length, has = S.measure(() => ask.forEach((q) => t.has(q))).lines / k; let given = 0; const range = S.measure(() => ask.forEach((q) => { for (const _ of t.range([q[0]])) given++; })).lines / k; return { name, has, insert, range, given: given / k, stored: t.lines() }; });
});
Book.sketch('14/structures', {
  title: 'Four structures, four questions', kind: 'comparison', about: 'Pairs of numbers, inserted in a mixed order. The bars are averages in cache lines, for insertions over the last tenth of the rows, and the memory at the end.',
  params: { data: { value: 'dense: every pair of a few values', options: Object.keys(J14.pairs) }, side: { value: 40, min: 10, max: 60, step: 10, label: 'square root of the number of rows' } },
  setup: ({ data, side }) => J14.compare(data, side),
  draw({ m, p }) {
    const cols = [['has', 'is a row there?'], ['insert', 'insert if new'], ['range', 'rows with a first value'], ['stored', 'memory']], X = [128, 262, 396, 548], f = (v) => v >= 100 ? num(Math.round(v)) : (Math.round(v * 10) / 10).toFixed(1); let o = V.text(24, 20, `${num(p.side ** 2)} rows`, 'b', { size: 13 }) + cols.map(([, t], i) => V.text(X[i], 20, t, 'mut', { size: 11 })).join('');
    m.forEach((r, j) => { const y = 54 + j * 42; o += V.text(24, y, r.name, 'b', { size: 12 }); cols.forEach(([k], i) => { const vals = m.map((q) => q[k]), best = Math.min(...vals), top = Math.max(...vals), w = Math.max(2, r[k] / top * 76), win = r[k] <= best * 1.001; o += V.rect(X[i], y - 10, w, 13, win ? 'f-acc' : 'f-ink') + V.text(X[i] + w + 5, y + 1, k === 'stored' ? num(r[k]) : f(r[k]), win ? 'acc b' : '', { size: 12 }); }); o += V.line(20, y + 14, 660, y + 14, 'hair'); });
    return V.svg(208, o);
  },
  say: ({ m }) => { const by = (k) => [...m].sort((a, b) => a[k] - b[k]), w = by('stored'); return `A search for one first value hands out ${Math.round(m[0].given * 10) / 10} rows on average. The shortest bar of each column is red. The ${w[3].name} needs ${(w[3].stored / w[0].stored).toFixed(1)} times as much memory as the ${w[0].name}.`; },
});

/* ---------------------------------------------------------------- 14.6 the fewest orders */
// searches as strings of column letters
J14.searches = {
  'three searches of store(P,F,Q)': { cols: 'PFQ', sets: ['P', 'Q', 'PF'] },
  'four searches of store(P,F,Q)': { cols: 'PFQ', sets: ['P', 'F', 'PF', 'PQ'] },
  'five searches, four columns': { cols: 'ABCD', sets: ['A', 'C', 'AB', 'AC', 'ABC'], x: { A: 0, C: 1.6, AB: -0.25, AC: 1.85, ABC: 0.8 } },
  'six searches, four columns': { cols: 'ABCD', sets: ['A', 'B', 'D', 'AB', 'BC', 'BCD'], x: { A: 0, B: 1, D: 2.3, AB: 0, BC: 1, BCD: 2.3 } },
};
J14.columns = (cols, set) => [...set].map((c) => cols.indexOf(c));
J14.chainsOf = (sets, links) => sets.filter((a) => !links.some((l) => l[1] === a)).map((a) => { const c = [a]; for (let l; (l = links.find((q) => q[0] === c.at(-1)));) c.push(l[1]); return c; });
J14.orderText = (cols, chain) => S.orderOf(chain.map((x) => J14.columns(cols, x)), cols.length).map((c) => cols[c]).join(', ');
J14.fewest = (q) => S.chains(q.sets.map((x) => J14.columns(q.cols, x))).length;
// boxes for the searches, one level for each size: { svg, at }
J14.boxes = (q, links, { sel, act, x = 24, y = 40 } = {}) => {
  const at = {}, sizes = [...new Set(q.sets.map((x) => x.length))].sort(); let o = ''; sizes.forEach((n, l) => { const row = q.sets.filter((x) => x.length === n), yy = y + (sizes.length - 1 - l) * 62; o += V.text(x, yy + 4, `${n} column${n > 1 ? 's' : ''}`, 'mut', { size: 11 }); row.forEach((s, i) => { at[s] = [x + 126 + (q.x ? q.x[s] : i) * 84, yy]; }); });
  for (const red of [false, true]) for (const a of q.sets) for (const b of q.sets) if (a.length < b.length && [...a].every((c) => b.includes(c)) && links.some((l) => l[0] === a && l[1] === b) === red) o += V.line(at[a][0], at[a][1] - 14, at[b][0], at[b][1] + 14, red ? 'acc' : 'mut', { sw: red ? 2.6 : 0.7 });
  for (const s of q.sets) { const w = 58; o += V.rect(at[s][0] - w / 2, at[s][1] - 14, w, 28, 'f-paper ' + (sel === s ? 'acc' : 'ink'), { sw: sel === s ? 2.2 : 1, act: act && act(s), name: `search ${[...s].join(', ')}` }) + V.code(at[s][0], at[s][1] + 4, [...s].join(','), 'b', { a: 'middle', act: act && act(s) }); }
  return { svg: o, at, bottom: y + (sizes.length - 1) * 62 };
};
Book.sketch('14/orders', {
  title: 'Serve all searches with the fewest orders', kind: 'puzzle', about: 'Each box is a search. Link it with a larger one that contains it: select the smaller box, then the larger. Every link saves one sorted copy.',
  params: { searches: { value: 'three searches of store(P,F,Q)', options: Object.keys(J14.searches) } },
  setup: ({ searches }) => J14.searches[searches], init: () => ({ links: [], sel: null, note: '' }),
  draw({ m, s }) {
    const b = J14.boxes(m, s.links, { sel: s.sel, act: (x) => 'box:' + x }), c = J14.chainsOf(m.sets, s.links), x = 420; let o = b.svg + V.line(404, 12, 404, 204, 'hair') + V.label(x, 22, `${c.length} sorted cop${c.length === 1 ? 'y' : 'ies'}`) + V.text(x + 110, 22, 'serves', 'mut', { size: 11 });
    c.forEach((chain, i) => { const y = 46 + i * 26; o += V.code(x, y, J14.orderText(m.cols, chain), 'b', { size: 12 }) + V.code(x + 110, y, chain.map((q) => [...q].join(',')).join('  '), '', { size: 12 }); }); return V.svg(212, o);
  },
  say: ({ m, s }) => { const n = J14.chainsOf(m.sets, s.links).length, best = J14.fewest(m); return (s.note ? s.note + ' ' : '') + (n === best ? `${n} orders serve all ${m.sets.length} searches, and fewer cannot.` : s.links.length ? `${n} orders so far. Fewer are possible.` : `Without links, each of the ${m.sets.length} searches needs an order of its own.`); },
  actions: [{ act: 'best', label: 'What chains() finds' }, { act: 'again', label: 'Remove all links' }],
  act(a, { s, m }) {
    if (a === 'again') { Object.assign(s, { links: [], sel: null, note: '' }); return; } if (a === 'best') { s.links = S.chains(m.sets.map((x) => J14.columns(m.cols, x))).flatMap((c) => c.slice(1).map((b, i) => [c[i], b].map((q) => m.sets.find((x) => J14.columns(m.cols, x).join() === q.join())))); s.sel = null; s.note = ''; return; }
    if (!a.startsWith('box:')) return; const b = a.slice(4), t = (x) => [...x].join(','); s.note = '';
    if (!s.sel) { s.sel = b; s.note = `Now select a larger search that contains ${t(b)}.`; return; } const from = s.sel; s.sel = null; if (from === b) return;
    if (!S.inside(J14.columns(m.cols, from), J14.columns(m.cols, b))) { s.note = `${t(b)} does not contain ${t(from)} and more, so no order can begin with both.`; return; }
    const had = s.links.some((l) => l[0] === from && l[1] === b); const lost = s.links.filter((l) => l[0] === from || l[1] === b); s.links = s.links.filter((l) => l[0] !== from && l[1] !== b); if (had) { s.note = 'The link is gone.'; return; } s.links = [...s.links, [from, b]]; if (lost.length) s.note = `A search has at most one link up and one link down, so ${lost.map((l) => `${t(l[0])} to ${t(l[1])}`).join(' and ')} had to go.`;
  },
});

/* ---------------------------------------------------------------- 14.7 classes instead of rows */
J14.names = ['head', 'tail', 'cur', 'item1', 'item2', 'item3', 'log', 'end'];
Book.sketch('14/classes', {
  title: 'One pair found, many rows new', kind: 'explorer', about: 'The relation same on eight names. Shaded cells are rows that held before. Select a cell to add its row: the red cells are all rows that this makes true.',
  params: {}, init: () => { const old = new S.Equivalence(); for (const p of [['head', 'tail'], ['head', 'cur'], ['item1', 'item2'], ['item1', 'item3'], ['log', 'log'], ['end', 'end']]) old.add(p); return { old, delta: null, last: null, known: false }; },
  draw({ s }) {
    const N = J14.names, fresh = new Set(s.delta ? [...s.delta].map(String) : []), old = (a, b) => s.old.has([a, b]) && !fresh.has(`${a},${b}`); let o = ''; const X = 84, Y = 42, C = 30, H = 24;
    N.forEach((b, j) => { o += V.text(X + j * C + C / 2, Y - 8, b, 'mut', { a: 'middle', size: 10 }); }); N.forEach((a, i) => { o += V.text(X - 8, Y + i * H + 16, a, '', { a: 'end', size: 11 }); N.forEach((b, j) => { const f = fresh.has(`${a},${b}`), me = s.last && s.last[0] === a && s.last[1] === b; o += V.rect(X + j * C, Y + i * H, C, H, f ? 'f-acc hair' : old(a, b) ? 'f-fill2 hair' : 'f-paper hair', { act: `pair:${a}:${b}`, name: `same(${a},${b})` }) + (me ? V.rect(X + j * C + 7, Y + i * H + 4, C - 14, H - 8, 'f-paper ink') : ''); }); });
    const rows = (s.delta ? s.delta.size : 0) + s.old.size, x = 372, view = new S.Equivalence(); view.absorb(s.old); if (s.delta) view.absorb(s.delta); const cls = [...view.classes.members.values()].map((l) => [...l].sort((p, q) => N.indexOf(p) - N.indexOf(q)));
    o += V.label(x, 34, 'classes') + (cls.length ? cls.map((l, i) => V.code(x, 56 + i * 20, l.join(' '), l.some((v) => s.last && s.last.includes(v)) ? 'b' : '', { size: 12 })).join('') : ''); o += V.label(x, 176, 'to be stored') + V.text(x, 196, `as rows: ${rows}`, 'b', { size: 13 }) + V.text(x, 216, `as classes: ${view.values} names, 2 words each`, 'b', { size: 13 }); return V.svg(246, o);
  },
  say: ({ s }) => { if (!s.last) return 'Four classes: 9 + 9 + 1 + 1 = 20 rows. What follows from `same(tail,item2)`?'; const n = s.delta ? s.delta.size : 0; return s.known ? `\`same(${s.last})\` held already. Nothing is new.` : `A rule has found one row, \`same(${s.last})\`. ${n} rows are new, and all of them belong to the delta.`; },
  actions: [{ act: 'again', label: 'Start over' }],
  act(a, { s }) { if (a === 'again') { Object.assign(s, Book.sketches['14/classes'].init()); return; } if (!a.startsWith('pair:')) return; const [, x, y] = a.split(':'); if (s.delta) s.old.absorb(s.delta); s.last = [x, y]; s.known = s.old.has([x, y]); s.delta = null; if (!s.known) { s.delta = s.old.empty(); s.delta.add([x, y]); s.delta.read(); } },
});

/* ---------------------------------------------------------------- 14.8 and 14.9 two threads, one leaf */
J14.newLeaf = () => ({ slots: [10, 20, 40, null, null], count: 3, version: 0 });
J14.want = { A: 30, B: 50 };
J14.steps = { false: ['read', 'write', 'count'], true: ['read', 'lock', 'write', 'count', 'unlock'] };
// run a schedule such as 'ABAB': the leaf and what both threads know after every step
J14.schedule = (order, check) => {
  const leaf = J14.newLeaf(), me = { A: {}, B: {} }, it = {}, done = {}, log = []; const show = (who, did) => log.push({ who, did, slots: [...leaf.slots], count: leaf.count, version: leaf.version, me: { A: { ...me.A }, B: { ...me.B } }, done: { ...done } }); show(null, 'start'); leaf.slots = leaf.slots.map((v) => v === null ? undefined : [v]);
  const gen = check ? S.insertChecked : S.insertUnsafe; for (const t of 'AB') it[t] = gen(leaf, [J14.want[t]], me[t]);
  for (const t of order) { if (done[t]) continue; if (it[t].next().done) done[t] = true; const raw = leaf.slots; leaf.slots = raw.map((v) => v === undefined ? null : v[0]); show(t, me[t].did); leaf.slots = raw; } return log;
};
J14.lost = (f) => { const have = f.slots.slice(0, f.count); return [10, 20, 40, 30, 50].filter((k) => !have.includes(k)); };
Book.sketch('14/leaf', {
  title: 'Two threads insert into one leaf', kind: 'scheduler', about: 'Thread A inserts 30 and thread B inserts 50. You decide who makes the next step. Try to lose a key.',
  params: { check: { value: false, label: 'check the version before writing' } },
  setup: ({ check }) => ({ check }), init: () => ({ order: '', tried: [] }),
  draw({ m, s }) {
    const log = J14.schedule(s.order, m.check), f = log.at(-1), over = f.done.A && f.done.B, lost = over ? J14.lost(f) : [], x0 = 200, W = 58; let o = V.label(24, 40, 'the leaf') + V.text(24, 58, `count ${f.count}`, f.did === 'count' ? 'acc b' : 'b', { size: 12 }) + (m.check ? V.text(84, 58, `version ${f.version}`, ['lock', 'unlock'].includes(f.did) ? 'acc b' : 'b', { size: 12 }) : '');
    f.slots.forEach((v, i) => { const inUse = i < f.count, hot = f.did === 'write' && log.length > 1 && log.at(-2).slots[i] !== v; o += V.rect(x0 + i * W, 24, W, 32, hot ? 'f-sel acc' : inUse ? 'f-fill ink' : 'f-paper hair', { sw: hot ? 2 : 1 }) + V.code(x0 + i * W + W / 2, 45, v ?? '', hot ? 'acc b' : inUse ? 'b' : 'mut', { a: 'middle', size: 14 }) + V.text(x0 + i * W + W / 2, 70, i, 'mut', { a: 'middle', size: 10 }); });
    o += V.text(x0 + 5 * W + 12, 45, m.check && f.version % 2 ? 'locked' : '', 'acc b', { size: 12 });
    [['A', 24], ['B', 350]].forEach(([t, x]) => { const q = f.me[t], last = f.who === t, steps = J14.steps[m.check], did = f.done[t] ? steps.length : q.did === undefined ? 0 : q.did === 'again' ? 0 : steps.indexOf(q.did) + 1; o += V.rect(x, 88, 306, 134, last ? 'f-paper acc' : 'f-paper hair', { sw: last ? 1.8 : 1 }) + V.text(x + 12, 108, `thread ${t}: insert ${J14.want[t]}`, 'b', { size: 12 });
      steps.forEach((w, i) => { const text = { read: m.check ? 'read version, count and keys' : 'read count and keys', lock: 'version unchanged? then lock', write: 'move keys, write the new one', count: 'write the new count', unlock: 'unlock: version + 1' }[w], y = 128 + i * 17; o += V.text(x + 12, y, i < did ? '✓' : i === did && !f.done[t] ? '▸' : '', i < did ? 'mut' : 'acc b', { size: 11 }) + V.text(x + 28, y, text, i < did ? 'mut' : i === did && !f.done[t] ? 'b' : '', { size: 11.5 }); });
      o += V.text(x + 204, 128, q.n === undefined ? '' : `count was ${q.n}`, '', { size: 11 }) + V.text(x + 204, 145, q.i === undefined ? '' : `place ${q.i}`, '', { size: 11 }) + V.text(x + 204, 162, m.check && q.seen !== undefined ? `version was ${q.seen}` : '', '', { size: 11 }) + V.text(x + 204, 179, m.check && q.retries ? `began again: ${q.retries}` : '', 'acc', { size: 11 }); });
    o += V.text(24, 246, `order of steps: ${s.order || 'none yet'}`, '', { size: 12 }) + V.text(656, 246, over ? (lost.length ? `lost: ${lost.join(', ')}` : 'all five keys are there') : '', lost.length ? 'acc b' : 'b', { a: 'end', size: 13 }); return V.svg(258, o);
  },
  say: ({ m, s }) => {
    const log = J14.schedule(s.order, m.check), f = log.at(-1), q = f.who && f.me[f.who], T = f.who; if (!T) return m.check ? 'The version is 0. An even version means that nobody is writing.' : 'The places 0 to 2 are in use.';
    if (f.done.A && f.done.B) { const lost = J14.lost(f); return lost.length ? `Both threads have finished, and ${lost.join(' and ')} ${lost.length === 1 ? 'is' : 'are'} missing, although nobody has reported an error.` : m.check ? 'Both threads have finished, and no key is lost. Is there an order of steps that loses one?' : `No key is lost, because ${s.order[0]} had finished before the other one read the leaf.`; }
    return { read: `${T} has read the leaf: ${q.n} keys, and the new one belongs at place ${q.i}.${m.check ? ` ${T} remembers version ${q.seen}.` : ' What it remembers is right for now.'}`, write: `${T} has moved the keys from place ${q.i} on and has written ${J14.want[T]}, relying on the count ${q.n} that it read.`, count: `${T} has written the count ${q.n + 1}.`, lock: `The version was still ${q.seen}, so nobody has written since ${T} read. It is ${q.seen + 1} now, and only ${T} may write.`, again: `${T} remembered version ${q.seen}${q.seen % 2 ? ', which is odd: somebody was writing' : `, but the leaf has version ${f.version}`}. What ${T} has read may be wrong, so it starts again.`, unlock: `${T} has finished. The version is ${f.version}, even again.` }[q.did];
  },
  actions: [{ act: 'A', label: 'A makes a step' }, { act: 'B', label: 'B makes a step' }, { act: 'back', label: 'Take back one step' }, { act: 'again', label: 'Start over' }],
  act(a, { s, m }) { if (a === 'again') s.order = ''; if (a === 'back') s.order = s.order.slice(0, -1); if ((a === 'A' || a === 'B') && s.order.length < 60) { const f = J14.schedule(s.order, m.check).at(-1); if (!f.done[a]) s.order += a; } },
});

/* ---------------------------------------------------------------- 14.10 the slowest worker */
J14.work = { 'one long queue and seven short ones': [40, 2, 2, 2, 2, 2, 2, 2], 'thirty-two queues of the same length': Array(32).fill(3) };
J14.divide = (queues, workers, how) => J14.once(`divide ${queues} ${workers} ${how}`, () => {
  const m = J14.rule(J14.queues(J14.work[queues]) + J14.rules, 3, [1, 0, 2]), rows = [...m.sources[0]];
  if (/free/.test(how)) { const r = J14.race(m, { threads: workers, keep: false }), one = S.spread(m.body, m.sources, [rows])[0]; const got = Array.from({ length: workers }, () => []), clock = got.map(() => 0), cost = S.spread(m.body, m.sources, rows.map((q) => [q])).map((q) => q.lines); rows.forEach((q, i) => { const t = clock.indexOf(Math.min(...clock)); got[t].push(q); clock[t] += cost[i]; }); return { m, rows, parts: S.spread(m.body, m.sources, got), one, r }; }
  return { m, rows, parts: S.spread(m.body, m.sources, S.partition(rows, workers, /name/.test(how) ? 0 : 1)), one: S.spread(m.body, m.sources, [rows])[0] };
});
Book.sketch('14/workers', {
  title: 'Who finishes last?', kind: 'prediction', paper: { show: true }, about: 'pts(P,O) :- pts(Q,R), load(P,Q,F), field(R,F,O). The rows of the first goal are divided among workers. A bar counts the lines that one worker touches for matching. Sending rows costs nothing here.',
  params: { queues: { value: 'one long queue and seven short ones', options: Object.keys(J14.work) }, how: { value: 'by the name Q', options: ['by the name Q', 'by the object R', 'each row to whoever is free'], label: 'divide the rows' }, workers: { value: 8, min: 2, max: 16, step: 2 }, show: { value: false, label: 'show the work' } },
  setup: ({ queues, workers, how }) => J14.divide(queues, workers, how),
  draw({ m, p }) {
    const n = m.parts.length, W = 400 / n, most = Math.max(...m.parts.map((q) => q.lines)), top = m.one.lines, H = 164, x0 = 56, y0 = 22; let o = V.label(24, 14, 'work of each worker') + V.line(x0, y0 + H, x0 + 408, y0 + H, 'ink'), avg = m.one.lines / n;
    m.parts.forEach((q, i) => { const h = q.lines / top * H; if (p.show) o += V.rect(x0 + 6 + i * W, y0 + H - h, W - 8, h, q.lines === most ? 'f-acc' : 'f-ink') + V.text(x0 + 2 + i * W + W / 2, y0 + H + 50, q.lines, q.lines === most ? 'acc b' : 'b', { a: 'middle', size: 10.5 }); else o += V.text(x0 + 2 + i * W + W / 2, y0 + H - 8, '?', 'mut', { a: 'middle', size: 12 }); o += V.text(x0 + 2 + i * W + W / 2, y0 + H + 16, i + 1, 'mut', { a: 'middle', size: 10.5 }) + V.text(x0 + 2 + i * W + W / 2, y0 + H + 33, q.rows.length, '', { a: 'middle', size: 10.5 }); });
    o += V.text(x0 - 6, y0 + H + 16, 'worker', 'mut', { a: 'end', size: 10.5 }) + V.text(x0 - 6, y0 + H + 33, 'rows', '', { a: 'end', size: 10.5 }); if (p.show) o += V.text(x0 - 6, y0 + H + 50, 'lines', 'b', { a: 'end', size: 10.5 }); if (p.show) o += V.line(x0, y0 + H - avg / top * H, x0 + 408, y0 + H - avg / top * H, 'mut dash') + V.text(x0 + 412, y0 + H - avg / top * H + 4, 'even share', 'mut', { size: 10.5 });
    const x = 500; o += V.text(x, 44, `${m.rows.length} rows of pts`, 'b', { size: 12 }) + V.text(x, 62, `one worker alone: ${num(top)}`, '', { size: 12 }) + (p.show ? V.text(x, 90, `slowest worker: ${num(most)}`, 'acc b', { size: 12 }) + V.text(x, 108, `${(top / most).toFixed(1)} times as fast`, 'b', { size: 12 }) : '');
    return V.svg(244, o);
  },
  say: ({ m, p }) => { const n = m.parts.length, most = Math.max(...m.parts.map((q) => q.lines)), other = /name/.test(p.how) ? 2 : 1; if (!p.show) return `The rows are divided. How many times as fast as one worker will ${n} workers be?`; const a = `The whole is finished when the slowest worker is: ${num(most)} of ${num(m.one.lines)} lines. ${n} workers are ${(m.one.lines / most).toFixed(1)} times as fast as one.`; return /free/.test(p.how) ? a + ' This needs a memory that all workers share.' : a + ` \`${m.m.body[other].rel}\` has no column ${/name/.test(p.how) ? 'Q' : 'R'}, so every worker needs a copy of its ${num(m.m.sources[other].size)} rows.`; },
});

/* ---------------------------------------------------------------- 14.11 threads or a better order */
J14.good = [0, 1, 2]; J14.poor = [0, 2, 1]; J14.few = [2, 4, 8, 16, 32]; J14.threads = [1, 2, 4, 8, 16, 32, 64];
J14.time = (queues, order, threads) => J14.once(`time ${queues} ${order} ${threads}`, () => J14.race(J14.rule(J14.queues(Array(queues).fill(4)) + J14.rules, 3, order), { threads }).ticks);
Book.sketch('14/threads', {
  title: 'More threads, or a better order?', kind: 'race', paper: { show: true }, about: 'Good order: load(P,Q,F), pts(Q,R), field(R,F,O). Poor order: load(P,Q,F), field(R,F,O), pts(Q,R). Every queue has four items.',
  params: { queues: { value: 8, options: J14.few.map(String), label: 'queues' }, threads: { value: 4, options: J14.threads.slice(0, 6).map(String), label: 'threads on the poor order' }, show: { value: false, label: 'show the result' } },
  setup: ({ queues, threads }) => ({ q: +queues, t: +threads, good: J14.time(+queues, J14.good, 1), poor: J14.time(+queues, J14.poor, +threads), list: J14.few.map((n) => [n, J14.time(n, J14.good, 1), J14.time(n, J14.poor, 1), J14.time(n, J14.poor, +threads)]) }),
  draw({ m, p }) {
    let o = V.label(24, 18, 'ticks until the rule is matched'); const top = Math.max(m.good, m.poor), bar = (y, t, v, cls) => V.text(24, y, t, 'b', { size: 12 }) + (p.show ? V.rect(24, y + 8, Math.max(2, v / top * 190), 15, cls) + V.text(32 + Math.max(2, v / top * 190), y + 20, num(v), 'b', { size: 12 }) : V.text(24, y + 20, '?', 'mut', { size: 13 }));
    o += bar(48, 'good order, 1 thread', m.good, 'f-acc') + bar(98, `poor order, ${m.t} thread${m.t > 1 ? 's' : ''}`, m.poor, 'f-ink') + V.text(24, 160, `${m.q} queues, so load has ${m.q} rows`, '', { size: 12 });
    if (p.show) o += V.plot({ x: 392, y: 34, w: 172, h: 160, logx: true, logy: true, xmin: 2, xmax: 32, ymin: 100, ymax: 200000, xticks: [2, 4, 8, 16, 32], yticks: [100, 1000, 10000, 100000], xlab: 'queues', ylab: 'ticks', mark: m.q, series: [{ name: 'poor, 1 thread', pts: m.list.map((r) => [r[0], r[2]]), cls: 'mut', dash: true }, ...(m.t > 1 ? [{ name: `poor, ${m.t}`, pts: m.list.map((r) => [r[0], r[3]]), cls: 'ink' }] : []), { name: 'good, 1', pts: m.list.map((r) => [r[0], r[1]]), cls: 'acc' }] }); else o += V.text(478, 110, 'the plot appears with the result', 'mut', { a: 'middle', size: 12 });
    return V.svg(234, o);
  },
  say: ({ m, p }) => !p.show ? `With one thread, the good order costs ${num(m.good)} ticks. Will ${m.t} thread${m.t > 1 ? 's' : ''} on the poor order be faster?` : m.poor > m.good ? `One thread on the good order needs ${num(m.good)} ticks. ${m.t} thread${m.t > 1 ? 's' : ''} on the poor order need${m.t > 1 ? '' : 's'} ${num(m.poor)}, ${(m.poor / m.good).toFixed(1)} times as many.${m.t > m.q ? ` Only ${m.q} of them have a row to work on.` : ''}` : `${m.t} threads on the poor order win here, with ${num(m.poor)} ticks against ${num(m.good)}. Double the number of queues and look again.${m.t > m.q ? ` Only ${m.q} of the threads have a row to work on.` : ''}`,
});
globalThis.J14 = J14;
