// figs/17.js: the static figures and printed runs of Chapter 17, all from lib/17.js. Programs and drawing helpers come from sketches/17.js.
const dmPad = (rows, gap = 3) => { const w = rows[0].map((_, i) => Math.max(...rows.map((r) => String(r[i]).length))); return rows.map((r) => r.map((c, i) => String(c).padEnd(w[i])).join(' '.repeat(gap)).trimEnd()); };
const DM_SHIP = 'module(app).\nmodule(lib).\nmodule(doc).\nrun(app).\nrun(lib).\nchanged(lib).\ntested(X) :- run(X).\nstale(X) :- tested(X), changed(X).\nship(X) :- module(X), \\+ stale(X), tested(X).\n';
globalThis.DM_SHIP = DM_SHIP;
module.exports = {
  // the 12 facts of path, once for each form of rule 2; red: needed for path(a,Y)
  dm_needed: () => {
    let o = ''; [['the path first', 24], ['the edge first', 360]].forEach(([rule, x]) => {
      const n = DM17.needed(DM17.paths(rule), 'a'), text = (rule === 'the path first' ? DM17.first : DM17.edge).trim().split('\n')[1];
      o += V.text(x, 18, `rule 2 with ${rule}`, 'b', { size: 12 }) + V.code(x, 36, text, '', { size: 11 }) + V.grid(x + 60, 74, 'abcd', 'abcd', 32, (a, b) => { const f = a + b; return n.why.has(f) ? { cls: 'f-acc ink' } : n.all.includes(f) ? { cls: 'f-fill2 ink' } : { cls: 'f-paper hair' }; }, { rowName: 'from', colName: 'to' });
      o += V.text(x + 206, 110, n.why.size, 'acc b', { size: 20 }) + V.text(x + 206, 126, 'needed', 'acc') + V.text(x + 206, 162, n.all.length - n.why.size, 'b', { size: 20 }) + V.text(x + 206, 178, 'not needed', '');
    }); return V.svg(214, o);
  },
  // the rewritten program for the peers of eli, with every rule match
  dm_run_peers: () => {
    const run = Demand.solve(DM17.peers, 'peer(eli,Y)'), rows = [['round', 'rule', 'finds', 'by matching'], ['given', '', 'ask_peer(eli)', '']];
    for (const R of run.rounds) { let any = false; for (const J of R.joins) for (const M of J.matches) { rows.push([R.n, DM17.letter(J.rule.n), DM17.plain(Datalog.showRow(J.rule.head.rel, M.row)), J.rule.body.map((g) => DM17.plain(Datalog.showGoal(g, M.env))).join(' ')]); any = true; } if (!any) rows.push([R.n, '', 'nothing', '']); }
    return dmPad(rows, 2).join('\n');
  },
  // two derived goals in one body: an answer leads to the next call
  dm_run_trip: () => {
    const run = Demand.solve(DM17.trip, 'trip(ann,Y)'), show = (a) => DM17.plain(Datalog.showRow(a.rel, a.row)), rows = [['round', 'new calls', 'new answers'], ['given', 'ask_trip(ann)', '']];
    for (const R of run.rounds) { const by = (ask) => R.added.filter((a) => /^ask_/.test(a.rel) === ask).map(show).join(' '); rows.push([R.n, by(true) || (by(false) ? '' : 'none'), by(false) || (by(true) ? '' : 'none')]); }
    return dmPad(rows).join('\n');
  },
  // the two passes for trip(ann,d): copies of the rules, then the calls
  dm_copies: () => { const p = Demand.rewrite(DM17.trip, 'trip(ann,d)'), start = p.facts[0], lines = (rs) => dmPad(rs.map((t) => t.match(/^(.*?) :- (.*)$/).slice(1)).map(([h, b]) => [h, `:- ${b}`])).map((l) => l.replace(/   :-/, ' :-')); return ['first pass: a copy of the rules for each kind of call', ...lines(p.copies.rules.map((x) => Demand.showRule(x))).map((l) => '   ' + l), '', 'second pass: the calls', `   ${Datalog.showRow(start.rel, start.row)}.`, ...lines(p.rules.map((x) => x.text)).map((l) => '   ' + l)].join('\n'); },
  // path(X,d) with the path first: the known argument does not reach the recursive goal
  dm_adorned: () => { const p = Demand.rewrite(DM17.paths('the path first'), 'path(X,d)'), start = p.facts[0]; return [`${Datalog.showRow(start.rel, start.row)}.`, ...dmPad(p.rules.map((r) => r.text.match(/^(.*?) :- (.*)$/).slice(1)).map(([h, b]) => [h, `:- ${b}`])).map((l) => l.replace(/   :-/, ' :-'))].join('\n'); },
  dm_sup: () => { const p = Demand.rewrite(DM17.peers, 'peer(eli,Y)', { supplementary: true }), start = p.facts[0]; return [`${Datalog.showRow(start.rel, start.row)}.`, ...dmPad(p.rules.map((r) => r.text.match(/^(.*?) :- (.*)$/).slice(1)).map(([h, b]) => [h, `:- ${b}`])).map((l) => l.replace(/   :-/, ' :-'))].join('\n'); },
  // the magic facts and the subgoal tables of one query
  dm_tables: () => {
    const [src, q] = DM17.beside['paths, the edge first'], p = Datalog.program(src), run = Demand.solve(p, q), tab = Tabling.solve(`:- table path/2.\n${src}`, q, { answers: 60 }), rel = run.query.rel, rows = [['demand', '', 'tabling', ''], ['call', 'its rows in path_bf', 'table', 'its answers']], start = run.program.facts[0];
    const calls = [start.row[0], ...run.rounds.flatMap((R) => R.added.filter((a) => /^ask_/.test(a.rel)).map((a) => a.row[0]))], list = (xs) => xs.sort().join(' ') || 'none';
    calls.forEach((c, i) => { const t = tab.tables.all[i]; rows.push([`ask_path_bf(${c})`, list([...run.db.get(rel)].filter((r) => r[0] === c).map((r) => r[1])), Tabling.showGoal(t.goal), list(t.rows.map((r) => L.show(r.args[0])))]); });
    return dmPad(rows).join('\n');
  },
  // who needs whom, before and after the rewriting; dashed: a negated goal; red: the circle
  dm_layers: () => {
    const arrows = (p) => { const out = new Map(); for (const r of p.rules) for (const g of r.body) { const k = `${g.rel} ${r.head.rel}`; out.set(k, { from: g.rel, to: r.head.rel, neg: !!g.negated || !!(out.get(k) || {}).neg }); } return [...out.values()]; };
    const before = Strata.program(DM_SHIP), after = Demand.rewrite(DM_SHIP, 'ship(app)', { whole: [] }), S = 11.5, W = (n) => V.cw(n, S) + 16, H = 24, plain = (n) => DM17.plain(n);
    // from the border of one box to the border of the other
    const draw = (p, at, circle) => {
      const edge = (n, [dx, dy], gap) => { const [x, y] = at[n], k = Math.min(Math.abs((W(n) / 2 + gap) / (dx || 1e-9)), Math.abs((H / 2 + gap) / (dy || 1e-9))); return [x + dx * k, y + dy * k]; }; let o = '';
      for (const { from, to, neg } of arrows(p)) { const f = plain(from), t = plain(to); if (p.input.has(from) && !/^ask_/.test(from)) continue; const d = [at[t][0] - at[f][0], at[t][1] - at[f][1]], hot = circle.has(`${f} ${t}`), [x1, y1] = edge(f, d, 0), [x2, y2] = edge(t, d.map((v) => -v), 2); o += V.line(x1, y1, x2, y2, (hot ? 'acc' : 'ink') + (neg ? ' dash' : ''), { arrow: hot ? 'ara' : true, sw: hot ? 1.8 : 1.1 }); }
      for (const [n, [x, y]] of Object.entries(at)) { if (![...p.arity.keys()].some((r) => plain(r) === n)) throw new Error(`no relation ${n}`); o += V.rect(x - W(n) / 2, y - H / 2, W(n), H, 'f-paper ink') + V.code(x, y + 4, n, '', { a: 'middle', size: S }); } return o;
    };
    const A = { ship: [60, 62], tested: [60, 188], stale: [190, 125] }, B = { ask_ship: [330, 62], ship: [634, 62], ask_stale: [330, 188], ask_tested: [414, 125], tested: [536, 125], stale: [634, 188] };
    const circle = new Set(['stale ask_tested', 'ask_tested tested', 'tested stale']); return V.svg(214, V.text(24, 22, 'the program as written', 'b', { size: 12 }) + draw(before, A, new Set()) + V.line(256, 10, 256, 206, 'hair') + V.text(282, 22, 'rewritten for ship(app), with every relation on demand', 'b', { size: 12 }) + draw(after, B, circle));
  },
};
