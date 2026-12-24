// Chapter 15's interactives: orders of evaluation, layers, bounds, guesses, merging and explanations. The model always comes from lib/15.js.
const NX = {
  edges: (es, rel = 'edge') => es.map((e) => `${rel}(${e[0]},${e[1]}).`).join('\n') + '\n',
  links: (ls) => ls.map(([a, b, w]) => `link(${a},${b},${w}).`).join('\n') + '\n',
  nodes: (s) => [...s].map((c) => `node(${c}).`).join('\n') + '\n',
  ring: ['ab', 'bc', 'ca', 'cd'],
  path: 'path(X,Y) :- edge(X,Y).\npath(X,Y) :- path(X,Z), edge(Z,Y).\n',
  apart: 'apart(X,Y) :- node(X), node(Y), \\+ path(X,Y).\n',
  win: 'win(X) :- edge(X,Y), \\+ win(Y).\n',
  dist: 'dist(Y,min(C+W)) :- dist(X,C), link(X,Y,W).\n',
  list: (l, and = 'and') => l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} ${and} ${l[l.length - 1]}`,
  tick: (l) => l.map((x) => `\`${x}\``),
  // a node of a graph drawing on top of V.graph: filled, shaded or empty
  at: (names, c, cx, cy, r) => { const n = names.length, i = names.indexOf(c), a = -Math.PI / 2 - Math.PI / n * (n === 4 ? 1 : 0) + i / n * 2 * Math.PI; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; },
  mark: (names, c, cx, cy, r, how, o = {}) => { const [x, y] = NX.at(names, c, cx, cy, r); return V.circle(x, y, 12, how === 'full' ? 'f-ink ink' : how === 'half' ? 'f-fill2 ink' : 'f-paper ink', { sw: 1.2, act: o.act, name: o.name }) + V.text(x, y + 4, c, how === 'full' ? 'f-paper b' : 'b', { a: 'middle', size: 12, act: o.act }); },
};

NX.boards = { 'the running graph': ['abcd', NX.ring], 'a chain of four': ['abcd', ['ab', 'bc', 'cd']], 'two pairs': ['abcd', ['ab', 'ba', 'cd', 'dc']] };
Book.sketch('15/apply', {
  title: 'You decide which rule runs next', kind: 'builder', about: 'Select a rule. It is applied once, to all rows that are known at that moment. Rows are only ever added.',
  params: { graph: { value: 'the running graph', options: Object.keys(NX.boards) } },
  setup: ({ graph }) => { const [names, es] = NX.boards[graph], p = Strata.program(NX.edges(es) + NX.nodes(names) + NX.path + NX.apart), done = Strata.evaluate(p); return { names, es, p, right: done.get('apart').size }; },
  init: () => ({ path: [], apart: [], fresh: [], log: [], note: '' }),
  draw({ m, s }) {
    let o = V.label(20, 18, 'rules, select one to apply it'); const has = (rel, x, y) => s[rel].some((r) => r[0] === x && r[1] === y);
    m.p.rules.forEach((r, i) => { const y = 28 + i * 34; o += V.rect(20, y, 330, 26, 'f-paper ink', { act: 'rule:' + i, name: 'rule ' + (i + 1) }) + V.text(30, y + 17, i + 1, 'mut', { size: 11, act: 'rule:' + i }) + V.code(46, y + 17, r.text, '', { size: 10.5, act: 'rule:' + i }); });
    o += V.label(20, 152, 'applied so far'); if (!s.log.length) o += V.text(20, 172, 'no rule yet', 'mut'); s.log.slice(-15).forEach((n, i) => { o += V.rect(20 + i * 22, 160, 18, 18, 'f-paper hair') + V.text(29 + i * 22, 173, n, '', { a: 'middle', size: 11 }); });
    for (const [rel, x] of [['path', 420], ['apart', 560]]) { o += V.code(x + 48, 18, rel, 'b', { a: 'middle', size: 12 }) + V.grid(x, 58, m.names, m.names, 24, (a, b) => { const on = has(rel, a, b), nw = s.fresh.includes(rel + a + b), bad = rel === 'apart' && on && has('path', a, b); return { cls: bad ? 'f-paper acc' : on ? (nw ? 'f-acc ink' : 'f-ink ink') : 'f-paper hair', t: bad ? '×' : '', tcls: 'acc b', name: `${rel}(${a},${b})`, sw: bad ? 1.6 : 1 }; }, { rowName: rel === 'path' ? 'from' : '', colName: 'to' }); }
    o += V.rect(420, 172, 11, 11, 'f-acc ink') + V.text(437, 181, 'added just now', 'mut') + V.rect(560, 172, 11, 11, 'f-paper acc', { sw: 1.6 }) + V.text(565.5, 181.5, '×', 'acc b', { a: 'middle' }) + V.text(577, 181, 'wrong', 'mut');
    return V.svg(192, o);
  },
  say: ({ s }) => s.note || 'Both relations are empty. Begin with rule 3 and see what it finds.',
  actions: [{ act: 'rest', label: 'Apply all rules until nothing changes' }, { act: 'again', label: 'Start over' }],
  act(a, { s, m }) {
    if (a === 'again') { Object.assign(s, { path: [], apart: [], fresh: [], log: [], note: '' }); return; }
    const db = () => { const d = Strata.nothing(m.p); for (const f of m.p.facts) d.get(f.rel).add(f.row); for (const rel of ['path', 'apart']) s[rel].forEach((r) => d.get(rel).add(r)); return d; };
    const news = (i) => { const r = m.p.rules[i], d = db(); return Strata.consequences(r, d).filter((row) => d.get(r.head.rel).add(row)); };
    const apply = (i) => { const rel = m.p.rules[i].head.rel, got = news(i); s[rel].push(...got); s.fresh.push(...got.map((r) => rel + r.join(''))); s.log.push(i + 1); return got; };
    s.fresh = []; let lead = '';
    if (a === 'rest') { let n = 0, any = true; while (any) { any = false; for (let i = 0; i < 3; i++) if (news(i).length) { n += apply(i).length; any = true; } } lead = n ? `${n} rows added. ` : ''; }
    else { const i = +a.slice(5), got = apply(i); lead = got.length ? `Rule ${i + 1} adds ${got.length} row${got.length === 1 ? '' : 's'}. ` : `Rule ${i + 1} adds nothing to what is known now. `; }
    const wrong = s.apart.filter((r) => s.path.some((q) => q[0] === r[0] && q[1] === r[1])).length, over = [0, 1, 2].every((i) => !news(i).length);
    s.note = lead + (over ? `No rule can add anything more, so the run is over. ${wrong ? `Of the ${s.apart.length} rows of \`apart\`, ${wrong} ${wrong === 1 ? 'is' : 'are'} wrong.` : `All ${s.apart.length} rows of \`apart\` are right.`}` : wrong ? `By now ${wrong} row${wrong === 1 ? '' : 's'} of \`apart\` ${wrong === 1 ? 'is' : 'are'} wrong, and nothing takes ${wrong === 1 ? 'it' : 'them'} back.` : '');
  },
});

NX.adding = [
  { src: 'person(ann).\nperson(bob).\nknows(ann,bob).\nalone(X) :- person(X), \\+ knows(X,_).', add: 'person(cat).', why: 'The new fact fits a goal without `\\+`. That can only make more bodies hold.' },
  { src: 'person(ann).\nperson(bob).\nknows(ann,bob).\nalone(X) :- person(X), \\+ knows(X,_).', add: 'knows(bob,ann).', why: 'The new fact fits the negated goal. For X = bob the body no longer holds.' },
  { src: 'start(a).\nnext(a,b).\nnext(b,c).\nreached(X) :- start(X).\nreached(Y) :- reached(X), next(X,Y).', add: 'next(c,a).', why: 'No goal is negated, so no body can stop holding.' },
  { src: 'town(a).\ntown(b).\nroad(a,b).\nend(X) :- town(X), \\+ road(X,_).\nway(X) :- town(X), \\+ end(X).', add: 'road(b,a).', why: '`end` loses a row. `way` depends on `end` through a second `\\+`, so it gains one.' },
  { src: 'place(a).\nplace(b).\nplace(c).\nfire(a).\nnear(a,b).\nfire(Y) :- fire(X), near(X,Y).\nsafe(X) :- place(X), \\+ fire(X).', add: 'near(b,c).', why: 'The fact fits a plain goal, but it brings a row of `fire`, and `safe` asks for the absence of that row.' },
  { src: 'edge(a,b).\nedge(b,c).\nnode(a).\nnode(c).\npath(X,Y) :- edge(X,Y).\npath(X,Y) :- path(X,Z), edge(Z,Y).\nblind(X,Y) :- node(X), node(Y), \\+ path(X,Y).', add: 'edge(a,c).', why: 'There was a path from a to c already. The relation under `\\+` has not gained a row.' },
];
NX.before = (c) => { const rows = (src) => { const p = Strata.program(src), db = Strata.evaluate(p), given = new Set(p.facts.map((f) => Datalog.showRow(f.rel, f.row))); return [...Datalog.factsOf(db)].filter((f) => !given.has(f) && p.derived.has(f.replace(/\(.*/, ''))); }, before = rows(c.src), after = rows(c.src + '\n' + c.add); return { before, after, lost: before.filter((f) => !after.includes(f)), won: after.filter((f) => !before.includes(f)) }; };
Book.sketch('15/adding', {
  title: 'Does the new fact take a conclusion away?', kind: 'drill', about: 'One fact is about to be added to the program. Decide first whether any of the conclusions will be lost.',
  params: { n: { value: 1, min: 1, max: NX.adding.length, step: 1, label: 'case' } }, setup: ({ n }) => { const c = NX.adding[n - 1]; return { c, ...NX.before(c) }; }, init: () => ({ said: null }),
  draw({ m, s }) {
    const seen = s.said !== null, lines = m.c.src.split('\n'); let o = V.label(20, 18, 'program') + V.label(400, 18, 'conclusions now');
    lines.forEach((t, i) => { o += V.code(20, 38 + i * 17, t, '', { size: 11 }); }); o += V.label(20, 176, 'the fact to be added') + V.code(20, 196, m.c.add, 'acc b', { size: 13 });
    m.before.forEach((f, i) => { const gone = seen && m.lost.includes(f), x = 400 + Math.floor(i / 6) * 130, y = 38 + (i % 6) * 17; o += V.code(x, y, f, gone ? 'acc' : '', { size: 11 }) + (gone ? V.line(x - 2, y - 4, x + V.cw(f, 11) + 2, y - 4, 'acc', { sw: 1.4 }) : ''); });
    if (seen) m.won.slice(0, 4).forEach((f, i) => { const at = m.before.length + i; o += V.code(400 + Math.floor(at / 6) * 130, 38 + (at % 6) * 17, f, 'b', { size: 11 }) + V.text(400 + Math.floor(at / 6) * 130 + V.cw(f, 11) + 8, 38 + (at % 6) * 17, 'new', 'mut', { size: 10 }); });
    [['a conclusion is lost', true, 236], ['nothing is lost', false, 400]].forEach(([t, v, x]) => { const on = s.said === v; o += V.rect(x, 180, 150, 24, on ? 'f-ink ink' : 'f-paper ink', { act: `say:${v}`, name: t }) + V.text(x + 75, 196, t, on ? 'f-paper b' : '', { a: 'middle', size: 12, act: `say:${v}` }); });
    return V.svg(214, o);
  },
  say: ({ m, s }) => s.said === null ? 'Look for the negated goals. Can the new fact, or anything that follows from it, fit one of them?' : `${s.said === m.lost.length > 0 ? 'Right.' : 'No.'} ${m.lost.length ? `Lost: ${NX.tick(m.lost).join(', ')}.` : 'Nothing is lost.'} ${m.c.why}`,
  actions: [{ act: 'next', label: 'Next case' }],
  act(a, { s, p, set }) { if (a === 'next') { set({ n: p.n % NX.adding.length + 1 }); return; } if (a.startsWith('say:')) s.said = a === 'say:true'; },
});

NX.layered = {
  'who is apart': NX.path + NX.apart,
  'towns that are cut off': 'reached(X) :- start(X).\nreached(Y) :- reached(X), road(X,Y).\ncut(X) :- town(X), \\+ reached(X).\nbeside(Y) :- cut(X), road(X,Y).\ncalm(X) :- town(X), \\+ beside(X).\n',
  'a game': NX.win,
  'a lamp and its fuse': 'lit(X) :- lamp(X), \\+ dark(X).\nhot(X) :- lit(X).\ndark(Y) :- wire(X,Y), hot(X).\n',
};
Book.sketch('15/layers', {
  title: 'Put every relation on a layer', kind: 'puzzle', about: 'Select a relation to move it up one layer. Arrows lead from the body to the head. A dashed arrow, for a negated goal, must lead upwards. The others must not lead downwards.',
  params: { program: { value: 'who is apart', options: Object.keys(NX.layered) } },
  setup: ({ program }) => { const p = Strata.program(NX.layered[program]), names = [...p.input, ...Datalog.components(p).flatMap((c) => c.rels)], arrows = new Map(); for (const r of p.rules) for (const g of r.body) { const k = `${g.rel} ${r.head.rel}`; arrows.set(k, { from: g.rel, to: r.head.rel, neg: !!g.negated || !!(arrows.get(k) || {}).neg }); } return { p, names, arrows: [...arrows.values()], layers: Strata.isStratified(p) ? Strata.layers(p) : null }; },
  init: (m) => ({ at: Object.fromEntries(m.names.map((n) => [n, 0])), note: '', shown: false }),
  draw({ m, s }) {
    const W = 440, X = (n) => 60 + (m.names.indexOf(n) + .5) * (W / m.names.length), Y = (l) => 176 - l * 48, wrong = (e) => e.neg ? s.at[e.to] <= s.at[e.from] : s.at[e.to] < s.at[e.from], w = (n) => V.cw(n, 11.5) + 14; let o = '';
    for (let l = 0; l < 4; l++) o += V.line(16, Y(l) + 24, 510, Y(l) + 24, 'hair') + V.text(16, Y(l) + 5, `layer ${l}`, 'mut', { size: 10 });
    for (const e of m.arrows) {
      const bad = wrong(e), cls = (bad ? 'acc' : 'ink') + (e.neg ? ' dash' : ''), arrow = bad ? 'ara' : true, sw = bad ? 1.8 : 1.1, [x1, y1, x2, y2] = [X(e.from), Y(s.at[e.from]), X(e.to), Y(s.at[e.to])];
      if (e.from === e.to) { o += V.path(`M${V.n(x1 - 10)},${y1 - 11} C${V.n(x1 - 24)},${y1 - 38} ${V.n(x1 + 24)},${y1 - 38} ${V.n(x1 + 10)},${y1 - 12}`, cls, { arrow, sw }); continue; }
      if (y1 === y2) { const up = x2 > x1 ? -1 : 1, bend = Math.min(20, 8 + Math.abs(x2 - x1) / 14); o += V.path(`M${V.n(x1)},${y1 + up * 11} Q${V.n((x1 + x2) / 2)},${V.n(y1 + up * (11 + bend * 1.4))} ${V.n(x2 - (x2 > x1 ? 6 : -6))},${y2 + up * 12}`, cls, { arrow, sw }); continue; }
      const dn = y2 > y1 ? 1 : -1; o += V.line(x1, y1 + dn * 11, x2, y2 - dn * 12, cls, { arrow, sw });
    }
    for (const n of m.names) o += V.rect(X(n) - w(n) / 2, Y(s.at[n]) - 11, w(n), 22, m.p.input.has(n) ? 'f-fill ink' : 'f-paper ink', { act: 'up:' + n, name: n }) + V.code(X(n), Y(s.at[n]) + 4, n, '', { a: 'middle', size: 11.5, act: 'up:' + n });
    const bad = m.arrows.filter(wrong); o += V.line(524, 10, 524, 200, 'hair') + V.label(536, 20, 'arrows not satisfied') + V.text(536, 44, bad.length, bad.length ? 'acc b' : 'b', { size: 18 }); bad.slice(0, 6).forEach((e, i) => { o += V.code(536, 66 + i * 16, V.cut(`${e.from} → ${e.to}`, 21), 'acc', { size: 10.5 }); });
    o += V.rect(536, 176, 12, 10, 'f-fill ink') + V.text(554, 185, 'input relation', 'mut'); o += V.label(16, 222, 'rules'); m.p.rules.forEach((r, i) => { o += V.code(16 + (i % 2) * 336, 242 + Math.floor(i / 2) * 17, r.text, '', { size: 10.5 }); }); return V.svg(286, o);
  },
  say: ({ m, s }) => { if (s.note) return s.note; const bad = m.arrows.filter((e) => e.neg ? s.at[e.to] <= s.at[e.from] : s.at[e.to] < s.at[e.from]); if (!bad.length) { const n = new Set(Object.values(s.at)).size; return `Every arrow is satisfied, with ${n} layer${n === 1 ? '' : 's'}. ${m.layers ? `The engine uses ${new Set(m.layers.values()).size}.` : ''}`; } const e = bad[0]; return e.neg ? (e.from === e.to ? `\`${e.from}\` must be higher than \`${e.to}\`. Can you arrange that?` : `The rule for \`${e.to}\` negates \`${e.from}\`, so \`${e.to}\` must be higher.`) : `The rule for \`${e.to}\` uses \`${e.from}\`, so \`${e.to}\` must not be lower.`; },
  actions: [{ act: 'show', label: 'Let the engine try' }, { act: 'again', label: 'Start over' }],
  act(a, { s, m }) {
    s.note = ''; if (a === 'again') { m.names.forEach((n) => { s.at[n] = 0; }); return; }
    if (a === 'show') { if (m.layers) { m.names.forEach((n) => { s.at[n] = m.layers.get(n); }); return; } try { Strata.stratify(m.p); } catch (e) { const c = Datalog.components(m.p).find((g) => g.rules.some((r) => r.body.some((q) => q.negated && g.rels.includes(q.rel)))); s.note = `The engine refuses: ${e.message.replace(/(\\\+ \w+)/, '`$1`')}. ${c.rels.length === 1 ? `\`${c.rels[0]}\` would have to be on a higher layer than itself.` : `The arrows lead from ${NX.list(NX.tick(c.rels))} back to where they began, and one of them must go up.`}`; } return; }
    const n = a.slice(3); s.at[n] = (s.at[n] + 1) % 4;
  },
});

NX.games = { 'the running graph': ['abcd', NX.ring], 'a way back from b to a': ['abcd', ['ab', 'ba', 'bc', 'cd']], 'a ring of three': ['abc', ['ab', 'bc', 'ca']], 'a ring with an exit': ['abcde', ['ab', 'bc', 'cd', 'db', 'de']], 'six positions': ['abcdef', ['ac', 'af', 'bc', 'cb', 'ed', 'fe']] };
Book.sketch('15/bounds', {
  title: 'Two bounds that close in', kind: 'stepper', about: 'Rule: win(X) :- edge(X,Y), \\+ win(Y). Each step reads \\+ win against the result of the step before.',
  params: { board: { value: 'a way back from b to a', options: Object.keys(NX.games) } },
  setup: ({ board }) => { const [names, es] = NX.games[board], w = Strata.wellFounded(Strata.program(NX.edges(es) + NX.win)), got = (db) => names.split('').filter((c) => db.get('win').has([c])); return { names, es, steps: w.steps.map((q) => ({ kind: q.kind, from: got(q.assumed), to: got(q.gives) })) }; },
  steps: (m) => m.steps.length, k0: 1,
  draw({ m, k }) {
    const names = m.names, cx = 116, cy = 112, r = 72, up = m.steps.slice(0, k), sure = (up.filter((q) => q.kind === 'sure').pop() || { to: [] }).to, poss = (up.filter((q) => q.kind === 'possible').pop() || { to: names.split('') }).to, last = k === m.steps.length;
    let o = V.graph(names, m.es, { cx, cy, r }); for (const c of names) o += NX.mark(names, c, cx, cy, r, sure.includes(c) ? 'full' : poss.includes(c) ? 'half' : '');
    const X = 236, C = names.length > 5 ? 19 : 22, cells = (x, y, set, cls) => names.split('').map((c, j) => V.rect(x + j * C, y, C, 18, set.includes(c) ? cls : 'f-paper ink')).join(''), wide = names.length * C, G = X + 60 + wide + 34; o += V.label(X, 18, 'step') + V.label(X + 60, 18, 'assumed to win') + V.label(G + 30, 18, 'the rule gives');
    names.split('').forEach((c, j) => { o += V.code(X + 60 + j * C + C / 2, 36, c, '', { a: 'middle', size: 11 }) + V.code(G + 30 + j * C + C / 2, 36, c, '', { a: 'middle', size: 11 }); });
    m.steps.forEach((q, i) => { const y = 42 + i * 26, now = i === k - 1; if (now) o += V.rect(X - 6, y - 3, 440, 24, 'f-sel'); o += V.text(X, y + 13, i + 1, i < k ? 'b' : 'mut'); if (i >= k) return; o += cells(X + 60, y, q.from, 'f-fill2 ink') + V.line(X + 60 + wide + 8, y + 9, G + 22, y + 9, 'ink', { arrow: true }) + cells(G + 30, y, q.to, q.kind === 'sure' ? 'f-ink ink' : 'f-fill2 ink') + V.text(G + 36 + wide, y + 13, q.kind, now ? 'acc b' : 'mut'); });
    const y = 226; o += [['f-ink ink', 'sure to win'], ['f-fill2 ink', last ? 'undefined' : 'possible, not sure'], ['f-paper ink', 'not possible']].map(([c, t], i) => V.circle(24 + i * 116, y, 6, c) + V.text(34 + i * 116, y + 4, t, 'mut')).join('');
    return V.svg(240, o);
  },
  say: ({ m, k }) => {
    if (!k) return 'Nothing has been computed. Every position may still win.'; const q = m.steps[k - 1], names = m.names.split(''), show = (l) => l.length ? NX.list(l) : 'nobody';
    if (k === m.steps.length) { const poss = m.steps.filter((z) => z.kind === 'possible').pop().to, open = names.filter((c) => poss.includes(c) && !q.to.includes(c)); return `This sure step repeats the sure step before it, so we can stop. ${open.length ? `${NX.list(open)} ${open.length === 1 ? 'is' : 'are'} possible and not sure, so ${open.length === 1 ? 'it stays' : 'they stay'} undefined.` : 'Every position is decided.'}`; }
    return q.kind === 'possible' ? `${k === 1 ? 'No win is assumed, so every negated goal holds.' : `Only the sure winners (${show(q.from)}) are assumed.`} The rule gives too much rather than too little: ${show(q.to)}. Nobody else can win.` : `Everybody who may win (${show(q.from)}) is assumed to win. The rule gives too little rather than too much: ${show(q.to)} ${q.to.length === 1 ? 'wins' : 'win'} for sure.`;
  },
});

NX.guesses = { 'a way back from b to a': NX.edges(['ab', 'ba', 'bc', 'cd']) + NX.win, 'a ring of three': NX.edges(['ab', 'bc', 'ca']) + NX.win, 'a ring of four': NX.edges(['ab', 'bc', 'cd', 'da']) + NX.win, 'two items, in or out': 'item(a).\nitem(b).\nin(X) :- item(X), \\+ out(X).\nout(X) :- item(X), \\+ in(X).\n' };
Book.sketch('15/guess', {
  title: 'Guess a set that gives itself back', kind: 'puzzle', about: 'Select the facts of your guess. An instance whose negated goal is in the guess is struck out. What the others give is the result.',
  params: { program: { value: 'two items, in or out', options: ['two items, in or out', 'a way back from b to a', 'a ring of three', 'a ring of four'] } },
  setup: ({ program }) => { const p = Strata.program(NX.guesses[program]), g = Strata.ground(p), facts = [...new Set(g.map((c) => c.head))].sort(), given = new Set(p.facts.map((f) => Datalog.showRow(f.rel, f.row))); return { p, facts, clauses: g.map((c) => ({ ...c, body: c.body.filter((f) => !given.has(f)) })), models: Strata.stableModels(p).map((m) => facts.filter((f) => Datalog.factsOf(m).has(f)).join(' ')) }; },
  init: () => ({ on: [], found: [], told: false }),
  draw({ m, s }) {
    const alive = m.clauses.filter((c) => !c.absent.some((f) => s.on.includes(f))), result = [...L.bottomUp(alive.map((c) => ({ head: c.head, body: c.body })))].sort(), good = result.join(' ') === m.facts.filter((f) => s.on.includes(f)).join(' '); let o = V.label(20, 18, 'your guess') + V.label(170, 18, 'instances, given facts left out') + V.label(450, 18, 'result');
    m.facts.forEach((f, i) => { const on = s.on.includes(f), y = 28 + i * 27, w = V.cw(f, 12) + 16; o += V.rect(20, y, w, 21, on ? 'f-ink ink' : 'f-paper ink', { act: 'on:' + f, name: f }) + V.code(28, y + 15, f, on ? 'f-paper b' : '', { size: 12, act: 'on:' + f }); });
    m.clauses.forEach((c, i) => { const y = 43 + i * 24, t = Strata.showClause(c), dead = !alive.includes(c); o += V.code(170, y, t, dead ? 'mut' : '', { size: 11.5 }) + (dead ? V.line(168, y - 4, 172 + V.cw(t, 11.5), y - 4, 'acc', { sw: 1.4 }) : ''); });
    m.facts.forEach((f, i) => { const on = result.includes(f), y = 28 + i * 27, differs = on !== s.on.includes(f); o += V.rect(450, y, V.cw(f, 12) + 16, 21, on ? 'f-ink ink' : 'f-paper hair') + V.code(458, y + 15, f, on ? 'f-paper b' : 'mut', { size: 12 }) + (differs ? V.text(450 + V.cw(f, 12) + 24, y + 15, on ? 'not guessed' : 'not confirmed', 'acc') : ''); });
    const h = 28 + Math.max(m.facts.length * 27, m.clauses.length * 24) + 12; o += V.line(16, h, 664, h, 'hair') + V.text(20, h + 20, good ? 'The guess gives itself back.' : 'The result is not the guess.', good ? 'b' : 'acc b', { size: 12 }) + V.text(250, h + 20, `found so far: ${s.found.length ? s.found.map((f) => `{${f.replace(/ /g, ', ')}}`).join('  ') : 'none'}`, '', { size: 12 });
    return V.svg(h + 32, o);
  },
  say: ({ m, s }) => s.told ? (m.models.length ? `There ${m.models.length === 1 ? 'is 1 such guess' : `are ${m.models.length} such guesses`}: ${m.models.map((f) => `\`{${f.replace(/ /g, ', ')}}\``).join(' and ')}.` : 'There is no such guess. Every set contradicts itself here.') : s.found.length ? `${s.found.length} found. Is there another one?` : 'With an empty guess every negated goal holds, so every instance is used. The result is larger than the guess.',
  actions: [{ act: 'tell', label: 'How many are there?' }, { act: 'again', label: 'Start over' }],
  act(a, { s, m }) { if (a === 'again') { Object.assign(s, { on: [], found: [], told: false }); return; } if (a === 'tell') { s.told = !s.told; return; } const f = a.slice(3); s.on = s.on.includes(f) ? s.on.filter((x) => x !== f) : [...s.on, f]; const key = m.facts.filter((x) => s.on.includes(x)).join(' '); if (m.models.includes(key) && !s.found.includes(key)) s.found.push(key); },
});

// Orders as drawings: a value stands above another if it says at least as much. up lists the values directly above.
NX.orders = {
  'sets, merged by union': { nodes: { '{}': [210, 232], '{a}': [100, 172], '{b}': [210, 172], '{c}': [320, 172], '{a,b}': [100, 102], '{a,c}': [210, 102], '{b,c}': [320, 102], '{a,b,c}': [210, 42] }, up: { '{}': ['{a}', '{b}', '{c}'], '{a}': ['{a,b}', '{a,c}'], '{b}': ['{a,b}', '{b,c}'], '{c}': ['{a,c}', '{b,c}'], '{a,b}': ['{a,b,c}'], '{a,c}': ['{a,b,c}'], '{b,c}': ['{a,b,c}'] }, start: ['{a}', '{c}'] },
  'lengths, merged by min': { nodes: { 7: [210, 232], 6: [210, 194], 5: [210, 156], 4: [210, 118], 3: [210, 80], 2: [210, 42] }, up: { 7: ['6'], 6: ['5'], 5: ['4'], 4: ['3'], 3: ['2'] }, start: ['6', '4'] },
  'one value, or many': { nodes: { 1: [60, 186], 2: [160, 186], 3: [260, 186], 4: [360, 186], many: [210, 78] }, up: { 1: ['many'], 2: ['many'], 3: ['many'], 4: ['many'] }, start: ['2', '3'] },
  'an order without a merge': { nodes: { p: [130, 214], q: [290, 214], r: [130, 128], s: [290, 128], t: [210, 46] }, up: { p: ['r', 's'], q: ['r', 's'], r: ['t'], s: ['t'] }, start: ['p', 'q'] },
};
NX.above = (o, a) => { const out = new Set([a]); for (const x of out) for (const y of o.up[x] || []) out.add(y); return out; };
NX.meet = (o, a, b) => { const A = NX.above(o, a), B = NX.above(o, b), both = [...A].filter((x) => B.has(x)), low = both.filter((x) => both.every((y) => NX.above(o, x).has(y))); const minimal = both.filter((x) => !both.some((y) => y !== x && NX.above(o, y).has(x))); return { both, low: low[0], minimal }; };
Book.sketch('15/merge', {
  title: 'The lowest value above both', kind: 'map', about: 'Select two values, one after the other. Everything that says at least as much as both is shaded. The lowest of these is their merge.',
  params: { order: { value: 'sets, merged by union', options: Object.keys(NX.orders) } }, setup: ({ order }) => NX.orders[order], init: (m) => ({ a: m.start[0], b: m.start[1], turn: 0 }),
  draw({ m, s }) {
    const { both, low, minimal } = NX.meet(m, s.a, s.b); let o = ''; for (const [x, ups] of Object.entries(m.up)) for (const y of ups) { const hot = both.includes(x) && both.includes(y); o += V.line(m.nodes[x][0], m.nodes[x][1] - 13, m.nodes[y][0], m.nodes[y][1] + 13, hot ? 'ink' : 'mut', { sw: hot ? 1.6 : 1 }); }
    for (const [n, [x, y]] of Object.entries(m.nodes)) { const w = Math.max(30, V.cw(n, 12.5) + 16), pick = n === s.a || n === s.b, is = n === low; o += V.rect(x - w / 2, y - 13, w, 26, is ? 'f-acc ink' : both.includes(n) ? 'f-fill2 ink' : 'f-paper ink', { act: 'go:' + n, name: n, sw: pick ? 2.4 : 1 }) + V.code(x, y + 4.5, n, is ? 'f-paper b' : pick ? 'b' : '', { a: 'middle', size: 12.5, act: 'go:' + n }); }
    o += V.line(410, 12, 410, 250, 'hair') + V.label(430, 24, 'selected') + V.code(430, 48, `${s.a}  and  ${s.b}`, 'b', { size: 14 }) + V.label(430, 84, 'says at least as much as both') + V.code(430, 106, both.length ? V.cut(both.join('  '), 30) : 'nothing', '', { size: 12.5 }) + V.label(430, 142, 'merge') + V.code(430, 166, low === undefined ? 'none' : low, 'acc b', { size: 15 });
    if (low === undefined) o += V.text(430, 188, `${NX.list(minimal)} are both candidates,`, '') + V.text(430, 204, 'and neither is below the other.', '');
    return V.svg(262, o);
  },
  say: ({ m, s }) => { const { low } = NX.meet(m, s.a, s.b); if (low === undefined) return `There is no merge of ${s.a} and ${s.b}, so this order is not a semilattice.`; if (s.a === s.b) return `Merging a value with itself changes nothing: \`${low}\`.`; return low === s.a || low === s.b ? `\`${low}\` already says at least as much as \`${low === s.a ? s.b : s.a}\`, so it is the merge of the two.` : `Neither \`${s.a}\` nor \`${s.b}\` says as much as the other. Their merge \`${low}\` is a third value.`; },
  act(a, { s }) { if (!a.startsWith('go:')) return; if (s.turn % 2) s.b = a.slice(3); else { s.a = a.slice(3); s.b = s.a; } s.turn++; },
});

NX.maps = {
  'the links of the text': ['abcd', [['a', 'b', 1], ['b', 'c', 2], ['c', 'a', 1], ['c', 'd', 1], ['a', 'c', 5]]],
  'a late short cut': ['abcde', [['a', 'e', 9], ['a', 'b', 1], ['b', 'c', 1], ['c', 'd', 1], ['d', 'e', 1], ['e', 'a', 2]]],
  'two rings': ['abcde', [['a', 'b', 2], ['b', 'a', 2], ['a', 'c', 7], ['b', 'c', 3], ['c', 'd', 1], ['d', 'c', 1], ['d', 'e', 4], ['a', 'e', 14]]],
};
NX.every = (links, rounds) => { const known = new Map([['a 0', ['a', 0]]]), out = [[['a', 0]]]; for (let n = 1; n <= rounds; n++) { const fresh = []; for (const [x, c] of out[n - 1]) for (const [a, b, w] of links) if (a === x) { const k = `${b} ${c + w}`; if (!known.has(k)) { known.set(k, [b, c + w]); fresh.push([b, c + w]); } } out.push(fresh); } return out; };
Book.sketch('15/cells', {
  title: 'One row for each place, or one for each length', kind: 'comparison', about: 'Left: dist keeps the smallest length for each place. Right: len keeps every length it finds.',
  params: { map: { value: 'the links of the text', options: Object.keys(NX.maps) } },
  setup: ({ map }) => { const [names, links] = NX.maps[map], run = Strata.record(NX.links(links) + 'dist(a,0).\n' + NX.dist), R = run.rounds.length, n = R + 2, tab = [{ a: 0 }]; for (let i = 0; i < n; i++) { const next = { ...tab[i] }, q = run.rounds[i]; if (q) for (const { row } of q.added) next[row[0]] = Math.min(next[row[0]] ?? Infinity, row[1]); tab.push(next); } return { names, links, run, R, n, tab, every: NX.every(links, n) }; },
  steps: (m) => m.n, k0: 2,
  draw({ m, k }) {
    const names = m.names.split(''), cx = 92, cy = 112, r = 66, delta = names.filter((c) => k && m.tab[k][c] !== m.tab[k - 1][c]); let o = V.graph(m.names, m.links.map((l) => l[0] + l[1]), { cx, cy, r, sel: new Set(k ? delta : ['a']) });
    m.links.forEach(([a, b, w]) => { const [ax, ay] = NX.at(m.names, a, cx, cy, r), [bx, by] = NX.at(m.names, b, cx, cy, r), two = m.links.some((l) => l[0] === b && l[1] === a), d = Math.hypot(bx - ax, by - ay), f = .42, off = two ? 11 : 0, x = ax + (bx - ax) * f - (by - ay) / d * off, y = ay + (by - ay) * f + (bx - ax) / d * off; o += V.rect(x - 7, y - 7, 14, 14, 'f-paper') + V.text(x, y + 4, w, 'b', { a: 'middle', size: 11 }); });
    const X = 204, C = 27, Yr = (i) => 58 + i * 24; o += V.label(X, 18, 'dist after each round') + V.text(X - 6, 38, 'round', 'mut', { size: 10 }); for (let i = 0; i <= m.n; i++) o += V.text(X + 40 + i * C, 38, i, i === k ? 'acc b' : 'mut', { a: 'middle', size: 10 });
    names.forEach((c, j) => { o += V.code(X, Yr(j), c, 'b', { size: 12 }); for (let i = 0; i <= k; i++) { const v = m.tab[i][c], ch = i ? m.tab[i - 1][c] !== v : v !== undefined; if (v !== undefined) o += V.text(X + 40 + i * C, Yr(j), v, ch ? 'acc b' : 'mut', { a: 'middle', size: 12 }); } }); o += V.rect(X + 40 + k * C - 12, 26, 24, 14 + names.length * 24, 'acc');
    const Y = 44 + names.length * 24 + 24; o += V.label(X, Y, 'rows of dist') + V.text(X + 96, Y, Object.keys(m.tab[k]).length, 'b', { size: 13 }) + V.text(X, Y + 18, k >= m.R ? `finished in round ${m.R}` : k ? `improved in this round: ${NX.list(delta) || 'none'}` : 'only the given fact', k >= m.R ? 'b' : '', { size: 11 });
    const X2 = 476, tot = (i) => m.every.slice(0, i + 1).reduce((a, l) => a + l.length, 0); o += V.line(460, 10, 460, 236, 'hair') + V.label(X2, 18, 'len: rows found in each round');
    m.every.slice(0, k + 1).forEach((l, i) => { o += V.text(X2, 38 + i * 24, i, i === k ? 'acc b' : 'mut', { size: 10 }) + V.code(X2 + 14, 38 + i * 24, V.cut(l.map((q) => q.join('')).join(' ') || '-', 26), i === k ? 'b' : 'mut', { size: 10.5 }); }); o += V.text(X2, 38 + (m.n + 1) * 24 - 2, `rows of len: ${tot(k)}`, 'b', { size: 12 });
    return V.svg(Math.max(240, 38 + (m.n + 1) * 24 + 10), o);
  },
  say: ({ m, k }) => { if (!k) return 'Before round 1 both relations hold one given fact: a has length 0.'; const imp = m.names.split('').filter((c) => m.tab[k][c] !== m.tab[k - 1][c]); if (k > m.R) return '`dist` is finished. `len` goes on, because every trip round a cycle makes a new length.'; if (k === m.R) return `Round ${k} improves nothing, so \`dist\` is finished. \`len\` has found new rows again.`; const again = imp.filter((c) => m.tab[k - 1][c] !== undefined); return `Round ${k} extends the rows that round ${k - 1} improved. ${again.length ? `${again.map((c) => `${c} goes from ${m.tab[k - 1][c]} to ${m.tab[k][c]}`).join(', ')}, and is in the next delta because of it.` : `${NX.list(imp)} ${imp.length === 1 ? 'gets its' : 'get their'} first length.`}`; },
});

NX.inside = [
  ['wide(Y, max(min(C,W))) :- wide(X,C), pipe(X,Y,W).', 'max forms a semilattice, and a larger C makes min(C,W) larger or leaves it as it is.'],
  ['price(T, sum(C)) :- part(T,P), price(P,C).', 'sum is not a semilattice, and `price` rests on itself. An amount found twice, or before it is complete, would be added in.'],
  ['fans(X, count(Y)) :- likes(Y,X).\nstar(X) :- fans(X,N), N >= 3.', 'Nothing here is recursive. `likes` is complete before anything is counted, and `fans` before anything is compared.'],
  ['dist(Y, min(C+W)) :- dist(X,C), link(X,Y,W), C > 2.', 'min is fine. But the rule goes on from X only while C is above 2, and a later, smaller C takes that back.'],
  ['dist(Y, min(C+W)) :- dist(X,C), link(X,Y,W), C =< 9.', 'If C is at most 9, a smaller C is too. No conclusion is taken back.'],
  ['gap(Y, min(W-C)) :- gap(X,C), link(X,Y,W).', 'A smaller C makes W-C larger. The better value of X gives a worse value for Y, so what was concluded before does not hold any more.'],
  ['type(Y, same(T)) :- copy(X,Y), type(X,T).', '`same` forms a semilattice, and the value is only passed on.'],
  ['joins(X) :- asks(X), size(N), N < 20.\nsize(count(X)) :- joins(X).', '`size` rests on `joins`, and `joins` on `size`. Counting is not finished while members still join.'],
];
NX.verdict = (src) => { try { Strata.stratify(Strata.program(src)); return null; } catch (e) { return e.message; } };
Book.sketch('15/inside', {
  title: 'Will the engine run it?', kind: 'drill', about: 'Eight programs with an aggregate. Relations without a rule are input. Decide for each whether the engine runs it or refuses it.',
  setup: () => NX.inside.map(([src, why]) => ({ src, why, no: NX.verdict(src) })), init: () => ({ said: {}, last: null }),
  draw({ m, s }) {
    let o = V.label(20, 18, 'program') + V.label(436, 18, 'your answer') + V.label(590, 18, 'engine'), y = 40;
    m.forEach((c, i) => { const ls = c.src.split('\n'), h = ls.length * 15 + 13, a = s.said[i], yy = y + (ls.length - 1) * 7.5; if (s.last === i) o += V.rect(14, y - 15, 652, h - 1, 'f-sel'); ls.forEach((t, j) => { o += V.code(20, y + j * 15, t, '', { size: 11 }); });
      for (const [v, t, x, w] of [[true, 'runs', 436, 56], [false, 'refused', 498, 72]]) o += V.rect(x, yy - 14, w, 20, a === v ? 'f-ink ink' : 'f-paper ink', { act: `say:${i}:${v ? 1 : 0}`, name: `program ${i + 1}: ${t}` }) + V.text(x + w / 2, yy, t, a === v ? 'f-paper b' : '', { a: 'middle', size: 11.5, act: `say:${i}:${v ? 1 : 0}` });
      if (a !== undefined) o += V.text(590, yy, c.no ? 'refused' : 'runs', a === !c.no ? 'b' : 'acc b', { size: 12 }); y += h; });
    return V.svg(y - 8, o);
  },
  say: ({ m, s }) => { if (s.last === null) return 'Ask two questions. Is the aggregate taken over a relation that is still growing? And if so, can a better value take a conclusion back?'; const c = m[s.last], n = Object.keys(s.said).length; return `${s.said[s.last] === !c.no ? 'Right.' : 'No.'} ${c.why}${n === m.length ? ` ${m.filter((q, i) => s.said[i] === !q.no).length} of ${m.length} right.` : ''}`; },
  actions: [{ act: 'again', label: 'Start over' }],
  act(a, { s }) { if (a === 'again') { s.said = {}; s.last = null; } if (a.startsWith('say:')) { const [, i, v] = a.split(':'); s.said[+i] = v === '1'; s.last = +i; } },
});

NX.proofs = { 'one path goal': NX.edges(NX.ring) + NX.path, 'two path goals': NX.edges(NX.ring) + 'path(X,Y) :- edge(X,Y).\npath(X,Y) :- path(X,Z), path(Z,Y).\n' };
// what happens without heights: take the last match that gives the row, whatever it uses, until a row turns up below itself
NX.blind = (run, rel, row, open = []) => { const key = Datalog.showRow(rel, row); if (open.includes(key)) return { rel, row, again: true, kids: [] }; if (!run.program.derived.has(rel)) return { rel, row, height: 0, kids: [] }; if (open.length > 4) return { rel, row, cut: true, kids: [] };
  for (const rule of run.program.rules.slice().reverse()) { const env = Datalog.match(rule.head, row, {}), all = [...Datalog.join(rule.body, rule.body.map((g) => run.db.get(g.rel)), env)]; if (all.length) { const e = all[all.length - 1]; return { rel, row, rule: rule.n, kids: rule.body.map((g) => NX.blind(run, g.rel, Datalog.build(g, e), [...open, key])) }; } } };
Book.sketch('15/why', {
  title: 'A proof from nothing but heights', kind: 'explorer', about: 'Each cell shows the height of a path row, that is, of its lowest proof. Select a cell to see a proof.',
  params: { program: { value: 'one path goal', options: Object.keys(NX.proofs) }, use: { value: true, label: 'use only rows with a smaller height' } },
  setup: ({ program }) => { const run = Strata.heights(NX.proofs[program]); return { run, h: new Map([...run.rows.get('path')].map((r) => [r[0] + r[1], r[2]])) }; }, init: () => ({ at: 'ad' }),
  draw({ m, s, p }) {
    let o = V.label(20, 18, 'heights of path') + V.grid(52, 58, 'abcd', 'abcd', 30, (a, b) => { const h = m.h.get(a + b), on = s.at === a + b; return { cls: on ? 'f-acc ink' : h ? 'f-paper ink' : 'f-paper hair', t: h || '', tcls: on ? 'f-paper b' : '', act: h ? `at:${a}${b}` : undefined, name: `path(${a},${b})` }; }, { rowName: 'from', colName: 'to' });
    const t = p.use ? Strata.explain(m.run, 'path', [...s.at]) : NX.blind(m.run, 'path', [...s.at]), S = 10.5, lab = (d) => Datalog.showRow(d.rel, d.row), lay = V.layout(t, { width: (d) => V.cw(lab(d), S) + 12, gapX: 8, gapY: 50, x: 206, y: 34 }), w = Math.max(680, 206 + lay.width + 14);
    for (const q of lay.nodes) if (q.parent) o += V.line(q.parent.x, q.parent.y + (p.use ? 22 : 7), q.x, q.y - 13, 'mut');
    for (const q of lay.nodes) { const d = q.d, bad = d.again || d.cut; o += V.rect(q.x - q.w / 2, q.y - 12, q.w, 19, bad ? 'f-paper acc' : d.height === 0 ? 'f-fill hair' : 'f-paper ink', { sw: bad ? 1.8 : 1 }) + V.code(q.x, q.y + 1.5, lab(d), bad ? 'acc b' : '', { a: 'middle', size: S }) + V.text(q.x, q.y + 18, d.again ? 'again' : d.cut ? 'goes on' : p.use && d.height ? `height ${d.height}` : '', d.again || d.cut ? 'acc' : 'mut', { a: 'middle', size: 10 }); }
    return V.svg(264, o + V.text(20, 200, 'Shaded: a given fact.', 'mut'), w);
  },
  say: ({ m, s, p }) => { const f = `\`path(${s.at[0]},${s.at[1]})\``, h = m.h.get(s.at); if (p.use) return `${f} has height ${h}. Every row below it has a smaller height, so the tree ends after at most ${h} step${h === 1 ? '' : 's'} at given facts.`; const t = NX.blind(m.run, 'path', [...s.at]); let bad = 0; (function w(q) { if (q.again || q.cut) bad++; q.kids.forEach(w); })(t); return bad ? `Every step here is an instance whose body holds, and still this proves nothing. A row turns up below itself, and one could go round like this without end.` : `This time the tree happens to end at given facts. Try other cells.`; },
  act(a, { s }) { if (a.startsWith('at:')) s.at = a.slice(3); },
});
