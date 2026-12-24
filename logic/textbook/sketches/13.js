// Chapter 13's interactives: orders, indexes, a planner, semijoins, leapfrogging, tries. The model always comes from lib/13.js.
const J13 = {
  num: (n) => n.toLocaleString('en-US'),
  name: (i) => i === 0 ? 'h' : i <= 5 ? 'abcde'[i - 1] : 'p' + i,
  // n pages besides the home page h: every page links to h and back, and the first half of them form a chain
  hub: (n) => { const e = []; for (let i = 1; i <= n; i++) e.push([J13.name(i), 'h'], ['h', J13.name(i)]); for (let i = 1; i < Math.ceil(n / 2); i++) e.push([J13.name(i), J13.name(i + 1)]); return e; },
  // the same pages and the same number of links, spread evenly
  even: (n) => { const N = J13.hub(n).length, e = []; for (const d of [1, 3, 4]) for (let i = 0; i <= n && e.length < N; i++) e.push([J13.name(i), J13.name((i + d) % (n + 1))]); return e; },
  facts: (rel, rows) => rows.map((r) => `${rel}(${r.join(',')}).`).join('\n') + '\n',
  near: 'near(X,Z) :- link(X,Y), link(Y,Z), new(Z).',
  ring: 'ring(X,Y,Z) :- link(X,Y), link(Y,Z), link(Z,X).',
  two: 'two(X,Z) :- link(X,Y), link(Y,Z).',
  // bus, train and ferry: m has many buses in and many trains out, p many trains in and many ferries out; one trip goes through
  trip: (n) => { const up = Array.from({ length: n }, (_, i) => i + 1); return { bus: [...up.map((i) => ['a' + i, 'm']), ['a0', 'k']], train: [...up.map((i) => ['m', 't' + i]), ...up.map((i) => ['v' + i, 'p']), ['k', 's']], ferry: [...up.map((i) => ['p', 'i' + i]), ['s', 'i0']] }; },
  route: 'route(A,D) :- bus(A,B), train(B,C), ferry(C,D).',
  perms: (l) => l.length < 2 ? [l] : l.flatMap((x, i) => J13.perms([...l.slice(0, i), ...l.slice(i + 1)]).map((q) => [x, ...q])),
};
J13.site = J13.hub(5);
J13.graphs = { 'a home page linked with all': J13.hub, 'links spread evenly': J13.even };
// a rule and the sources of its goals, from a program text whose only rule is the last clause
J13.load = (src) => { const p = Datalog.program(src), db = Datalog.load(p, Joins.relation), rule = p.rules[p.rules.length - 1]; return { p, rule, body: rule.body, db, sources: rule.body.map((g) => db.get(g.rel)) }; };
J13.cache = {};
J13.once = (key, f) => J13.cache[key] ||= f();
const num = J13.num;

/* ---------------------------------------------------------------- 13.1 one rule, two orders */
J13.sizes = [5, 10, 15, 20, 25, 30, 35, 40];
Book.sketch('13/orders', {
  title: 'The same rule in two orders', kind: 'race', about: 'near(X,Z) :- link(X,Y), link(Y,Z), new(Z). A bar shows the number of partial matches after each goal.',
  params: { graph: { value: 'a home page linked with all', options: Object.keys(J13.graphs) }, n: { value: 5, min: 5, max: 40, step: 5, label: 'n, pages besides h' } },
  setup: ({ graph }) => J13.once('orders ' + graph, () => J13.sizes.map((n) => { const e = J13.graphs[graph](n), m = J13.load(J13.facts('link', e) + 'new(c).\n' + J13.near); return { n, links: e.length, runs: [[0, 1, 2], [2, 1, 0]].map((o) => Joins.explain(m.body, m.sources, o)) }; })),
  draw({ m, p }) {
    const r = m.find((q) => q.n === p.n), top = Math.max(...r.runs.flatMap((x) => x.steps.map((s) => s.fits))); let o = V.text(24, 20, `${p.n + 1} pages, ${r.links} links, 1 new page`, 'b', { size: 12 });
    r.runs.forEach((x, k) => { const y = 46 + k * 104; o += V.label(24, y, k ? 'new page first' : 'as written'); x.steps.forEach((s, i) => { const yy = y + 20 + i * 24, w = Math.max(2, s.fits / top * 190); o += V.code(24, yy, Datalog.showGoal(s.goal), '', { size: 12 }) + V.rect(108, yy - 11, w, 14, k ? 'f-acc' : 'f-ink') + V.text(114 + w, yy, num(s.fits), 'b', { size: 12 }); }); });
    const max = Math.max(...m.flatMap((q) => q.runs.map((x) => x.steps[1].fits))), ticks = max > 1000 ? [500, 1000, 1500] : [50, 100, 150, 200];
    return V.svg(250, o + V.plot({ x: 440, y: 40, w: 150, h: 160, xmin: 5, xmax: 40, ymin: 0, ymax: Math.max(...ticks) * 1.15, xticks: [5, 10, 20, 30, 40], yticks: ticks, xlab: 'n', ylab: 'partial matches after two goals', mark: p.n, series: [{ name: 'as written', pts: m.map((q) => [q.n, q.runs[0].steps[1].fits]), cls: 'ink' }, { name: 'new first', pts: m.map((q) => [q.n, q.runs[1].steps[1].fits]), cls: 'acc' }] }));
  },
  say: ({ m, p }) => { const r = m.find((q) => q.n === p.n), [a, b] = r.runs.map((x) => x.steps.map((s) => s.fits)); return `Both orders end with the same ${a[2]} rule matches. With two goals, the order as written has ${num(a[1])} partial matches, the other ${num(b[1])}.`; },
});

/* ---------------------------------------------------------------- 13.2 an index at work */
J13.indexRuns = {
  'near, new page first': () => { const m = J13.load(J13.facts('link', J13.site) + 'new(c).\n' + J13.near); return { body: [2, 1, 0].map((i) => m.body[i]), sources: [2, 1, 0].map((i) => m.sources[i]) }; },
  'near, as written': () => J13.load(J13.facts('link', J13.site) + 'new(c).\n' + J13.near),
  'the path rule of §12.3': () => { const e = ['ab', 'bc', 'ca', 'cd'].map((x) => [...x]); return J13.load(J13.facts('path', e) + J13.facts('edge', e) + 'more(X,Y) :- path(X,Z), edge(Z,Y).'); },
};
Book.sketch('13/index', {
  title: 'Matching a body with an index', kind: 'stepper', about: 'A step is one lookup or one row test. Right: where the rows of the current goal come from.',
  params: { run: { value: 'near, new page first', options: Object.keys(J13.indexRuns) } },
  setup: ({ run }) => J13.once('index ' + run, () => { const m = J13.indexRuns[run](), r = Joins.recordIndexJoin(m.body, m.sources), ev = r.events.filter((e) => e.kind !== 'scan'); let looks = 0, tests = 0, full = 0; for (const e of ev) { if (e.kind === 'look') looks++; else { tests++; if (e.next && e.i === m.body.length - 1) full++; } Object.assign(e, { looks, tests, full }); } return { ...m, r, ev }; }),
  steps: (m) => m.ev.length, k0: 4,
  draw({ m, k }) {
    const e = m.ev[k - 1] || { i: 0, env: {}, looks: 0, tests: 0, full: 0, kind: 'none' }, S = 12, now = e.next || e.env, goal = m.body[e.i], look = m.ev.slice(0, k).reverse().find((q) => q.kind === 'look'), cols = e.kind === 'look' ? e.columns : Joins.knownColumns(goal, e.env), src = m.r.sources[e.i], all = [...src]; let o = V.label(24, 18, 'goals, in this order');
    m.body.forEach((g, i) => { const y = 42 + i * 40, here = i === e.i && k; if (here) o += V.rect(16, y - 16, 200, 35, 'f-sel'); o += V.code(24, y, Datalog.showGoal(g), 'mut', { size: S }) + V.code(24, y + 15, i < e.i || here ? Datalog.showGoal(g, i < e.i ? now : e.env) : '', here ? 'b' : '', { size: S }); });
    const vars = [...new Set(m.body.flatMap(Datalog.varsIn))]; o += V.label(24, 178, 'values') + vars.map((v, i) => V.code(24 + i * 62, 196, `${v} = ${now[v] ?? '·'}`, now[v] === undefined ? 'mut' : '', { size: S })).join('');
    o += V.line(232, 10, 232, 250, 'hair'); const x = 248;
    if (!cols.length || cols.length === goal.args.length) {
      o += V.label(x, 18, cols.length ? 'the relation itself' : 'all rows of the first goal'); all.forEach((r, i) => { const xx = x + (i % 6) * 66, y = 44 + Math.floor(i / 6) * 26, on = e.row && e.row.join() === r.join() || e.kind === 'look' && e.values.join() === r.join(); o += V.rect(xx, y - 14, 58, 20, on ? (e.kind === 'row' && !e.next ? 'f-paper acc' : 'f-sel acc') : 'f-paper hair', { sw: on ? 1.8 : 1 }) + V.code(xx + 29, y, r.join(','), on ? 'b' : '', { a: 'middle', size: S }); });
      if (cols.length) o += V.text(x, 214, `Is ${Datalog.showRow(goal.rel, e.values || (look && look.values) || [])} a row? One lookup tells.`, '', { size: 12 });
    } else {
      const table = new Joins.Index(cols, all).table; o += V.code(x, 18, goal.rel, 'b', { size: 12 }) + V.text(x + V.cw(goal.rel) + 8, 18, `filed by the ${cols.map((c) => ['first', 'second', 'third'][c]).join(' and ')} column`, 'mut', { size: 12 });
      const want = JSON.stringify(cols.map((c) => Joins.valueOf(goal.args[c], e.env))); [...table].sort(([a], [b]) => a < b ? -1 : 1).forEach(([key, rows], i) => { const y = 44 + i * 26, hot = key === want; o += V.code(x + 14, y, JSON.parse(key).join(','), hot ? 'acc b' : 'b', { a: 'middle', size: 13 }) + V.line(x + 28, y - 4, x + 44, y - 4, hot ? 'acc' : 'mut', { arrow: hot ? 'ara' : 'arm' }); rows.forEach((r, j) => { const on = hot && e.row && r.join() === e.row.join(); o += V.rect(x + 50 + j * 64, y - 14, 56, 20, on ? 'f-sel acc' : 'f-paper ' + (hot ? 'ink' : 'hair'), { sw: on ? 1.8 : 1 }) + V.code(x + 78 + j * 64, y, r.join(','), on ? 'b' : hot ? '' : 'mut', { a: 'middle', size: S }); }); });
    }
    return V.svg(256, o + V.text(24, 224, `${e.looks} lookups, ${e.tests} row tests`, 'b', { size: 12 }) + V.text(24, 243, `${e.full} rule match${e.full === 1 ? '' : 'es'}`, '', { size: 12 }));
  },
  say: ({ m, k }) => { if (!k) return 'Nothing has been done. The first goal has no known value, so all its rows will be tested.'; const e = m.ev[k - 1], g = m.body[e.i], end = k === m.ev.length ? ` That is the whole run: ${e.looks} lookups and ${e.tests} row tests for ${e.full} rule matches.` : ''; if (e.kind === 'look') { const n = m.ev.slice(k).findIndex((q) => q.i < e.i || q.kind === 'look' && q.i === e.i), rows = m.ev.slice(k).slice(0, n < 0 ? undefined : n).filter((q) => q.i === e.i).length; if (e.columns.length === g.args.length) return `A lookup: is \`${Datalog.showGoal(g, e.env)}\` a row? ${rows ? 'Yes.' : 'No, so this partial match ends here.'}` + end; return `A lookup: which rows fit \`${Datalog.showGoal(g, e.env)}\`? The index hands out ${rows === 0 ? 'nothing' : rows === 1 ? 'one row' : rows + ' rows'}.` + end; } return `\`${Datalog.showRow(g.rel, e.row)}\` ${e.next ? 'fits' : 'does not fit'} \`${Datalog.showGoal(g, e.env)}\`.${e.next && e.i === m.body.length - 1 ? ' All goals are matched: a rule match.' : ''}` + end; },
});

/* ---------------------------------------------------------------- 13.3 the reader is the planner */
J13.plans = {
  'near': () => ({ note: 'Three goals on the site with a home page.', m: J13.load(J13.facts('link', J13.site) + 'new(c).\n' + J13.near), names: ['link', 'link', 'new'] }),
  'a version with a delta': () => { const src = J13.facts('edge', Array.from({ length: 11 }, (_, i) => ['n' + i, 'n' + (i + 1)])) + 'path(X,Y) :- edge(X,Y).\npath(X,Y) :- path(X,Z), path(Z,Y).', run = Joins.run(src), R = run.rounds.filter((r) => r.before.path.delta.length).pop(), old = Joins.asSource(R.before.path.old, 2), delta = Joins.asSource(R.before.path.delta, 2), rule = run.program.rules[1]; return { note: `The version old, delta of the rule with two path goals, in round ${R.n} on a chain of 12 nodes.`, m: { body: rule.body, rule, sources: [old, delta] }, names: ['path, old', 'path, delta'] }; },
  'a constant in a goal': () => ({ note: 'Which people have a colleague in Rome who speaks Greek?', m: J13.load(J13.facts('team', Array.from({ length: 18 }, (_, i) => ['u' + i, 't' + i % 6])) + J13.facts('speaks', Array.from({ length: 24 }, (_, i) => ['u' + i % 18, ['greek', 'latin', 'dutch', 'dutch'][(i + Math.floor(i / 7)) % 4]])) + J13.facts('lives', Array.from({ length: 18 }, (_, i) => ['u' + i, ['rome', 'oslo', 'bern'][i % 5 % 3]])) + 'asks(P) :- team(P,T), team(Q,T), speaks(Q,greek), lives(Q,rome).'), names: ['team', 'team', 'speaks', 'lives'] }),
  'two goals that look alike': () => ({ note: 'Which pages does the author of the front page read, among those the front page links to?', m: J13.load('front(h).\n' + J13.facts('by', [...J13.hub(12).map(([a]) => a).filter((a, i, l) => l.indexOf(a) === i).map((a) => [a, a === 'h' ? 'ann' : 'bob']), ...Array.from({ length: 16 }, (_, i) => ['z' + i, 'bob'])]) + J13.facts('link', J13.hub(12)) + J13.facts('reads', [['ann', 'c'], ['ann', 'z1'], ...Array.from({ length: 10 }, (_, i) => ['bob', J13.name(i + 1)])]) + 'seen(Y) :- front(X), link(X,Y), by(X,P), reads(P,Y).'), names: ['front', 'link', 'by', 'reads'] }),
};
J13.planCase = (name) => J13.once('plan ' + name, () => { const c = J13.plans[name](), all = J13.perms(c.m.body.map((_, i) => i)).map((o) => Joins.explain(c.m.body, c.m.sources, o)).sort((a, b) => a.work - b.work); return { ...c, all, mine: Joins.explain(c.m.body, c.m.sources) }; });
Book.sketch('13/planner', {
  title: 'You are the planner', kind: 'builder', about: 'Select the goals in the order in which they should be matched. Each is matched at once, and its cost is counted.',
  params: { rule: { value: 'near', options: Object.keys(J13.plans) } },
  setup: ({ rule }) => J13.planCase(rule), init: () => ({ order: [] }),
  draw({ m, s }) {
    const { body, sources } = m.m, n = body.length, known = new Set(s.order.flatMap((i) => Datalog.varsIn(body[i]))), run = s.order.length ? Joins.explain(s.order.map((i) => body[i]), s.order.map((i) => sources[i]), s.order.map((_, i) => i)) : null; let o = V.label(24, 18, 'goals not yet matched') + V.label(204, 18, 'rows') + V.label(262, 18, 'known');
    body.forEach((g, i) => { if (s.order.includes(i)) return; const y = 46 + i * 34, know = g.args.filter((t) => !t.var || known.has(t.var)).length; o += V.rect(24, y - 17, 168, 26, 'f-paper ink', { act: 'take:' + i, name: Datalog.showGoal(g) }) + V.code(32, y, Datalog.showGoal(g), 'b', { size: 12, act: 'take:' + i }) + V.text(204, y, Joins.sizeOf(sources[i]), '', { size: 12 }) + V.text(262, y, `${know} of ${g.args.length}`, know ? '' : 'mut', { size: 12 }); });
    if (s.order.length === n) o += V.text(24, 46, 'All goals are matched.', 'b', { size: 12 });
    const x = 330; o += V.line(318, 10, 318, 46 + n * 34, 'hair') + V.label(x, 18, 'your order') + ['lookups', 'row tests', 'fit'].map((t, i) => V.text(530 + i * 62, 18, t, 'mut', { a: 'end', size: 11 })).join('');
    if (run) run.steps.forEach((q, i) => { const y = 46 + i * 34; o += V.text(x, y, i + 1, 'mut', { size: 12 }) + V.code(x + 16, y, Datalog.showGoal(q.goal), '', { size: 12 }) + [q.lookups, q.rows, q.fits].map((v, j) => V.text(530 + j * 62, y, num(v), j === 2 ? 'b' : '', { a: 'end', size: 12 })).join('') + V.line(x, y + 12, 660, y + 12, 'hair'); }); else o += V.text(x, 46, 'nothing selected yet', 'mut', { size: 12 });
    const y = 66 + n * 34; o += V.text(24, y, m.names.some((q) => /delta/.test(q)) ? `goal 1 takes old rows, goal 2 takes the delta` : '', 'mut', { size: 12 }) + V.text(x, y, run ? `work so far: ${num(run.work)}` : 'work so far: 0', 'acc b', { size: 13 });
    return V.svg(y + 12, o);
  },
  say: ({ m, s }) => { const n = m.m.body.length; if (!s.order.length) return `${m.note} Which goal should be matched first?`; if (s.order.length < n) { const f = Joins.explain(s.order.map((i) => m.m.body[i]), s.order.map((i) => m.m.sources[i]), s.order.map((_, i) => i)).steps.pop().fits; return `${f === 1 ? 'There is 1 partial match' : `There are ${f} partial matches`} now. Every one of them costs a lookup for the next goal.`; } const w = Joins.explain(m.m.body, m.m.sources, s.order).work, best = m.all[0].work, worst = m.all[m.all.length - 1].work, plan = m.mine.order.map((i) => i + 1).join(', '); return `Your order costs ${num(w)}. ${w === best ? 'No order costs less' : `The best costs ${num(best)}`}, and the worst costs ${num(worst)}. The planner of this section takes the goals ${plan}, at a cost of ${num(m.mine.work)}.`; },
  actions: [{ act: 'back', label: 'Take back one goal' }, { act: 'plan', label: 'Use the planner’s order' }, { act: 'again', label: 'Start over' }],
  act(a, { s, m }) { if (a === 'back') s.order.pop(); if (a === 'again') s.order = []; if (a === 'plan') s.order = m.mine.order.slice(); if (a.startsWith('take:') && !s.order.includes(+a.slice(5))) s.order.push(+a.slice(5)); },
});

/* ---------------------------------------------------------------- 13.4 semijoins */
J13.pairs = [['train', 'bus', 'trains that a bus reaches'], ['train', 'ferry', 'trains that reach a ferry'], ['bus', 'train', 'buses that reach a train'], ['ferry', 'train', 'ferries that a train reaches']];
Book.sketch('13/semijoin', {
  title: 'Remove what cannot contribute', kind: 'puzzle', about: 'route(A,D) :- bus(A,B), train(B,C), ferry(C,D). Keep only the rows of one relation that have a partner in another. The aim: every order is cheap.',
  params: { n: { value: 4, min: 2, max: 6, step: 1, label: 'n, buses into m and ferries out of p' } },
  setup: ({ n }) => { const t = J13.trip(n), m = J13.load(Object.entries(t).map(([k, r]) => J13.facts(k, r)).join('') + J13.route); return { t, body: m.body, sources: m.sources, start: [[0, 1, 2], [2, 1, 0], [1, 0, 2]].map((o) => Joins.explain(m.body, m.sources, o).work) }; },
  init: (m) => ({ rows: { bus: m.t.bus, train: m.t.train, ferry: m.t.ferry }, spent: 0, note: '', done: [] }),
  draw({ m, s, p }) {
    const g = { bus: m.body[0], train: m.body[1], ferry: m.body[2] }; let o = ''; const H = 40 + (2 * 6 + 1) * 17;
    Object.keys(m.t).forEach((k, j) => { const x = 24 + j * 118, left = new Set(s.rows[k].map(String)); o += V.code(x, 20, Datalog.showGoal(g[k]), 'b', { size: 12 }) + V.text(x, 36, `${s.rows[k].length} of ${m.t[k].length} rows`, 'mut'); m.t[k].forEach((r, i) => { const y = 56 + i * 16.5, on = left.has(String(r)); o += V.code(x, y, r.join(','), on ? 'b' : 'mut', { size: 12 }) + (on ? '' : V.line(x - 3, y - 4, x + V.cw(r.join(',')) + 3, y - 4, 'mut')); }); });
    const x = 392; o += V.line(376, 10, 376, H + 12, 'hair') + V.label(x, 20, 'keep only the'); J13.pairs.forEach(([a, b, t], i) => { const y = 46 + i * 28; o += V.rect(x, y - 15, 268, 22, s.done.includes(i) ? 'f-fill hair' : 'f-paper ink', { act: 'semi:' + i, name: t }) + V.text(x + 10, y, t, '', { size: 12, act: 'semi:' + i }); });
    const src = m.body.map((q) => Joins.asSource(s.rows[q.rel], 2)), cost = [[0, 1, 2], [2, 1, 0], [1, 0, 2]].map((q) => Joins.explain(m.body, src, q).work); o += V.label(x, 172, 'work for the join') + V.text(560, 172, 'now', 'mut', { a: 'end' }) + V.text(650, 172, 'at the start', 'mut', { a: 'end' });
    ['bus, train, ferry', 'ferry, train, bus', 'train, bus, ferry'].forEach((t, i) => { const y = 192 + i * 20; o += V.text(x, y, t, '', { size: 12 }) + V.text(560, y, num(cost[i]), 'b', { a: 'end', size: 12 }) + V.text(650, y, num(m.start[i]), 'mut', { a: 'end', size: 12 }); });
    return V.svg(H + 20, o + V.text(x, 262, `work for the semijoins so far: ${s.spent}`, 'acc b', { size: 12 }));
  },
  say: ({ s }) => s.note || 'No row has been removed. Which rows can you see that lead nowhere?', actions: [{ act: 'reduce', label: 'Do what reduce() does' }, { act: 'again', label: 'Start over' }],
  act(a, { s, m }) {
    const semi = (i) => { const [k, by] = J13.pairs[i], g = (q) => m.body.find((z) => z.rel === q), r = Joins.measure(() => Joins.semijoin(g(k), s.rows[k], g(by), s.rows[by])), gone = s.rows[k].length - r.result.length; s.rows = { ...s.rows, [k]: r.result }; s.spent += r.work; if (!s.done.includes(i)) s.done.push(i); return `${r.work} lookups, one for each row of \`${k}\` that was left. ${gone ? `${gone} of them ${gone === 1 ? 'has' : 'have'} no partner in \`${by}\` and ${gone === 1 ? 'goes' : 'go'}.` : `Every one has a partner in \`${by}\`, so nothing goes.`}`; };
    if (a === 'again') Object.assign(s, { rows: { ...m.t }, spent: 0, note: '', done: [] });
    if (a === 'reduce') { Object.assign(s, { rows: { ...m.t }, spent: 0, done: [] }); for (const i of [0, 3, 1, 2]) semi(i); s.note = `First each relation is compared with the ones before it, then with the ones after it. One row is left in each, for ${s.spent} lookups.`; }
    if (a.startsWith('semi:')) { s.note = semi(+a.slice(5)); if (Object.values(s.rows).every((r) => r.length === 1)) s.note += ' Only the rows of the one trip are left, and every order is cheap.'; }
  },
});

/* ---------------------------------------------------------------- 13.5 how many rings can there be */
J13.ringCount = (links) => { const m = J13.load(J13.facts('link', links) + J13.ring), x = Joins.explain(m.body, m.sources, [0, 1, 2]); return { pairs: x.steps[1].fits, matches: x.matches }; };
J13.starts = { 'a home page': () => J13.hub(5).filter(([a, b]) => a === 'h' || b === 'h').map((r) => r.join('')), 'nothing': () => [], 'the site of §13.1': () => J13.site.map((r) => r.join('')) };
Book.sketch('13/bound', {
  title: 'How many matches can N links have?', kind: 'puzzle', about: 'A filled cell is a link from the page of its row to the page of its column. Select cells to add and remove links.',
  params: { start: { value: 'the site of §13.1', options: Object.keys(J13.starts) } },
  setup: () => ({}), init: (m, p) => ({ on: J13.starts[p.start](), won: [] }),
  draw({ s, p }) {
    const P = 'habcde', links = s.on.map((q) => [...q]), N = links.length, c = N ? J13.ringCount(links) : { pairs: 0, matches: 0 }, bound = N ? Math.floor(N ** 1.5 + 1e-9) : 0, top = Math.max(N * N / 4, c.pairs, bound, 1); J13.aims.forEach((a, i) => { if (!s.won.includes(i) && a.ok(N, c.pairs, c.matches, bound)) s.won.push(i); });
    let o = V.grid(76, 42, P, P, 32, (a, b) => { const on = s.on.includes(a + b); return { cls: on ? 'f-ink ink' : 'f-paper hair', act: 'cell:' + a + b, name: `link(${a},${b})` }; }, { rowName: 'from', colName: 'to' });
    const x = 320, bar = (y, t, v, cls) => V.text(x, y, t, '', { size: 12 }) + V.rect(x, y + 6, Math.max(1, v / top * 250), 13, cls) + V.text(x + 8 + Math.max(1, v / top * 250), y + 17, num(v), 'b', { size: 12 });
    o += V.text(x, 22, `N = ${N} links`, 'b', { size: 13 }) + bar(48, 'partial matches after two goals', c.pairs, 'f-ink') + bar(88, 'matches of ring', c.matches, 'f-acc') + bar(128, 'N · √N', bound, 'f-fill2');
    J13.aims.forEach((a, i) => { const y = 184 + i * 19, w = s.won.includes(i); o += V.rect(x, y - 10, 11, 11, w ? 'f-acc ink' : 'f-paper ink') + V.text(x + 20, y, a.t, w ? 'b' : '', { size: 12 }); });
    return V.svg(250, o);
  },
  say: ({ s }) => { const N = s.on.length; if (!N) return 'No link. Select a cell to add one.'; const c = J13.ringCount(s.on.map((q) => [...q])), b = N ** 1.5; return `${N} links give ${c.pairs} pairs of links that follow each other and ${c.matches} match${c.matches === 1 ? '' : 'es'} of the whole body. ${Math.abs(c.matches - b) < 1e-6 ? 'That is N · √N exactly: no graph with this many links has more.' : c.pairs > b ? 'There are more partial matches than any set of N links could have rings.' : `The number of matches never exceeds N · √N, here ${Math.floor(b)}.`}`; },
  actions: [{ act: 'square', label: 'Link three pages in every way' }, { act: 'clear', label: 'Remove all links' }],
  act(a, { s }) { if (a === 'clear') s.on = []; if (a === 'square') s.on = [...'abc'].flatMap((x) => [...'abc'].map((y) => x + y)); if (a.startsWith('cell:')) { const c = a.slice(5); s.on = s.on.includes(c) ? s.on.filter((q) => q !== c) : [...s.on, c]; } },
});
J13.aims = [
  { t: '12 links or fewer, at least 30 partial matches, no ring', ok: (N, p, m) => N <= 12 && p >= 30 && m === 0 },
  { t: '16 links and 64 matches, which is 16 · √16', ok: (N, p, m) => N === 16 && m === 64 },
  { t: '4 links with exactly 2 · 4 = 8 matches', ok: (N, p, m) => N === 4 && m === 8 },
];

/* ---------------------------------------------------------------- 13.7 leapfrogging by hand */
J13.lists = {
  'three lists': [[2, 5, 6, 9, 14, 17, 21, 23], [1, 3, 5, 11, 14, 16, 21], [4, 5, 7, 8, 10, 14, 18, 22]],
  'a short and a long list': [[7, 19], [1, 2, 3, 5, 7, 8, 10, 12, 13, 16, 20]],
  'nothing in common': [[1, 4, 8, 12, 15], [2, 6, 9, 13, 16], [3, 7, 11, 14, 17]],
  'three equal lists': [[2, 4, 8], [2, 4, 8], [2, 4, 8]],
};
J13.at = (lists, pos) => lists.map((l, i) => l[pos[i]]);
Book.sketch('13/leapfrog', {
  title: 'You move the iterators', kind: 'builder', about: 'Move the iterator with the smallest key: select the key in its list to which it must go. When all stand on the same key, report it.',
  params: { lists: { value: 'three lists', options: Object.keys(J13.lists) } },
  setup: ({ lists }) => ({ lists: J13.lists[lists], run: Joins.recordLeapfrog(J13.lists[lists]) }), init: (m) => ({ pos: m.lists.map(() => 0), out: [], moves: 0, note: '', took: false, over: false, bad: -1 }),
  draw({ m, s }) {
    const keys = J13.at(m.lists, s.pos), live = keys.filter((x) => x !== undefined), max = Math.max(...live), W = Math.min(46, 560 / Math.max(...m.lists.map((l) => l.length))); let o = '';
    for (let i = 0; i < 3; i++) { const l = m.lists[i], y = 30 + i * 52; if (!l) continue; o += V.text(24, y + 17, `list ${i + 1}`, '', { size: 12 }); l.forEach((v, j) => { const here = s.pos[i] === j, gone = j < s.pos[i]; o += V.rect(76 + j * W, y, W - 6, 26, here ? 'f-sel acc' : gone ? 'f-fill hair' : 'f-paper ink', { act: `go:${i}:${j}`, name: `list ${i + 1}, key ${v}`, sw: here ? 2 : 1 }) + V.text(76 + j * W + (W - 6) / 2, y + 17, v, here ? 'acc b' : gone ? 'mut' : '', { a: 'middle', size: 13, act: `go:${i}:${j}` }); }); if (s.pos[i] >= l.length) o += V.text(80 + l.length * W, y + 17, 'at the end', 'acc b', { size: 12 }); }
    return V.svg(224, o + V.line(16, 184, 664, 184, 'hair') + V.text(24, 206, s.over ? 'finished' : `smallest key ${Math.min(...live)}, largest key ${max}`, 'b', { size: 12 }) + V.text(260, 206, `reported: ${s.out.join(', ') || 'nothing yet'}`, '', { size: 12 }) + V.text(660, 206, `${s.moves} moves`, 'b', { a: 'end', size: 12 }));
  },
  say: ({ s, m }) => s.note || (Math.min(...J13.at(m.lists, s.pos)) === Math.max(...J13.at(m.lists, s.pos)) ? 'All iterators already stand on the same key.' : 'Which iterator has the smallest key? It cannot find a partner before the largest of the current keys.'),
  actions: [{ act: 'report', label: 'All equal: report the key' }, { act: 'one', label: 'Make one step for me' }, { act: 'again', label: 'Start over' }],
  act(a, { s, m }) {
    if (a === 'again') { Object.assign(s, { pos: m.lists.map(() => 0), out: [], moves: 0, note: '', took: false, over: false }); return; } if (s.over) return;
    const keys = J13.at(m.lists, s.pos), lo = Math.min(...keys), hi = Math.max(...keys), equal = lo === hi, target = (i) => { const it = Joins.listIterator(m.lists[i]); it.level.at = s.pos[i]; if (equal) it.next(); else it.seek(hi); return it.level.at; };   // where the engine's iterator lands
    const move = (i) => { const to = target(i), from = keys[i]; s.pos = s.pos.map((q, j) => j === i ? to : q); s.moves++; s.took = false; const now = m.lists[i][to]; if (now === undefined) { s.over = true; s.note = `List ${i + 1} has no key ${equal ? `after ${from}` : `from ${hi} on`}. Nothing more can be common to all lists, so the run is over: ${s.moves} moves${s.moves === m.run.moves ? ', as many as the function below makes' : ''}.`; } else s.note = equal ? `${from} is done. List ${i + 1} goes to its next key, ${now}.` : `List ${i + 1} goes from ${from} to ${now}, the first of its keys that is not smaller than ${hi}.${to - s.pos[i] > 1 ? ' It has skipped keys without looking at them.' : ''}`; };
    const report = () => { s.out = [...s.out, lo]; s.took = true; s.note = `${lo} is in every list. Now move any iterator to its next key.`; };
    if (a === 'report') { if (!equal) s.note = `Not all equal: the smallest key is ${lo}, the largest ${hi}.`; else if (s.took) s.note = `${lo} has been reported. Move an iterator to its next key.`; else report(); return; }
    if (a === 'one') { if (equal && !s.took) report(); else move(keys.indexOf(lo)); return; }
    if (!a.startsWith('go:')) return; const [, i, j] = a.split(':').map(Number);
    if (equal && !s.took) { s.note = `All iterators stand on ${lo}. Report it before you move.`; return; }
    if (j <= s.pos[i]) { s.note = `The iterator of list ${i + 1} is past ${m.lists[i][j]} or stands on it. Iterators only move forward.`; return; }
    if (!equal && keys[i] !== lo) { s.note = `List ${i + 1} stands on ${keys[i]}, and that may still be common to all. The smallest key, ${lo}, cannot: some list has nothing before ${hi}.`; return; }
    const to = target(i); if (j < to) { s.note = `${m.lists[i][j]} is smaller than ${hi}, and the list that stands on ${hi} has no key before it that is left. Go further.`; return; } if (j > to) { s.note = to >= m.lists[i].length ? '' : `Too far: ${m.lists[i][to]} has been skipped, and it could be common to all lists.`; return; } move(i);
  },
});

/* ---------------------------------------------------------------- 13.8 a trie iterator */
J13.trains = [['bern', 'oslo', 7], ['bern', 'oslo', 12], ['bern', 'rome', 9], ['oslo', 'bern', 8], ['oslo', 'rome', 6], ['oslo', 'rome', 10], ['oslo', 'rome', 18], ['rome', 'bern', 7], ['rome', 'paris', 11]];
J13.tries = {
  'link(X,Y), sorted by X': () => ({ cols: ['X', 'Y'], rows: J13.site.slice() }), 'link(Z,X), sorted by X': () => ({ cols: ['X', 'Z'], rows: J13.site.map(([a, b]) => [b, a]) }), 'train(From,To,Hour)': () => ({ cols: ['From', 'To', 'Hour'], rows: J13.trains.slice() }),
};
J13.mount = (rows, levels) => { const t = new Joins.TrieIterator(rows); t.levels = levels.map((l) => ({ ...l })); return t; };
Book.sketch('13/trie', {
  title: 'Moving about in a trie', kind: 'map', about: 'The sorted rows, and the same rows as a trie. The iterator stands on the red key. Outlined keys can be reached on its level. Select one to seek it.',
  params: { relation: { value: 'link(X,Y), sorted by X', options: Object.keys(J13.tries) } },
  setup: ({ relation }) => { const t = J13.tries[relation](); return { ...t, rows: t.rows.sort(Joins.compareRows) }; }, init: (m) => ({ levels: [{ at: 0, end: m.rows.length }], moves: 1, note: '' }),
  draw({ m, s }) {
    const it = J13.mount(m.rows, s.levels), d = s.levels.length, end = d && it.atEnd(), D = m.cols.length, cw = D === 3 ? 48 : 34; let o = ''; const RH = 17, y0 = 40;
    m.cols.forEach((c, j) => { o += V.text(56 + j * cw, 22, c, j === d - 1 ? 'acc b' : 'mut', { size: 12 }); }); m.rows.forEach((r, i) => { const l = s.levels[d - 1]; o += V.text(36, y0 + i * RH, i, 'mut', { a: 'end', size: 10 }); if (l && i >= l.at && i < l.end) o += V.rect(46, y0 + i * RH - 12, D * cw, RH, i < it.pastKey() ? 'f-sel' : 'f-fill'); r.forEach((v, j) => { const on = s.levels[j] && i === s.levels[j].at && !(end && j === d - 1); o += V.code(56 + j * cw, y0 + i * RH, v, on ? 'acc b' : '', { size: 12 }); }); });
    const root = { v: 'start', kids: [], depth: -1, at: 0 }; m.rows.forEach((r, i) => { let q = root; r.forEach((v, j) => { let k = q.kids[q.kids.length - 1]; if (!k || k.v !== v) { k = { v, kids: [], depth: j, at: i }; q.kids.push(k); } q = k; }); });
    const X0 = 46 + D * cw + 40, S = 11, lay = V.layout(root, { width: (q) => V.cw(q.v, S) + 8, gapX: D === 3 ? 6 : 5, gapY: D === 3 ? 62 : 84, x: X0, y: 34 }), l = s.levels[d - 1], on = (q) => s.levels[q.depth] && s.levels[q.depth].at === q.at && !(end && q.depth === d - 1), sib = (q) => q.depth === d - 1 && l && q.at >= l.at && q.at < l.end;
    for (const q of lay.nodes) if (q.parent) o += V.line(q.parent.x, q.parent.y + 7, q.x, q.y - 13, on(q.d) ? 'acc' : 'hair', { sw: on(q.d) ? 1.8 : 1 });
    for (const q of lay.nodes) { const h = on(q.d), b = sib(q.d); o += V.rect(q.x - q.w / 2, q.y - 12, q.w, 18, h ? 'f-sel acc' : 'f-paper ' + (b ? 'ink' : 'hair'), { sw: h ? 2 : 1, act: b ? 'seek:' + q.d.at : undefined, name: String(q.d.v) }) + V.code(q.x, q.y + 1, q.d.v, h ? 'acc b' : b ? '' : 'mut', { a: 'middle', size: S, act: b ? 'seek:' + q.d.at : undefined }); }
    const H = Math.max(y0 + 12 * RH, 230); return V.svg(H + 24, o + V.text(X0, H + 4, d ? `level ${d}, ${end ? 'at the end' : `key ${it.key()}`}` : 'above the first level', 'b', { size: 12 }) + V.text(660, H + 4, `${s.moves} move${s.moves === 1 ? '' : 's'}`, 'b', { a: 'end', size: 12 }));
  },
  say: ({ s, m }) => s.note || `One open has put the iterator on the first ${m.cols[0]}, ${m.rows[0][0]}.`,
  actions: [{ act: 'open', label: 'open' }, { act: 'next', label: 'next' }, { act: 'up', label: 'up' }, { act: 'again', label: 'Start over' }],
  act(a, { s, m }) {
    if (a === 'again') { Object.assign(s, { levels: [{ at: 0, end: m.rows.length }], moves: 1, note: '' }); return; } const it = J13.mount(m.rows, s.levels), d = s.levels.length, end = d && it.atEnd(), D = m.cols.length;
    if (a === 'open') { if (d === D) s.note = 'This is the last column. There is nothing below.'; else if (end) s.note = 'The iterator is at the end of its level and stands on no key. Go up first.'; else { it.open(); s.moves++; s.note = `Down one level. The keys here are the values of ${m.cols[d]}${d ? ` in the rows that begin with ${m.rows[it.level.at].slice(0, d).join(', ')}` : ''}: rows ${it.level.at} to ${it.level.end - 1}.`; } }
    else if (a === 'up') { if (!d) s.note = 'The iterator is above the first level already.'; else { it.up(); s.note = d === 1 ? 'Back above the first level.' : `Back on the ${m.cols[d - 2]} ${it.key()}, where open was called.`; } }
    else if (a === 'next') { if (!d) s.note = 'There is no key yet. Use open.'; else if (end) s.note = 'The level is at its end. Only up is possible.'; else { it.next(); s.moves++; s.note = it.atEnd() ? 'No further key: the iterator is at the end of this level. Only up is possible now.' : `The next ${m.cols[d - 1]} is ${it.key()}, first found in row ${it.level.at}.`; } }
    else if (a.startsWith('seek:')) { const to = +a.slice(5), v = m.rows[to][d - 1]; if (!end && to === it.level.at) s.note = `The iterator stands on ${v} already.`; else { it.seek(v); s.moves++; s.note = `seek(${v}) is one move, however many keys lie between.`; } }
    s.levels = it.levels.map((l) => ({ ...l }));
  },
});

/* ---------------------------------------------------------------- 13.9 Leapfrog Triejoin, move by move */
J13.triGraphs = { 'the site of §13.1': J13.site, 'the running graph': ['ab', 'bc', 'ca', 'cd'].map((e) => [...e]) };
Book.sketch('13/triejoin', {
  title: 'One variable at a time', kind: 'stepper', about: 'ring(X,Y,Z) :- link(X,Y), link(Y,Z), link(Z,X). The third copy of link is sorted by X. A step is one move of an iterator, or a key on which the iterators agree.',
  params: { graph: { value: 'the site of §13.1', options: Object.keys(J13.triGraphs) } },
  setup: ({ graph }) => J13.once('tri ' + graph, () => { const m = J13.load(J13.facts('link', J13.triGraphs[graph]) + J13.ring), r = Joins.recordTriejoin(m.body, m.sources, ['X', 'Y', 'Z']); let moves = 0, found = []; for (const e of r.events) { if (['open', 'next', 'seek'].includes(e.kind)) moves++; if (e.kind === 'found') found = [...found, e.found]; e.moves = moves; e.list = found; } return { m, r, cols: r.tries.map((t) => t.vars) }; }),
  steps: (m) => m.r.events.length - 1, k0: 12,
  draw({ m, k }) {
    const e = m.r.events[k], depth = Math.max(0, ...e.at.map((l, i) => l.length ? m.r.order.indexOf(m.cols[i][l.length - 1]) + 1 : 0)), cur = m.r.order[depth - 1]; let o = '';
    m.r.tries.forEach(({ trie }, t) => {
      const x = 24 + t * 140, lv = e.at[t], l = lv[lv.length - 1], active = lv.length && m.cols[t][lv.length - 1] === cur, moved = e.trie === t; o += V.code(x, 20, Datalog.showGoal(m.m.body[t]), 'b', { size: 12 }) + m.cols[t].map((c, j) => V.text(x + 22 + j * 34, 40, c, c === cur && active ? 'acc b' : 'mut', { a: 'middle', size: 12 })).join('');
      trie.rows.forEach((r, i) => { const y = 58 + i * 16; if (l && i >= l.at && i < l.end) o += V.rect(x + 4, y - 11.5, 70, 16, 'f-fill'); r.forEach((v, j) => { const on = lv[j] && lv[j].at === i && lv[j].at < lv[j].end; if (on) o += V.rect(x + 9 + j * 34, y - 11.5, 26, 15, 'f-sel ' + (j === lv.length - 1 && moved ? 'acc' : 'hair'), { sw: j === lv.length - 1 && moved ? 1.8 : 1 }); o += V.code(x + 22 + j * 34, y, v, on ? (active && j === lv.length - 1 ? 'acc b' : 'b') : '', { a: 'middle', size: 12 }); }); }); if (l && l.at === l.end) o += V.text(x + 80, 58 + Math.max(0, l.at - 1) * 16, 'end', 'acc b');
    });
    const x = 452; o += V.line(438, 10, 438, 254, 'hair') + V.label(x, 20, 'values') + m.r.order.map((v, i) => V.code(x, 42 + i * 18, `${v} = ${e.env[v] ?? '·'}`, v === cur ? 'acc b' : '', { size: 13 })).join('') + V.label(x, 112, `matches: ${e.list.length}`) + e.list.map((f, i) => V.code(x, 132 + i * 17, m.r.order.map((v) => f[v]).join(','), e.kind === 'found' && i === e.list.length - 1 ? 'acc b' : '', { size: 12 })).join('') + V.text(x, 250, `${e.moves} of ${m.r.lookups} moves`, 'b', { size: 12 });
    return V.svg(262, o);
  },
  say: ({ m, k }) => { const e = m.r.events[k], g = (t) => `\`${Datalog.showGoal(m.m.body[t])}\``, v = e.trie !== undefined && e.trie >= 0 ? m.cols[e.trie][e.depth - 1] : ''; if (e.kind === 'start') return 'Three sorted lists of rows, and no variable has a value. Two goals contain X. Their iterators are opened first.'; if (e.kind === 'found') return `X, Y and Z have values, so the body holds: \`${Datalog.showGoal(m.m.rule.head, e.found)}\`.`; const w = e.kind === 'agree' ? '' : `The iterator of ${g(e.trie)}`; if (e.kind === 'open') return `${w} goes down to ${v}. Its first key is ${e.now}. The shaded rows are the ones it can still reach on this level.`; if (e.kind === 'agree') return `Both iterators stand on ${e.value}, so ${m.r.order[Math.max(...e.at.map((l, i) => l.length ? m.r.order.indexOf(m.cols[i][l.length - 1]) : 0))]} = ${e.value} is possible.`; const to = e.end ? 'reaches the end of its level. Nothing more is common here' : `now stands on ${e.now}`; return e.kind === 'seek' ? `${w} seeks ${e.to} and ${to}.` : `${w} goes on from ${e.key} and ${to}.`; },
});

/* ---------------------------------------------------------------- 13.10 which method does the least work */
J13.raceRules = { 'near(X,Z)': J13.near, 'two(X,Z)': J13.two, 'route(A,D)': J13.route, 'ring(X,Y,Z)': J13.ring };
// as many buses, trains and ferries as in trip(n), but every town has about the same number of each
J13.evenTrip = (n) => { const all = Array.from({ length: n + 1 }, (_, i) => i); return { bus: all.map((i) => ['a' + i, 'b' + i]), train: [...all.map((i) => ['b' + i, 'c' + i]), ...all.slice(0, n).map((i) => ['b' + i, 'c' + (i + 1)])], ferry: all.map((i) => ['c' + i, 'd' + i]) }; };
J13.raceData = (rule, graph, n) => { const skew = graph === 'skewed'; return rule === 'route(A,D)' ? Object.entries((skew ? J13.trip : J13.evenTrip)(n)).map(([k, r]) => J13.facts(k, r)).join('') : J13.facts('link', (skew ? J13.hub : J13.even)(n)) + (rule === 'near(X,Z)' ? 'new(c).\n' : ''); };
J13.methods = [['planned pairwise', 'index, planned', 'pair', 'f-ink', 'ink', 'pairwise'], ['semijoins first', 'semijoins first', 'semi', 'f-mut', 'mut', 'semijoins'], ['Leapfrog Triejoin', 'leapfrog triejoin', 'leap', 'f-acc', 'acc', 'triejoin'], ['mixed plan', 'free join, mixed', 'mixed', 'f-fill2 ink', 'ink', 'mixed']];
J13.race = (rule, graph) => J13.once(`race ${rule} ${graph}`, () => J13.sizes.map((n) => { const src = J13.raceData(rule, graph, n) + J13.raceRules[rule], out = { n, rows: Datalog.program(src).facts.length }; for (const [, way, key] of J13.methods) out[key] = Joins.run(src, way, { keep: false }).count; return out; }));
Book.sketch('13/race', {
  title: 'Three methods on two kinds of data', kind: 'comparison', about: 'Work counts lookups, row tests and moves. Rows filed or sorted are counted apart.',
  params: { rule: { value: 'ring(X,Y,Z)', options: Object.keys(J13.raceRules) }, graph: { value: 'skewed', options: ['skewed', 'spread evenly'], label: 'data' }, n: { value: 20, min: 5, max: 40, step: 5, label: 'n, size of the data' }, mixed: { value: false, label: 'add the mixed plan of §13.11' } },
  setup: ({ rule, graph }) => J13.race(rule, graph),
  draw({ m, p }) {
    const r = m.find((q) => q.n === p.n), list = J13.methods.filter((q) => q[2] !== 'mixed' || p.mixed), top = Math.max(...list.map((q) => r[q[2]].work)); let o = V.code(24, 20, J13.raceRules[p.rule], 'b', { size: 12 }) + V.text(24, 42, `${num(r.rows)} rows, ${num(r.pair.matches)} match${r.pair.matches === 1 ? '' : 'es'}`, '', { size: 12 });
    list.forEach(([t, , key, cls], i) => { const y = 72 + i * 40, c = r[key], w = Math.max(2, c.work / top * 210); o += V.text(24, y, t, 'b', { size: 12 }) + V.text(270, y, `${num(c.filed)} rows filed or sorted`, 'mut', { a: 'end', size: 10.5 }) + V.rect(24, y + 6, w, 13, cls) + V.text(32 + w, y + 17, num(c.work), 'b', { size: 12 }); });
    const max = Math.max(...m.flatMap((q) => list.map((z) => q[z[2]].work))), step = [10, 20, 50, 100, 200, 500, 1000, 2000].find((t) => max / t <= 4.5);
    // the names of the lines, from the lowest up, so that none runs into the axis
    const last = m[m.length - 1]; let floor = 191; list.map((z) => [z[5], z[4], 184 - last[z[2]].work / max * 130]).sort((a, b) => b[2] - a[2]).forEach(([name, cls, y]) => { floor = Math.min(y, floor - 13); o += V.text(596, floor, name, cls === 'ink' ? '' : cls); });
    return V.svg(224, o + V.plot({ x: 400, y: 50, w: 190, h: 130, labels: false, xmin: 5, xmax: 40, ymin: 0, ymax: max, xticks: [5, 10, 20, 30, 40], yticks: Array.from({ length: Math.floor(max / step) }, (_, i) => (i + 1) * step), xlab: 'n', ylab: 'work', mark: p.n, series: list.map(([, , key, , cls, name]) => ({ name, cls, dash: key === 'mixed', pts: m.map((q) => [q.n, q[key].work]) })) }));
  },
  say: ({ m, p }) => { const r = m.find((q) => q.n === p.n), list = J13.methods.filter((q) => q[2] !== 'mixed' || p.mixed).map((q) => [q[0], r[q[2]].work]).sort((a, b) => a[1] - b[1]), far = r.pair.work >= 2 * list[0][1], circle = p.rule === 'ring(X,Y,Z)'; return `The least work is done by ${list[0][0] === 'Leapfrog Triejoin' ? list[0][0] : `the ${list[0][0]}${/mixed/.test(list[0][0]) ? '' : list[0][0] === 'semijoins first' ? ' method' : ' join'}`}: ${num(list[0][1])}. ${far ? `Every order is bad here, and the goals form a ${circle ? 'circle' : 'chain'}.` : list[0][0] === 'planned pairwise' ? 'No cure is needed.' : 'The pairwise join is not far behind.'}`; },
});
globalThis.J13 = J13;
