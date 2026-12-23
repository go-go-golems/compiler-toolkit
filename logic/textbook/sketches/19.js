// Chapter 19's interactives: insertion, proof counting, delete and rederive, heights, weights, and versions by rounds. Every result comes from lib/19.js.
const J19 = globalThis.J19 = {
  path: 'path(X,Y) :- edge(X,Y).\npath(X,Y) :- path(X,Z), edge(Z,Y).\n', trust: 'trusted(X) :- root(X).\ntrusted(Y) :- trusted(X), signs(X,Y).\n', two: 'two(X,Y) :- edge(X,Z), edge(Z,Y).\n',
  ring: ['ab', 'bc', 'ca', 'cd'], es: (l, rel = 'edge') => l.map((e) => `${rel}(${e[0]},${e[1]}).`).join('\n') + '\n', sign: (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n),
  list: (l, and = 'and') => l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} ${and} ${l[l.length - 1]}`, many: (n, w, ws = w + 's') => `${n} ${n === 1 ? w : ws}`,
  // graphs of keys: positions are parts of the panel's width and height; root(...) and signs(...) as short texts
  graphs: {
    'six keys': { at: { a: [0, .55], b: [.36, .06], d: [.36, .94], c: [.68, .62], f: [.8, .02], e: [1, .8] }, roots: 'a', signs: ['ab', 'ad', 'bc', 'bf', 'fb', 'dc', 'ce'], cut: 'signs(a,b)', low: { c: 'r' } },
    'a longer second way': { at: { a: [0, .15], b: [.33, .1], c: [.67, .1], d: [1, .1], e: [.2, .9], f: [.55, .9] }, roots: 'a', signs: ['ab', 'bc', 'cd', 'ae', 'ef', 'fc'], cut: 'signs(a,b)' },
    'two roots': { at: { a: [0, .1], b: [.45, .1], c: [.45, .9], d: [.95, .5], e: [0, .9] }, roots: 'ae', signs: ['ab', 'bc', 'cb', 'bd', 'cd', 'ec'], cut: 'root(e)' },
    'the running graph': { at: { a: [.15, .1], b: [.8, .1], c: [.8, .9], d: [.15, .9] }, roots: 'a', signs: ['ab', 'bc', 'ca', 'cd'], cut: 'root(a)' },
  },
  src: (g) => J19.trust + [...g.roots].map((r) => `root(${r}).`).join(' ') + '\n' + J19.es(g.signs, 'signs'),
  fact: (f) => Datalog.showRow(f.rel, f.row), names: (l) => l.filter((f) => /^trusted/.test(f)).map((f) => f.slice(8, -1)),
  // the drawing: node(k) -> { cls, tcls, tag, tagcls, sw, act }, edge(e) -> { cls, act }, root(k) -> 'yes' | 'cut' | ''
  keys(g, { x, y, w, h, node = () => ({}), edge = () => ({}), root = (k) => g.roots.includes(k) ? 'yes' : '', extra = [] }) {
    const P = (k) => [x + g.at[k][0] * w, y + g.at[k][1] * h], all = [...g.signs, ...extra]; let o = '', top = '';
    for (const e of all) {
      const [a, b] = [P(e[0]), P(e[1])], dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy), ux = dx / d, uy = dy / d, off = all.includes(e[1] + e[0]) ? 5 : 0, q = edge(e), cls = q.cls || 'ink', r0 = root(e[0]) ? 18 : 14, r1 = root(e[1]) ? 19 : 15;
      o += V.line(a[0] + ux * r0 - uy * off, a[1] + uy * r0 + ux * off, b[0] - ux * r1 - uy * off, b[1] - uy * r1 + ux * off, cls, { sw: /acc/.test(cls) ? 1.7 : 1.1, arrow: /acc/.test(cls) ? 'ara' : /mut|hair/.test(cls) ? 'arm' : 'ar' });
      const mid = off ? .34 : .46, mx = a[0] + dx * mid - uy * off, my = a[1] + dy * mid + ux * off; if (q.act) top += V.circle(mx, my, 6.5, 'f-paper ' + (/acc/.test(cls) ? 'acc' : 'ink'), { sw: 1.2, act: q.act, name: `${e[0]} signs ${e[1]}` }); if (q.cross) top += V.path(`M${mx - 5},${my - 5} L${mx + 5},${my + 5} M${mx - 5},${my + 5} L${mx + 5},${my - 5}`, 'acc', { sw: 1.8 });
    }
    for (const k of Object.keys(g.at)) { const [px, py] = P(k), q = node(k), rt = root(k); if (rt) o += V.circle(px, py, 17, rt === 'cut' ? 'mut dash' : 'ink', { sw: 1.1, act: q.rootAct, name: `root(${k})` }) + V.text(px, py - 22, rt === 'cut' ? 'root no more' : 'root', rt === 'cut' ? 'acc' : 'mut', { a: 'middle', size: 10.5 }); o += V.circle(px, py, 13, q.cls || 'f-paper ink', { sw: q.sw || 1.2, act: q.act, name: `key ${k}` }) + V.text(px, py + 4, k, 'b ' + (q.tcls || ''), { a: 'middle', size: 12, act: q.act }); if (q.tag !== undefined && q.tag !== '') o += V.text(px + (/r/.test((g.low || {})[k]) ? 9 : 0), py + (rt ? 31 : g.at[k][1] > .85 ? 26 : -18), q.tag, q.tagcls || 'mut', { size: 11, a: /r/.test((g.low || {})[k]) ? 'start' : 'middle' }); }
    return o + top;
  },
  // what deleting one fact does under a method: rows taken out, rows found again, cost
  cutRun(src, method, update) {
    const s = Incremental.start(src, method), r = Incremental.record(s, method, update), out = [], back = []; let up = false;
    for (const e of r.events) if (e.kind === 'round') { up = e.up; for (const [rel, rows] of Object.entries(e.changes)) if (s.program.derived.has(rel)) (up ? back : out).push(...rows.map((row) => Datalog.showRow(rel, row))); }
    const right = Incremental.factsOf(Incremental.recomputed(s).db), now = Incremental.factsOf(s.db); return { s, r, out, back, now, wrong: [...now].filter((f) => !right.has(f)), lost: r.lost, cost: r.cost };
  },
};

const ADDS = ['edge(s,a)', 'edge(d,a)', 'edge(b,d)', 'edge(d,e)'];
Book.sketch('19/insert', {
  title: 'The evaluation goes on', kind: 'stepper', about: 'The running graph is evaluated. Then one edge arrives. Each step is a round.',
  params: { edge: { value: 'edge(s,a)', options: ADDS, label: 'the new edge' } },
  setup: ({ edge }) => { const I = Incremental, s = I.start(J19.es(J19.ring) + J19.path, 'delete and rederive'), before = [...s.db.get('path')].map((r) => r.join('')), r = I.record(s, 'delete and rederive', { add: [edge] }), rounds = []; for (const e of r.events) if (e.kind === 'round') rounds.push({ delta: e.changes, matches: [] }); else rounds[rounds.length - 1].matches.push(e); const names = [...new Set((J19.ring.join('') + edge[5] + edge[7]).split(''))].sort(); return { before, rounds, names, e: edge[5] + edge[7], all: I.recomputed(s), scratch: I.record(I.copyState(s), 'recompute', {}).cost.matches }; },
  steps: (m) => m.rounds.length, k0: 1,
  draw({ m, k }) {
    const R = m.rounds[k - 1], known = new Set(m.before); let o = V.label(20, 18, 'edges') + V.graph(m.names.join(''), [...J19.ring, m.e], { cx: 92, cy: 108, r: 58, hot: new Set([m.e]) }); const fresh = new Set(k ? (m.rounds[k - 1].delta.path || []).map((r) => r.join('')) : []); for (let i = 0; i < k; i++) (m.rounds[i].delta.path || []).forEach((r) => known.add(r.join('')));
    o += V.code(268, 18, 'path', 'b', { a: 'middle' }) + V.grid(214, 46, m.names, m.names, 22, (a, b) => { const on = known.has(a + b), nw = fresh.has(a + b); return { cls: nw ? 'f-acc ink' : on ? 'f-ink ink' : 'f-paper hair', name: `path(${a},${b})` }; }, { colName: 'to', rowName: 'from' });
    o += V.rect(214, 172, 11, 11, 'f-acc ink') + V.text(231, 181, 'delta', 'mut') + V.rect(272, 172, 11, 11, 'f-ink ink') + V.text(289, 181, 'old', 'mut');
    o += V.label(360, 18, k ? `round ${k}` : 'before the update'); if (R) { const d = Object.entries(R.delta).flatMap(([rel, rows]) => rows.map((row) => J19.fact({ rel, row }))); o += V.text(360, 40, 'delta', 'mut') + V.code(398, 40, V.cut(d.join(' '), 37), 'acc', { size: 11 }); const seen = new Set(known);
      R.matches.forEach((e, i) => { const f = e.row.join(''), nw = !seen.has(f); seen.add(f); o += V.code(360, 64 + i * 19, `${e.rule.body.map((g) => Datalog.showGoal(g, e.env)).join(', ')}`, '', { size: 11 }) + V.code(536, 64 + i * 19, `path(${f[0]},${f[1]})`, nw ? 'acc b' : 'mut', { size: 11 }) + V.text(604, 64 + i * 19, nw ? 'new' : 'known', nw ? 'acc b' : 'mut'); }); if (!R.matches.length) o += V.text(360, 64, 'no rule match uses the delta: stop', 'mut', { size: 12 }); }
    else o += V.text(360, 42, `${m.before.length} rows of path are stored.`, '', { size: 12 });
    const n = m.rounds.slice(0, k).reduce((a, r) => a + r.matches.length, 0); return V.svg(214, o + V.text(360, 181, `${n} rule match${n === 1 ? '' : 'es'} so far. From scratch: ${m.scratch}.`, 'b', { size: 12 }));
  },
  say: ({ m, k }) => k === 0 ? 'The stored rows are complete for the four old edges. The red edge has just arrived.' : k === 1 ? 'The new edge is the delta. In the first round it is the only new row, so every match must use it.' : m.rounds[k - 1].matches.length ? 'The delta holds the rows that the round before has found. Each is matched with the old edges and with the new one.' : 'The last delta leads nowhere. All rows are complete again.',
});

const HAND = { 'edge(s,a)': '', 'edge(b,c)': '', 'edge(c,a)': '' };
Book.sketch('19/by-count', {
  title: 'Lower the counts by hand', kind: 'builder', about: 'All rule matches for the rows path(s,_). One edge is deleted. Cross out every match that uses a missing row, and only those.',
  params: { edge: { value: 'edge(s,a)', options: Object.keys(HAND), label: 'the deleted edge' } },
  setup: ({ edge }) => { const I = Incremental, src = J19.es([...J19.ring, 'sa']) + J19.path, p0 = I.program(src), st = I.emptyState(p0), run = I.record(st, 'count proofs', { add: p0.facts }); const ms = run.events.filter((e) => e.kind === 'match' && e.row[0] === 's').map((e) => ({ head: e.row[1], body: e.rule.body.map((g) => Datalog.showGoal(g, e.env)) })); I.methods['count proofs'](st, I.effective(p0, st.db, { remove: [edge] })); return { ms, end: 'abcd'.split('').filter((c) => st.db.get('path').has(['s', c])), right: 'abcd'.split('').filter((c) => I.recomputed(st).db.get('path').has(['s', c])) }; },
  init: () => ({ cut: [], note: '', done: false }),
  draw({ m, s, p }) {
    const count = (c) => m.ms.filter((q, i) => q.head === c && !s.cut.includes(i)).length, e = p.edge[5] + p.edge[7]; let o = V.label(20, 18, 'edges') + V.graph('abcds', [...J19.ring, 'sa'].filter((x) => x !== e), { cx: 92, cy: 112, r: 60 }); o += V.text(20, 200, 'deleted', 'mut') + V.code(66, 200, p.edge, 'acc b', { size: 12 });
    o += V.label(196, 18, 'rule matches, select one to cross it out'); m.ms.forEach((q, i) => { const y = 28 + i * 31, off = s.cut.includes(i); o += V.rect(196, y, 278, 24, off ? 'f-fill hair' : 'f-paper ink', { act: 'cut:' + i, name: `match ${i + 1}` }) + V.code(206, y + 16, `path(s,${q.head})`, off ? 'mut' : 'b', { size: 11.5, act: 'cut:' + i }) + V.text(276, y + 16, 'by', 'mut', { act: 'cut:' + i }) + V.code(294, y + 16, q.body.join(', '), off ? 'mut' : '', { size: 11.5, act: 'cut:' + i }); if (off) o += V.line(202, y + 12, 468, y + 12, 'acc', { sw: 1.4 }); });
    o += V.label(510, 18, 'matches of each row'); 'abcd'.split('').forEach((c, i) => { const n = count(c), y = 28 + i * 31, bad = s.done && n && !m.right.includes(c); o += V.rect(510, y, 100, 24, n ? `f-paper ${bad ? 'acc' : 'ink'}` : 'f-paper hair', { sw: bad ? 1.8 : 1 }) + V.code(520, y + 16, `path(s,${c})`, n ? '' : 'mut', { size: 11.5 }) + V.text(624, y + 17, n, n ? 'b' : 'acc b', { size: 14 }) + (n ? '' : V.line(516, y + 12, 604, y + 12, 'acc', { sw: 1.4 })); });
    return V.svg(212, o);
  },
  say: ({ s, p }) => s.note || `\`${p.edge}\` is gone. Which match needs it?`,
  actions: [{ act: 'end', label: 'No more matches to cross out' }, { act: 'again', label: 'Start over' }],
  act(a, { s, m, p }) {
    if (a === 'again') { Object.assign(s, { cut: [], note: '', done: false }); return; }
    const gone = new Set([p.edge, ...'abcd'.split('').filter((c) => !m.ms.some((q, i) => q.head === c && !s.cut.includes(i))).map((c) => `path(s,${c})`)]), broken = (q) => q.body.find((f) => gone.has(f));
    if (a === 'end') { const left = m.ms.find((q, i) => !s.cut.includes(i) && broken(q)); if (left) { s.note = `Not yet. The match for \`path(s,${left.head})\` uses \`${broken(left)}\`, which is gone.`; return; } s.done = true; const stay = 'abcd'.split('').filter((c) => !gone.has(`path(s,${c})`)), bad = stay.filter((c) => !m.right.includes(c)); s.note = bad.length ? `The counting is finished, and ${J19.list(bad.map((c) => `\`path(s,${c})\``))} are still there. Now look at the graph: does any edge leave s?` : `The counting is finished. ${stay.length ? `${J19.list(stay.map((c) => `\`path(s,${c})\``))} ${stay.length === 1 ? 'is' : 'are'} left` : 'Nothing is left'}, and that is right.`; return; }
    const i = +a.slice(4), q = m.ms[i]; if (s.done) { s.note = 'The counting is finished. Start over, or delete another edge.'; return; } if (s.cut.includes(i)) { s.note = 'This match is crossed out already.'; return; } const b = broken(q); if (!b) { s.note = `This match uses ${q.body.map((f) => `\`${f}\``).join(' and ')}. ${q.body.length > 1 ? 'Both rows are' : 'The row is'} still there, so the match still holds.`; return; }
    s.cut.push(i); const n = m.ms.filter((x, j) => x.head === q.head && !s.cut.includes(j)).length; s.note = `\`${b}\` is gone, so this match does not hold any more. \`path(s,${q.head})\` ${n ? `still has ${J19.many(n, 'match', 'matches')}, so it stays.` : 'has no match left, so it goes too.'}`;
  },
});

const DRILL = [
  { at: { a: [0, .5], b: [.33, .5], c: [.67, .5], d: [1, .5] }, roots: 'a', signs: ['ab', 'bc', 'cd'], cut: 'root(a)' },
  { at: { a: [0, .5], b: [.4, .5], c: [.75, .1], d: [.75, .9] }, roots: 'a', signs: ['ab', 'bc', 'cb', 'bd'], cut: 'signs(a,b)' },
  { at: { a: [.1, .1], b: [.8, .1], c: [.8, .9], d: [.1, .9] }, roots: 'ad', signs: ['ab', 'bc', 'ca', 'dc'], cut: 'root(a)' },
  { at: { a: [0, .5], b: [.35, .1], c: [.35, .9], d: [.7, .5], e: [1, .5] }, roots: 'a', signs: ['ab', 'ac', 'bd', 'cd', 'de'], cut: 'signs(a,b)' },
  { at: { a: [0, .5], b: [.28, .5], c: [.52, .5], d: [.76, .1], e: [1, .5], f: [.76, .9] }, roots: 'a', signs: ['ab', 'bc', 'cd', 'de', 'ef', 'fd', 'af'], cut: 'signs(b,c)' },
  { at: { a: [0, .1], b: [.35, .1], c: [.35, .9], d: [.75, .1], e: [.75, .9] }, roots: 'a', signs: ['ab', 'bc', 'bd', 'de', 'ed', 'cb'], cut: 'signs(b,d)' },
];
J19.drill = DRILL; J19.cutKey = (g) => /^root/.test(g.cut) ? { root: g.cut[5] } : { edge: g.cut[6] + g.cut[8] };
Book.sketch('19/survivors', {
  title: 'Which keys stay by mistake?', kind: 'drill', about: 'One fact is withdrawn, shown in red. Select every key that proof counting leaves in place although it is not trusted any more.',
  params: { n: { value: 1, min: 1, max: DRILL.length, step: 1, label: 'case' } }, setup: ({ n }) => { const g = DRILL[n - 1], r = J19.cutRun(J19.src(g), 'count proofs', { remove: [g.cut] }); return { g, r, wrong: J19.names(r.wrong), gone: J19.names(r.lost), ...J19.cutKey(g) }; }, init: () => ({ sel: [], shown: false }),
  draw({ m, s }) {
    const g = m.g; let o = J19.keys(g, { x: 60, y: 52, w: 400, h: 110, root: (k) => k === m.root ? 'cut' : g.roots.includes(k) ? 'yes' : '', edge: (e) => e === m.edge ? { cls: 'acc dash', cross: true } : { cls: s.shown && m.gone.includes(e[0]) ? 'mut dash' : 'ink' }, node: (k) => { const on = s.sel.includes(k), bad = s.shown && m.wrong.includes(k), out = s.shown && m.gone.includes(k); return { act: s.shown ? undefined : 'key:' + k, cls: bad ? 'f-paper acc' : out ? 'f-paper hair' : on ? 'f-sel acc' : 'f-paper ink', tcls: bad ? 'acc' : out ? 'mut' : '', sw: bad || on ? 2 : 1.2, ...(s.shown ? { tag: bad ? 'wrong' : out ? 'out' : '', tagcls: bad ? 'acc b' : 'mut' } : {}) }; } });
    o += V.label(510, 40, 'withdrawn') + V.code(510, 60, g.cut, 'acc b', { size: 12 }) + V.label(510, 96, s.shown ? 'you selected' : 'selected') + V.text(510, 116, s.sel.slice().sort().join(', ') || 'none', 'b', { size: 13 }); if (s.shown) o += V.label(510, 146, 'stay by mistake') + V.text(510, 166, m.wrong.join(', ') || 'none', 'acc b', { size: 13 });
    return V.svg(204, o);
  },
  say: ({ m, s }) => { if (!s.shown) return 'Follow the counts: each key has one match for every arrow from a trusted key, and one more if it is a root key.'; const ok = m.wrong.slice().sort().join() === s.sel.slice().sort().join(); return `${ok ? 'Yes.' : 'Not quite.'} ${m.wrong.length ? `Going back along the arrows from ${J19.list(m.wrong, 'or')}, one never comes to a root key.` : 'Counting is right here. Every key that is left can be traced back to a root key.'}`; },
  actions: [{ act: 'show', label: 'Check' }, { act: 'clear', label: 'Clear' }],
  act(a, { s }) { if (a === 'show') s.shown = true; else if (a === 'clear') { s.sel = []; s.shown = false; } else if (!s.shown) { const k = a.slice(4); s.sel = s.sel.includes(k) ? s.sel.filter((x) => x !== k) : [...s.sel, k]; } },
});

Book.sketch('19/withdraw', {
  title: 'Take out too much, then put back', kind: 'builder', about: 'Step 1: select every key that has lost a match, again and again. Step 2: select every key that a remaining key has signed, or that is a root key.',
  params: { graph: { value: 'six keys', options: Object.keys(J19.graphs) } },
  setup: ({ graph }) => { const g = J19.graphs[graph], r = J19.cutRun(J19.src(g), 'delete and rederive', { remove: [g.cut] }); return { g, r, out: J19.names(r.out), lost: J19.names(r.lost), ...J19.cutKey(g) }; }, init: () => ({ out: [], back: [], phase: 1, note: '' }),
  draw({ m, s }) {
    const g = m.g, inn = (k) => !s.out.includes(k) || s.back.includes(k); let o = J19.keys(g, { x: 60, y: 60, w: 380, h: 130, root: (k) => k === m.root ? 'cut' : g.roots.includes(k) ? 'yes' : '', edge: (e) => e === m.edge ? { cls: 'acc dash', cross: true } : { cls: s.phase === 1 ? (s.out.includes(e[0]) ? 'acc' : 'ink') : inn(e[0]) ? 'ink' : 'mut dash' }, node: (k) => ({ act: s.phase < 3 ? 'key:' + k : undefined, cls: s.back.includes(k) ? 'f-fill2 ink' : inn(k) ? 'f-paper ink' : 'f-paper mut dash', tcls: inn(k) ? '' : 'mut', tag: s.back.includes(k) ? 'back' : inn(k) ? undefined : 'out', tagcls: s.back.includes(k) ? 'b' : 'mut' }) });
    o += V.label(490, 30, 'withdrawn') + V.code(490, 50, g.cut, 'acc b', { size: 12 }); ['take out', 'put back', 'finished'].forEach((t, i) => { const on = s.phase === i + 1; o += V.text(490, 84 + i * 18, `${i + 1}. ${t}`, on ? 'acc b' : 'mut', { size: 12 }); });
    return V.svg(224, o + V.text(490, 154, `taken out: ${s.out.join(' ') || 'none'}`, '', { size: 12 }) + V.text(490, 172, `put back: ${s.back.join(' ') || 'none'}`, '', { size: 12 }) + V.text(490, 198, s.phase === 1 ? 'red arrows: lost matches' : 'dashed: no match', 'mut'));
  },
  say: ({ m, s }) => s.note || (m.edge ? `The key ${m.edge[1]} has lost a match, because the signature from ${m.edge[0]} is withdrawn. Take ${m.edge[1]} out, without asking whether it has another match.` : `The key ${m.root} has lost its first match. Take it out.`),
  actions: [{ act: 'next', label: 'This step is finished' }, { act: 'again', label: 'Start over' }],
  act(a, { s, m }) {
    const g = m.g, inn = (k) => !s.out.includes(k) || s.back.includes(k), hit = (k) => k === m.root ? `the fact \`root(${k})\`` : m.edge && m.edge[1] === k ? `the signature from ${m.edge[0]}` : (() => { const e = g.signs.find((x) => x[1] === k && s.out.includes(x[0])); return e ? `the match with ${e[0]}, which is out` : ''; })(), why = (k) => g.roots.includes(k) && k !== m.root ? 'it is a root key' : (() => { const e = g.signs.find((x) => x[1] === k && x !== m.edge && inn(x[0]) && x[0] !== k); return e ? `${e[0]} has signed it, and ${e[0]} is trusted` : ''; })();
    if (a === 'again') { Object.assign(s, { out: [], back: [], phase: 1, note: '' }); return; }
    const keys = Object.keys(g.at); if (s.phase === 3) { s.note = 'All done. Choose another graph for practice.'; return; }
    if (a === 'next') {
      if (s.phase === 1) { const k = keys.find((x) => !s.out.includes(x) && hit(x)); if (k) { s.note = `Not yet. ${k} has lost ${hit(k)}.`; return; } s.phase = 2; s.note = `${J19.many(s.out.length, 'key is', 'keys are')} out. Now look for keys that a remaining key still supports.`; return; }
      const k = s.out.find((x) => !s.back.includes(x) && why(x)); if (k) { s.note = `Not yet. ${k} can come back: ${why(k)}.`; return; } s.phase = 3; const gone = s.out.filter((x) => !s.back.includes(x)); s.note = `Right. ${s.out.length} taken out, ${s.back.length} put back, ${gone.length ? `${J19.list(gone.sort())} ${gone.length === 1 ? 'is' : 'are'} not trusted any more` : 'and nothing was lost in the end'}.`; return;
    }
    const k = a.slice(4);
    if (s.phase === 1) { if (s.out.includes(k)) { s.note = `${k} is out already.`; return; } const h = hit(k); if (!h) { s.note = `${k} has not lost a match so far. Leave it alone.`; return; } s.out.push(k); const to = g.signs.filter((e) => e[0] === k && !s.out.includes(e[1])).map((e) => e[1]); s.note = `${k} has lost ${h}, so it is out. ${to.length ? `Now ${J19.list(to)} ${to.length === 1 ? 'has' : 'have'} lost a match too.` : 'No further key loses a match by this.'}`; return; }
    if (!s.out.includes(k)) { s.note = `${k} was never taken out.`; return; } if (s.back.includes(k)) { s.note = `${k} is back already.`; return; } const w = why(k); if (!w) { const by = g.signs.filter((e) => e[1] === k && e !== m.edge).map((e) => e[0]); s.note = by.length ? `${k} is signed by ${J19.list(by)}, and ${by.length === 1 ? 'that key is' : 'these keys are'} out as well. So ${k} stays out for now.` : `Nobody signs ${k} any more.`; return; } s.back.push(k); s.note = `${k} is back: ${w}.`;
  },
});

Book.sketch('19/heights', {
  title: 'How far does a deletion spread?', kind: 'comparison', about: 'The number beside a key is its height. Select the small circle on an arrow to withdraw that signature.',
  params: { graph: { value: 'six keys', options: Object.keys(J19.graphs) } }, setup: ({ graph }) => { const g = J19.graphs[graph], s = Incremental.start(J19.src(g), 'by height'); return { g, h: Object.fromEntries(Object.keys(g.at).map((k) => [k, s.heights.get('trusted').get(JSON.stringify([k]))])) }; }, init: () => ({ e: null }),
  draw({ m, s }) {
    const g = m.g; let o = '';
    [['delete and rederive', 'delete and rederive', 36], ['look for a lower match first', 'by height', 386]].forEach(([title, method, x], i) => {
      const r = s.e && J19.cutRun(J19.src(g), method, { remove: [`signs(${s.e[0]},${s.e[1]})`] }), out = r ? J19.names(r.out) : [], back = r ? J19.names(r.lost) : []; o += V.label(x - 16, 18, title);
      o += J19.keys(g, { x, y: 58, w: 250, h: 124, edge: (e) => ({ cls: e === s.e ? 'acc dash' : 'ink', act: 'cut:' + e, cross: e === s.e }), node: (k) => { const gone = back.includes(k), re = out.includes(k) && !gone, h = r && i ? r.s.heights.get('trusted').get(JSON.stringify([k])) : m.h[k]; return { cls: gone ? 'f-paper mut dash' : re ? 'f-fill2 acc' : 'f-paper ink', tcls: gone ? 'mut' : '', sw: re ? 1.8 : 1.2, tag: gone ? 'out' : re ? (i ? `${m.h[k]}, now ${h}` : 'out, back') : i ? h : '', tagcls: re ? 'acc' : 'mut' }; } });
      o += V.text(x - 16, 222, r ? `${out.length} taken out, ${out.length - back.length} put back` : 'nothing withdrawn yet', 'b', { size: 12 }) + (r ? V.text(x - 16, 240, `${J19.many(r.cost.matches, 'rule match', 'rule matches')}, ${J19.many(r.cost.searches, 'search', 'searches')}`, 'mut', { size: 12 }) : '');
    });
    return V.svg(250, o + V.line(345, 10, 345, 240, 'hair'));
  },
  say: ({ m, s }) => { if (!s.e) return 'Before you select an arrow, say which keys will be taken out on each side.'; const k = s.e[1], g = m.g, low = g.signs.filter((e) => e[1] === k && e !== s.e && m.h[e[0]] < m.h[k]).map((e) => e[0]); return `${s.e[0]} withdraws its signature for ${k}. ${g.roots.includes(k) ? `${k} is a root key, and the fact \`root(${k})\` is lower than any key. So on the right it stays.` : low.length ? `${k} has height ${m.h[k]}, and ${J19.list(low)}, which is lower, has signed it too. So on the right it stays.` : `${k} has height ${m.h[k]}. No lower key has signed it, so it is taken out on both sides.`}`; },
  actions: [{ act: 'none', label: 'Restore the signature' }], act(a, { s }) { s.e = a === 'none' ? null : a.slice(4); },
});

const WG = { have: ['ab', 'bc', 'ca', 'cd'], may: ['da', 'bd', 'ac'] };
J19.terms = (delta) => { const D = Datalog, rule = D.program('edge(a,b).\n' + J19.two).rules[0], rows = (l) => { const w = new Incremental.Weighted(); l.forEach(([e, n]) => w.add([e[0], e[1]], n)); return w; }, old = rows(WG.have.map((e) => [e, 1])), ch = rows(Object.entries(delta)), term = (A, B) => [...Incremental.weightedJoin(rule.body, [A, B])].map(([env, n]) => ({ a: env.X + env.Z, b: env.Z + env.Y, head: env.X + env.Y, n })); return { old, ch, parts: [['change × old', term(ch, old)], ['change × change', term(ch, ch)], ['old × change', term(old, ch)]], full: (which) => { const w = new Incremental.Weighted(); which.forEach((t) => t.forEach((q) => w.add([q.head[0], q.head[1]], q.n))); return w; }, before: term(old, old), after: (() => { const nw = Incremental.plus(old, ch), w = new Incremental.Weighted(); term(nw, nw).forEach((q) => w.add([q.head[0], q.head[1]], q.n)); return w; })() }; };
Book.sketch('19/weights', {
  title: 'The join of two changes', kind: 'explorer', about: 'The rule is two(X,Y) :- edge(X,Z), edge(Z,Y). Select edges to delete or add them. Each block lists the matches of one term.',
  params: { all: { value: true, label: 'count the term change × change' } }, setup: () => ({}), init: () => ({ d: { ca: -1, da: 1 } }),
  draw({ s, p }) {
    const T = J19.terms(s.d), used = T.parts.filter((_, i) => p.all || i !== 1).map((q) => q[1]), sum = T.full(used), J = J19.sign; let o = V.label(20, 18, 'edge') + V.text(96, 18, 'old', 'mut', { a: 'middle' }) + V.text(136, 18, 'change', 'mut', { a: 'middle' });
    [...WG.have, ...WG.may].forEach((e, i) => { const y = 28 + i * 25, had = WG.have.includes(e), d = s.d[e] || 0; o += V.rect(20, y, 50, 20, d ? 'f-paper acc' : had ? 'f-paper ink' : 'f-paper hair', { act: 'flip:' + e, name: `edge(${e[0]},${e[1]})`, sw: d ? 1.7 : 1 }) + V.code(45, y + 14, `${e[0]},${e[1]}`, had && !d ? '' : d ? 'acc' : 'mut', { a: 'middle', act: 'flip:' + e }) + V.text(96, y + 15, had ? 1 : 0, had ? 'b' : 'mut', { a: 'middle', size: 13 }) + V.text(136, y + 15, d ? J(d) : 0, d ? 'acc b' : 'mut', { a: 'middle', size: 13 }); });
    T.parts.forEach(([t, l], i) => { const y0 = 18 + i * 74, off = i === 1 && !p.all; o += V.label(186, y0, t, off ? 'mut' : 'ink'); if (!l.length) o += V.text(186, y0 + 20, 'no match', 'mut'); const n = 3; l.slice(0, l.length > 2 * n ? 2 * n - 1 : 2 * n).forEach((q, j) => { const x = 186 + Math.floor(j / n) * 152, y = y0 + 19 + (j % n) * 16; o += V.code(x, y, `${q.a}·${q.b}`, off ? 'mut' : '', { size: 11 }) + V.code(x + 50, y, `${q.head[0]},${q.head[1]}`, off ? 'mut' : 'b', { size: 11 }) + V.text(x + 82, y, J(q.n), off ? 'mut' : q.n < 0 ? 'acc b' : 'b', { size: 12 }); }); if (l.length > 2 * n) o += V.text(186 + 152, y0 + 19 + 32, `and ${l.length - 2 * n + 1} more`, 'mut'); });
    o += V.label(510, 18, 'two') + ['old', 'change', 'new'].map((t, i) => V.text(556 + i * 44, 18, t, 'mut', { a: 'middle' })).join(''); const old = T.full([T.before]), rows = [...new Set([...old, ...sum, ...T.after].map(([r]) => r.join('')))].sort();
    rows.slice(0, 10).forEach((r, i) => { const y = 42 + i * 18, a = old.weight([...r]), c = sum.weight([...r]), bad = a + c !== T.after.weight([...r]); o += V.code(510, y, `${r[0]},${r[1]}`, '', { size: 12 }) + V.text(556, y, a, a ? '' : 'mut', { a: 'middle', size: 12 }) + V.text(600, y, c ? J(c) : 0, c ? 'acc b' : 'mut', { a: 'middle', size: 12 }) + V.text(644, y, a + c < 0 ? J(a + c) : a + c, bad ? 'acc b' : 'b', { a: 'middle', size: 12 }) + (bad ? V.rect(630, y - 13, 28, 17, 'acc', { sw: 1.6 }) : ''); });
    return V.svg(236, o);
  },
  say: ({ s, p }) => { const T = J19.terms(s.d), sum = T.full(T.parts.filter((_, i) => p.all || i !== 1).map((q) => q[1])), want = Incremental.minus(T.after, T.full([T.before])), bad = [...Incremental.minus(sum, want)].map(([r]) => `(${r.join(',')})`); return bad.length ? `Without the middle term the number of ${J19.list(bad)} is wrong. The framed numbers are not what a new evaluation gives.` : Object.values(s.d).some(Boolean) ? 'Old plus change gives exactly the numbers that a new evaluation would find.' : 'Nothing has changed, so all three terms are empty.'; },
  actions: [{ act: 'path', label: 'Delete (a,b) and (b,c)' }, { act: 'clear', label: 'No change' }], act(a, { s }) { if (a === 'clear') s.d = {}; else if (a === 'path') s.d = { ab: -1, bc: -1 }; else { const e = a.slice(5); if (s.d[e]) delete s.d[e]; else s.d[e] = WG.have.includes(e) ? -1 : 1; } },
});

const HIST = {
  'd becomes a root key, then a stops being one': { roots: 'a', updates: [{ add: ['root(d)'] }, { remove: ['root(a)'] }], names: ['root(a)', '+ root(d)', '− root(a)'] },
  'b becomes a root key, then b signs c no more': { roots: 'a', updates: [{ add: ['root(b)'] }, { remove: ['signs(b,c)'] }], names: ['root(a)', '+ root(b)', '− signs(b,c)'] },
  'a signature is withdrawn and given again': { roots: 'a', updates: [{ remove: ['signs(b,c)'] }, { add: ['signs(b,c)'] }], names: ['root(a)', '− signs(b,c)', '+ signs(b,c)'] },
};
J19.history = (h) => { const I = Incremental, g = J19.graphs['the running graph'], s = I.start(J19.src({ ...g, roots: h.roots }), 'weights by round'), cols = [s.before.known.get('trusted').map((w) => new Map([...(w || [])].map(([r, n]) => [r[0], n])))]; for (const u of h.updates) { I.record(s, 'weights by round', u); cols.push(s.now.known.get('trusted').map((w) => new Map([...(w || [])].map(([r, n]) => [r[0], n])))); } const N = 4, keys = 'abcd'.split(''), entry = (v, r, k) => cols[v][r]?.get(k) || 0, known = (v, r, k) => { let n = 0; for (let i = 0; i <= v; i++) for (let j = 1; j <= r; j++) n += entry(i, j, k); return n; }; return { cols, N, keys, entry, known }; };
Book.sketch('19/rounds', {
  title: 'A table of input versions by rounds', kind: 'puzzle', paper: { solution: true }, about: 'Left: the keys known after each round. Right: the entries. Select a letter to change its entry from nothing to +1, to −1, and back.',
  params: { history: { value: Object.keys(HIST)[0], options: Object.keys(HIST) }, solution: { value: false, label: 'show the solution' } },
  setup: ({ history }) => ({ h: HIST[history], ...J19.history(HIST[history]) }), init: () => ({ e: {}, note: '', bad: null }),
  draw({ m, s, p }) {
    const val = (v, r, k) => v === 0 || p.solution ? m.entry(v, r, k) : s.e[`${v}${r}${k}`] || 0; let o = V.label(20, 18, 'known after the round') + V.label(330, 18, 'entries'); const Y = (r) => 58 + (r - 1) * 36;
    for (let v = 0; v < 3; v++) o += V.text(56 + v * 86 + 42, 36, `version ${v}`, 'b', { a: 'middle' }) + V.code(56 + v * 86 + 42, 50, m.h.names[v], 'mut', { a: 'middle', size: 9.8 * (m.h.names[v].length > 12 ? .98 : 1) + .2 }) + V.text(330 + v * 114 + 54, 36, `version ${v}`, 'b', { a: 'middle' }) + V.code(330 + v * 114 + 54, 50, m.h.names[v], 'mut', { a: 'middle', size: 10 });
    for (let r = 1; r <= m.N; r++) { o += V.text(24, Y(r) + 20, r, 'mut', { size: 12 }); for (let v = 0; v < 3; v++) {
      const x = 56 + v * 86, set = m.keys.filter((k) => m.known(v, r, k)); o += V.rect(x, Y(r), 84, 30, 'f-paper hair') + (set.length ? V.code(x + 42, Y(r) + 20, set.join(' '), '', { a: 'middle', size: 13 }) : V.text(x + 42, Y(r) + 20, 'nothing', 'mut', { a: 'middle' }));
      const X = 330 + v * 114, bad = s.bad && s.bad[0] === v && s.bad[1] === r; o += V.rect(X, Y(r), 110, 30, bad ? 'f-paper acc' : 'f-paper hair', { sw: bad ? 1.8 : 1 }); m.keys.forEach((k, i) => { const n = val(v, r, k), act = v && !p.solution ? `e:${v}${r}${k}` : undefined; o += V.rect(X + 4 + i * 26, Y(r) + 4, 24, 22, n ? (n > 0 ? 'f-fill2 ink' : 'f-paper acc') : 'f-paper ' + (v ? 'hair' : 'f-paper'), { act, sw: n < 0 ? 1.7 : v || n ? 1 : 0, name: `${k} in version ${v}, round ${r}` }) + (n || v ? V.code(X + 16 + i * 26, Y(r) + 19, n ? (n > 0 ? '+' : '−') + k : k, n > 0 ? 'b' : n < 0 ? 'acc b' : 'mut', { a: 'middle', size: 12, act }) : ''); });
    } }
    return V.svg(208, o);
  },
  say: ({ s, p }) => p.solution ? 'The complete table. Every entry is +1 or −1 for one key.' : s.note || 'Version 0 is filled in. Go on with version 1, round 1.',
  actions: [{ act: 'check', label: 'Check' }, { act: 'clear', label: 'Clear' }],
  act(a, { s, m, p }) {
    if (a === 'clear') { s.e = {}; s.note = ''; s.bad = null; return; } if (p.solution) return;
    if (a === 'check') { for (let v = 1; v < 3; v++) for (let r = 1; r <= m.N; r++) for (const k of m.keys) { const mine = s.e[`${v}${r}${k}`] || 0, want = m.entry(v, r, k); if (mine === want) continue; let n = 0; for (let i = 0; i <= v; i++) for (let j = 1; j <= r; j++) n += i ? s.e[`${i}${j}${k}`] || 0 : m.entry(0, j, k); s.bad = [v, r]; s.note = `Look at version ${v}, round ${r}. The entries for ${k} there, above and to the left add up to ${n < 0 ? '−' + -n : n}, but ${k} is ${m.known(v, r, k) ? 'known, so the sum must be 1' : 'not known, so the sum must be 0'}.`; return; } s.bad = null; s.note = 'Every sum is right. The table is complete.'; return; }
    const key = a.slice(2), n = s.e[key] || 0; s.e[key] = n === 0 ? 1 : n === 1 ? -1 : 0; s.bad = null; const [v, r, k] = key; let t = 0; for (let i = 0; i <= +v; i++) for (let j = 1; j <= +r; j++) t += i ? s.e[`${i}${j}${k}`] || 0 : m.entry(0, j, k); s.note = `The entries for ${k} up to version ${v} and round ${r} add up to ${t < 0 ? '−' + -t : t}.`;
  },
});

const LOOPS = { 'root(d) is added': [{ add: ['root(d)'] }], 'then root(a) is removed': [{ add: ['root(d)'] }, { remove: ['root(a)'] }], 'signs(c,a) is removed': [{ remove: ['signs(c,a)'] }], 'signs(d,b) is added': [{ add: ['signs(d,b)'] }], 'root(b) for root(a)': [{ add: ['root(b)'], remove: ['root(a)'] }] };
J19.loop = (us) => { const I = Incremental, s = I.start(J19.src(J19.graphs['the running graph']), 'weights by round'); let before, r; for (const u of us) { before = I.copyState(s).before; r = I.record(s, 'weights by round', u); } const input = [...s.now.known].flatMap(([rel, l]) => s.program.input.has(rel) && l[0] ? [...l[0]].map(([row, n]) => `${Datalog.showRow(rel, row)} ${J19.sign(n)}`) : []); return { s, before, now: s.now, r, input, last: Math.max(...[before, s.now].flatMap((t) => [t.known.get('trusted').length - 1, t.found.get('trusted').length - 1])) }; };
// the four blocks: known and found, before and now; only rounds up to k are filled in now
J19.blocks = (m, k, { whole = false } = {}) => {
  const J = J19.sign, keys = 'abcd'.split(''), n = Math.max(4, m.last), X = (r) => 146 + (r - 1) * 46, W = (t, kind, r, c) => t[kind].get('trusted')[r]?.weight([c]) || 0; let o = V.text(20, 16, 'changed input, round 0:', 'mut', { size: 11 }) + V.code(146, 16, m.input.join(', '), 'acc b', { size: 11.5 }) + V.label(20, 40, 'round'); for (let r = 1; r <= n; r++) o += V.text(X(r) + 20, 40, r, !whole && r === k ? 'acc b' : 'mut', { a: 'middle', size: 12 });
  [['known', 'before'], ['known', 'now'], ['found', 'before'], ['found', 'now']].forEach(([kind, when], b) => { const y0 = 50 + b * 80 + (b > 1 ? 8 : 0), t = m[when]; o += V.code(20, y0 + 14, kind, 'b', { size: 12.5 }) + V.text(62, y0 + 14, when, '', { size: 12 }); keys.forEach((c, i) => { o += V.code(135, y0 + 14 + i * 18, c, 'mut', { a: 'middle', size: 11.5 }); for (let r = 1; r <= n; r++) { const w = when === 'before' || r <= k ? W(t, kind, r, c) : 0, read = !whole && kind === 'known' && r <= k - 1; o += V.rect(X(r), y0 + i * 18, 40, 18, `${read && w ? 'f-fill2' : 'f-paper'} hair`) + (w ? V.text(X(r) + 20, y0 + 13 + i * 18, J(w), w < 0 ? 'acc b' : 'b', { a: 'middle', size: 12 }) : ''); } }); });
  return { svg: o, right: X(n) + 40, height: 378 };
};
J19.inVersion = (e) => e.rule.body.length > 1 || e.inVersions.length > 1 ? e.inVersions.join(', ') : e.inVersions[0];
Book.sketch('19/loop', {
  title: 'One input version, round by round', kind: 'timeline', about: 'Rules: trusted(X) :- root(X) and trusted(Y) :- trusted(X), signs(X,Y). Each step is one round of the new input version.',
  params: { update: { value: 'then root(a) is removed', options: Object.keys(LOOPS), label: 'the last update' } }, setup: ({ update }) => J19.loop(LOOPS[update]), steps: (m) => m.last, k0: 1,
  draw({ m, k }) {
    const J = J19.sign, b = J19.blocks(m, k), x0 = b.right + 40; let o = b.svg; const ev = m.r.events.filter((e) => e.round === k); o += V.label(x0, 40, `matches of round ${k}`); if (!ev.length) o += V.text(x0, 64, 'no match with a change', 'mut', { size: 12 });
    ev.slice(0, 8).forEach((e, i) => { const y = 64 + i * 38; o += V.code(x0, y, e.rule.body.map((g) => Datalog.showGoal(g, e.env)).join(', '), '', { size: 11 }) + V.text(x0 + 12, y + 15, 'gives', 'mut') + V.code(x0 + 44, y + 15, e.row[0], 'b', { size: 12 }) + V.text(x0 + 58, y + 15, J(e.n), e.n < 0 ? 'acc b' : 'b', { size: 12 }) + V.code(x0 + 90, y + 15, J19.inVersion(e), 'mut', { size: 11 }); });
    return V.svg(b.height, o, Math.max(680, x0 + 230));
  },
  say: ({ m, k }) => { const ev = m.r.events.filter((e) => e.round === k), now = m.now.known.get('trusted')[k] || [], ch = [...now].map(([r, n]) => `${r[0]} ${J19.sign(n)}`), odd = [...now].filter(([r]) => !(m.now.found.get('trusted')[k]?.weight(r))); return `${ev.length ? `${J19.many(ev.length, 'match uses', 'matches use')} a changed entry.` : 'No match uses a changed entry.'} ${ch.length ? `New in \`known\`: ${ch.join(', ')}.` : 'Nothing changes in `known`.'}${odd.length ? ` The entry for ${odd[0][0][0]} makes up for the change of an earlier round.` : ''}`; },
});

/* how much work the methods do for updates of different size */
J19.dense = (() => { const r = L.rng(2), s = new Set(); while (s.size < 30) { const a = Math.floor(r() * 12), b = Math.floor(r() * 12); if (a !== b) s.add(a + ',' + b); } return [...s].map((x) => x.split(',').map(Number)); })();
J19.fields = {
  'a dense graph': J19.dense,
  'a chain of 20': Array.from({ length: 19 }, (_, i) => [i, i + 1]),
  'six layers of three': [0, 1, 2, 3, 4].flatMap((l) => [0, 1, 2].flatMap((a) => [0, 1, 2].map((b) => [l * 3 + a, l * 3 + 3 + b]))),
  'five small graphs': [0, 1, 2, 3, 4].flatMap((k) => [[0, 1], [1, 2], [2, 0], [2, 3]].map(([a, b]) => [a + 4 * k, b + 4 * k])),
};
J19.ways = ['recompute', 'delete and rederive', 'by height', 'weights by round', 'count proofs'];
J19.facts = (es) => es.map(([a, b]) => `edge(n${a},n${b})`);
const RACE = {};
J19.race = (field, kind) => RACE[field + kind] ||= (() => {
  const I = Incremental, es = J19.fields[field], r = L.rng(7), order = es.map((e) => [r(), e]).sort((a, b) => a[0] - b[0]).map((x) => x[1]), sizes = [1, 2, 3, 4, 6, 8, 12, 16, 24].filter((n) => n < es.length), base = kind === 'delete' ? Object.fromEntries(J19.ways.map((w) => [w, I.start(J19.facts(es).map((f) => f + '.').join('\n') + '\n' + J19.path, w)])) : null;
  return { edges: es.length, sizes, rows: sizes.map((n) => { const part = J19.facts(order.slice(0, n)), rest = J19.facts(order.slice(n)); return Object.fromEntries(J19.ways.map((w) => { const s = base ? I.copyState(base[w]) : I.start(rest.map((f) => f + '.').join('\n') + '\n' + J19.path, w), c = I.record(s, w, base ? { remove: part } : { add: part }, { keep: false }), wrong = I.factsOf(s.db).size - I.factsOf(I.recomputed(s).db).size; return [w, { cost: c.cost.total, wrong }]; })); }), kept: Object.fromEntries(J19.ways.map((w) => [w, I.kept(base ? base[w] : I.start(J19.facts(es).map((f) => f + '.').join('\n') + '\n' + J19.path, w), w)])) };
})();
Book.sketch('19/race', {
  title: 'Update or start again?', kind: 'race', about: 'The path program. Some edges, chosen at random, are deleted or added in one update. The bars count rule matches and searches.',
  params: { graph: { value: 'a dense graph', options: Object.keys(J19.fields) }, change: { value: 'delete', options: ['delete', 'add'], label: 'the update' }, method: { value: 'delete and rederive', options: J19.ways.slice(1), label: 'draw the curve of' }, i: { value: 1, min: 1, max: 8, step: 1, label: 'size of the update (step)' } },
  setup: ({ graph, change }) => J19.race(graph, change),
  draw({ m, p }) {
    const i = Math.min(p.i, m.sizes.length) - 1, row = m.rows[i], top = Math.max(...J19.ways.map((w) => row[w].cost)); let o = V.label(20, 18, `${p.change} ${m.sizes[i]} of ${m.edges} edges`);
    J19.ways.forEach((w, j) => { const y = 32 + j * 36, q = row[w], on = w === p.method; o += V.text(20, y + 8, w === 'recompute' ? 'start again' : w, on ? 'acc b' : 'b', { size: 12 }) + V.rect(20, y + 13, Math.max(2, q.cost / top * 200), 11, w === 'recompute' ? 'f-ink' : on ? 'f-acc' : 'f-mut') + V.text(26 + Math.max(2, q.cost / top * 200), y + 23, q.cost, 'b') + (q.wrong ? V.text(60 + Math.max(2, q.cost / top * 200), y + 23, `${q.wrong} rows wrong`, 'acc') : ''); });
    const max = Math.max(...m.rows.flatMap((r) => [r.recompute.cost, r[p.method].cost])), step = max > 800 ? 400 : max > 300 ? 200 : max > 120 ? 100 : 50, ticks = Array.from({ length: Math.floor(max / step) + 1 }, (_, t) => t * step);
    o += V.plot({ x: 380, y: 34, w: 186, h: 160, xmin: 0, xmax: m.sizes[m.sizes.length - 1], ymin: 0, ymax: max, xticks: m.sizes.filter((n) => [1, 4, 8, 16, 24].includes(n)), yticks: ticks, xlab: 'edges in the update', ylab: 'matches and searches', mark: m.sizes[i], series: [{ name: 'start again', pts: m.sizes.map((n, t) => [n, m.rows[t].recompute.cost]), cls: 'ink' }, { name: { 'delete and rederive': 'delete, rederive', 'weights by round': 'weights' }[p.method] || p.method, pts: m.sizes.map((n, t) => [n, m.rows[t][p.method].cost]), cls: 'acc' }] });
    return V.svg(232, o);
  },
  say: ({ m, p }) => { const i = Math.min(p.i, m.sizes.length) - 1, row = m.rows[i], best = J19.ways.filter((w) => !row[w].wrong).sort((a, b) => row[a].cost - row[b].cost)[0], k = m.sizes.findIndex((_, t) => m.rows[t][p.method].cost > m.rows[t].recompute.cost); return `Fewest units with a right result: ${best === 'recompute' ? 'starting again' : best}, ${row[best].cost}. ${k < 0 ? `On this graph, *${p.method}* stays below starting again for all sizes shown.` : `Here, *${p.method}* costs more than starting again from ${J19.many(m.sizes[k], 'edge')} on.`}`.replace(/\*/g, ''); },
});
