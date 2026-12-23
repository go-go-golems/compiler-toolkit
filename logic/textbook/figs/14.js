// figs/14.js: the static figures and printed runs of Chapter 14, all computed by lib/14.js.
const S = globalThis.Storage, D = globalThis.Datalog, J = globalThis.J14, pad = (s, n) => String(s).padEnd(n), lpad = (s, n) => String(s).padStart(n);
const KEYS = [50, 20, 70, 30, 60, 10, 40, 80, 90, 65], NEW = [17, 23];
// the relation of Sections 14.3 to 14.5: all pairs of 40 values, in order and in the mixed order of Interactive 14.4, without the row that is inserted by hand
const pairs = () => { const all = J.pairs['dense: every pair of a few values'](40); return { all, mixed: J.shuffle(all, L.rng(9)).filter((q) => String(q) !== String(NEW)) }; };
module.exports = {
  // every rule match for the program with six statements
  st_points_run: () => {
    const r = J.points([0, 1, 2, 3, 4, 5]), out = [pad('round', 8) + pad('rule', 6) + pad('rows used', 58) + 'new row'];
    for (const R of r.rounds) { let first = true; for (const j of R.joins) for (const m of j.matches) { out.push(pad(first ? R.n : '', 8) + pad(j.rule.n, 6) + pad(j.rule.body.map((g) => D.showGoal(g, m.env)).join('  '), 58) + (m.isNew ? D.showRow(j.rule.head.rel, m.row) : '')); first = false; } if (first) out.push(pad(R.n, 8) + 'nothing new'); }
    return out.join('\n');
  },
  // four lines of memory: two with rows, two with the addresses of the children
  st_node: () => {
    const x0 = 86, W = 36, H = 26; let o = ''; const line = (l, y, t) => V.text(x0 - 12, y + 17, t, 'mut', { a: 'end', size: 11 });
    o += line(0, 24, 'line 1') + V.rect(x0, 24, W, H, 'f-fill ink') + V.text(x0 + W / 2, 41, 'count', '', { a: 'middle', size: 10 }) + V.rect(x0 + W, 24, W, H, 'f-fill ink') + V.text(x0 + 1.5 * W, 41, 'vers.', '', { a: 'middle', size: 10 });
    for (let i = 0; i < 15; i++) { const y = i < 7 ? 24 : 60, x = i < 7 ? x0 + (2 + 2 * i) * W : x0 + 2 * (i - 7) * W; o += V.rect(x, y, 2 * W, H, 'f-paper ink') + V.line(x + W, y, x + W, y + H, 'hair') + V.text(x + W, y + 17, `row ${i + 1}`, '', { a: 'middle', size: 11 }); }
    o += line(1, 60, 'line 2') + line(2, 108, 'line 3') + line(3, 144, 'line 4');
    for (let i = 0; i < 16; i++) { const y = i < 8 ? 108 : 144, x = x0 + 2 * (i % 8) * W; o += V.rect(x, y, 2 * W, H, 'f-paper mut') + V.text(x + W, y + 17, `child ${i + 1}`, '', { a: 'middle', size: 11 }); }
    return V.svg(182, o + V.text(x0, 14, '16 words of 4 bytes', 'mut', { size: 11 }));
  },
  // the tree after some of the ten insertions
  st_btree_run: () => {
    const t = new S.BTree(3), show = { 70: '50, 20, 70: the node is full', 30: '30: split first, 50 goes up', 10: '60, 10: room on both sides', 40: '40: split 10 20 30', 90: '80, 90: split 60 70 80', 65: '65: the top node is split' }, at = [[0, 0], [228, 0], [456, 0], [0, 132], [228, 132], [456, 132]]; let o = '', n = 0; const before = new Set();
    for (const k of KEYS) { t.insert([k]); before.add(k); if (!show[k]) continue; const [x, y] = at[n], d = J.tree(t, { x: 0, y: y + 52, w: 21, gapX: 7, gapY: 40, keys: before, size: 12 }); o += V.text(x + 16, y + 20, show[k], 'b', { size: 11.5 }) + `<g transform="translate(${V.n(x + 14)},0)">${d.svg}</g>`; before.clear(); n++; }
    return V.svg(286, o + V.line(16, 136, 664, 136, 'hair'));
  },
  // the four searches: a first attempt that is stuck, and the links after one search has moved
  st_chains: () => {
    const q = J.searches['four searches of store(P,F,Q)'], a = J.boxes(q, [['P', 'PF']], { x: 16, y: 56 }), b = J.boxes(q, [['P', 'PQ'], ['F', 'PF']], { x: 356, y: 56 }), list = (x, links) => J.chainsOf(q.sets, links).map((c, i) => V.code(x, 172 + i * 18, J.orderText(q.cols, c), 'b') + V.text(x + 74, 172 + i * 18, `serves ${c.map((s) => [...s].join(',')).join(' and ')}`)).join('');
    return V.svg(222, V.text(16, 22, 'P is linked with P,F: nothing is left for F', 'b', { size: 12 }) + V.text(356, 22, 'P moves to P,Q, and F takes the free box', 'b', { size: 12 }) + a.svg + b.svg + V.line(338, 12, 338, 212, 'hair') + list(16, [['P', 'PF']]) + list(356, [['P', 'PQ'], ['F', 'PF']]));
  },
  // one insertion and one search in the sorted array, comparison by comparison
  st_count_array: () => {
    const { all, mixed } = pairs(), t = new S.SortedRows(); t.rows = all.filter((q) => String(q) !== '17,23'); const line = (l) => l.map((i) => lpad(i >> 3, 5)).join(''), pos = (l) => l.map((i) => lpad(i, 5)).join(''), new_ = S.touches(() => t.has(NEW)), n = t.size, at = S.place(t.rows, NEW), ins = S.touches(() => t.insert(NEW)), se = S.touches(() => [...t.range([17])]), k = se.compared.length, first = new Set(se.compared.map((i) => i >> 3));
    return [`insert (17,23) into ${J.num(n)} rows`, `  compare row  ${pos(new_.compared)}`, `  in line      ${line(new_.compared)}      ${new_.count} different lines`, `  move rows ${at} to ${n - 1} by one place: lines ${at >> 3} to ${n >> 3}      ${ins.count - new_.count} more, ${ins.count} in all`, '', `search for 17 in ${J.num(t.size)} rows`, `  compare row  ${pos(se.compared)}`, `  in line      ${line(se.compared)}      ${first.size} different lines`, `  go on from row 680 to row 720, which begins with 18: lines 85 to 90      ${se.count - first.size} more, ${se.count} in all`].join('\n');
  },
  // the same in the B-tree, node by node
  st_count_tree: () => {
    const { mixed } = pairs(), t = new S.BTree(S.capacityFor(2)); mixed.forEach((q) => t.insert(q)); const lv = [], ins = () => { const m = S.touches(() => t.has(NEW)); let node = t.root; for (let d = 0; ; d++) { const i = S.place(node.rows, NEW), own = m.lines.filter((l) => l >= node.id && l < node.id + 1024), rows = own.filter((l) => l < node.id + 512).map((l) => l - node.id + 1), kid = own.filter((l) => l >= node.id + 512).map((l) => l - node.id - 512 + 3); lv.push({ name: node.children ? d ? 'inner node' : 'top node' : 'leaf', n: node.rows.length, i, rows, kid }); if (!node.children) return m; node = node.children[i]; } }, m = ins(), all = S.touches(() => t.insert(NEW)), se = S.touches(() => [...t.range([17])]), by = new Map(t.nodes().map(({ node, depth }) => [Math.floor(node.id / 1024), depth])), at = [0, 0, 0], seen = [new Set(), new Set(), new Set()]; for (const l of se.lines) { const d = by.get(Math.floor(l / 1024)); at[d]++; seen[d].add(Math.floor(l / 1024)); }
    const out = [`insert (17,23) into ${J.num(t.size - 1)} rows`, '  ' + pad('node', 13) + pad('rows in it', 13) + pad('place', 9) + pad('lines for rows', 17) + pad('line for the child', 21) + 'together']; for (const q of lv) out.push('  ' + pad(q.name, 13) + pad(q.n, 13) + pad(q.i, 9) + pad(q.rows.join(' and '), 17) + pad(q.kid.join() || 'none', 21) + (q.rows.length + q.kid.length));
    return [...out, `  the leaf has room, and the row is written into its line ${2 + 2 * lv[2].i >> 4 ? 2 : 1}: ${all.count} lines in all`, '', 'search for 17', ...['top node', 'inner node', 'leaves'].map((name, d) => `  ${pad(d === 1 && seen[1].size > 1 ? 'inner nodes' : name, 13)}${seen[d].size} visited, ${at[d]} lines`), `  ${se.count} lines in all`].join('\n');
  },
  // the hash table with the rows of pts for a queue of one item
  st_hash: () => {
    const h = new S.Hashed(2), rows = [['head', 'n0'], ['item1', 'n1'], ['tail', 'n0'], ['tail', 'n1'], ['cur', 'n0'], ['cur', 'n1']]; h.table([0]); rows.forEach((q) => h.add(q)); const [test, by] = [...h.tables.values()], x0 = 128, W = 32.5; let o = '';
    const table = (y, t, name, sub) => { o += V.text(16, y + 14, name, 'b', { size: 11.5 }) + V.text(16, y + 28, sub, 'mut', { size: 11 }); for (let i = 0; i < 16; i++) { const v = t.slots[i]; o += V.rect(x0 + i * W, y, W, 24, v === undefined ? 'f-paper hair' : 'f-fill ink') + (v === undefined ? '' : V.text(x0 + i * W + W / 2, y + 16, v, 'b', { a: 'middle', size: 12 })); } };
    table(16, test, 'table for tests', 'by P and O'); const y = 88, w = 80; o += V.text(16, y + 16, 'rows', 'b', { size: 11.5 }) + V.text(16, y + 30, 'as they arrived', 'mut', { size: 11 }); rows.forEach((q, i) => { const x = x0 + i * 88; o += V.text(x + 2, y - 5, i, 'b', { size: 12 }) + V.rect(x, y, w, 36, 'f-paper ink') + V.code(x + w / 2, y + 15, q[0], '', { a: 'middle', size: 12 }) + V.code(x + w / 2, y + 30, q[1], '', { a: 'middle', size: 12 }); const p = by.next[i]; if (p !== undefined) { const a = x0 + p * 88; o += V.path(`M${x + 16},${y + 37} C${x + 6},${y + 58} ${a + w - 6},${y + 58} ${a + w - 16},${y + 39}`, 'acc', { arrow: 'ara', sw: 1.6 }); } });
    table(160, by, 'table for searches', 'by P'); return V.svg(192, o);
  },
  st_lost_run: () => run('ABABAB', false, { read: (f, q, t) => `sees ${q.n} keys, ${J.want[t]} belongs at place ${q.i}`, write: (f, q, t, p) => { const gone = p.slots.filter((v) => v !== null && !f.slots.includes(v)); return gone.length ? `writes ${J.want[t]} at place ${q.i}, over the ${gone[0]}` : `moves 40, writes ${J.want[t]} at place ${q.i}`; }, count: (f, q) => `writes the count ${q.n + 1}` }),
  st_version_run: () => run('ABABAAABBBBB', true, { read: (f, q, t) => `sees version ${q.seen}, ${q.n} keys, place ${q.i} for ${J.want[t]}`, lock: (f, q) => `version is still ${q.seen}: makes it ${q.seen + 1}`, again: (f, q) => `version is no longer ${q.seen}: starts again`, write: (f, q, t) => (q.i < q.n ? 'moves 40, ' : '') + `writes ${J.want[t]} at place ${q.i}`, count: (f, q) => `writes the count ${q.n + 1}`, unlock: (f) => `makes the version ${f.version}` }),
};
function run(order, check, text) {
  const log = J.schedule(order, check), cell = (v) => lpad(v ?? '.', 4), row = (f) => f.slots.map(cell).join('') + lpad(f.count, 8) + (check ? lpad(f.version, 9) : ''), out = [pad('', 10) + pad('  the leaf', 20) + lpad('count', 8) + (check ? lpad('version', 9) : ''), pad('at first', 10) + row(log[0])];
  log.slice(1).forEach((f, i) => out.push(pad(f.who, 10) + row(f) + '   ' + text[f.did](f, f.me[f.who], f.who, log[i]))); const lost = J.lost(log.at(-1)); return [...out, '', lost.length ? `Lost: ${lost.join(', ')}. Both threads have finished without an error.` : 'All five keys are in the leaf.'].join('\n');
}
