// figs/15.js: the static figures and printed runs of Chapter 15, all from lib/15.js.
const NG = globalThis.Strata, DG = globalThis.Datalog, ngEdges = (es) => es.map((e) => `edge(${e[0]},${e[1]}).`).join('\n') + '\n';
const NG_APART = ngEdges(['ab', 'bc', 'ca', 'cd']) + 'node(a).\nnode(b).\nnode(c).\nnode(d).\npath(X,Y) :- edge(X,Y).\npath(X,Y) :- path(X,Z), edge(Z,Y).\napart(X,Y) :- node(X), node(Y), \\+ path(X,Y).\n';
const NG_LINKS = 'link(a,b,1).\nlink(b,c,2).\nlink(c,a,1).\nlink(c,d,1).\nlink(a,c,5).\n', NG_WIN = 'win(X) :- edge(X,Y), \\+ win(Y).\n';
const ngPairs = (rows) => rows.map((r) => r.join('')).join(' '), ngWins = (db) => [...db.get('win')].map((r) => r[0]).sort();
module.exports = {
  // the same three rules in two orders
  ng_orders: () => {
    const one = NG.record(NG_APART, { components: DG.oneLoop }), two = NG.record(NG_APART), wrong = (db) => [...db.get('apart')].filter((r) => db.get('path').has(r)).length;
    const lines = (run) => run.rounds.map((q) => { const by = (rel) => q.added.filter((a) => a.rel === rel).map((a) => a.row), p = by('path'), a = by('apart'); return `   round ${q.n}   path: ${(ngPairs(p) || (q.rels.includes('path') ? '-' : 'finished')).padEnd(14)}${q.rels.includes('apart') ? `apart: ${a.length > 8 ? `all ${a.length} pairs` : ngPairs(a) || '-'}` : ''}`.trimEnd(); });
    return ['all rules together', ...lines(one), `   result: ${one.db.get('apart').size} rows for apart, ${wrong(one.db)} of them wrong`, '', 'path first, then apart', ...lines(two), `   result: ${two.db.get('apart').size} rows for apart, ${wrong(two.db) || 'none'} of them wrong`].join('\n');
  },
  // the two bounds on two boards: one is decided completely, the other keeps two positions open
  ng_bounds: () => {
    let o = '';
    [['the running graph', ['ab', 'bc', 'ca', 'cd'], 24], ['with a way back from b to a', ['ab', 'ba', 'bc', 'cd'], 360]].forEach(([title, es, x]) => {
      const w = NG.wellFounded(NG.program(ngEdges(es) + NG_WIN)); o += V.text(x, 18, title, 'b', { size: 12 }) + V.code(x, 36, es.map((e) => `${e[0]}→${e[1]}`).join('  '), 'mut', { size: 11 }); const C = 52, X0 = x + 84;
      'abcd'.split('').forEach((c, j) => { o += V.code(X0 + j * C + C / 2, 60, c, '', { a: 'middle' }); }); const steps = w.steps.slice(0, 4);     // left: step 4 equals step 3; right: step 4 equals step 2
      steps.forEach((s, i) => { const y = 68 + i * 30, got = ngWins(s.gives); o += V.text(x, y + 14, `${i + 1}. ${s.kind}`, '', { size: 12 }) + 'abcd'.split('').map((c, j) => V.rect(X0 + j * C, y, C, 20, got.includes(c) ? (s.kind === 'sure' ? 'f-ink ink' : 'f-fill2 ink') : 'f-paper ink')).join(''); });
      const y = 68 + 4 * 30 + 8; o += V.line(x, y - 10, X0 + 4 * C, y - 10, 'hair') + V.text(x, y + 12, 'result', 'b', { size: 12 }); 'abcd'.split('').forEach((c, j) => { const st = NG.status(w, 'win', [c]); o += V.text(X0 + j * C + C / 2, y + 12, st, st === 'undefined' ? 'acc b' : '', { a: 'middle', size: 10 }); });
    });
    return V.svg(216, o);
  },
  // from the rule to the clauses a solver works on
  ng_ground: () => {
    const p = NG.program(ngEdges(['ab', 'ba', 'bc', 'cd']) + NG_WIN), g = NG.ground(p), s = NG.simplify(g, NG.wellFounded(p));
    return ['the rule', '   ' + p.rules[0].text, '', `its instances whose edge exists: ${g.length} of 16`, ...g.map((c) => '   ' + NG.showClause(c)), '', 'with everything left out that is decided already', ...s.map((c) => '   ' + NG.showClause(c))].join('\n');
  },
  // every length as a row of its own: the rounds never end
  ng_lengths: () => {
    const p = NG.program(NG_LINKS + 'len(a,0).\nlen(Y,C+W) :- len(X,C), link(X,Y,W).\n'), out = []; let run; try { NG.record(p, { max: 60 }); } catch (e) { if (!(e instanceof DG.Problem)) throw e; }
    const db = new Map([['len', [['a', 0]]], ['link', p.facts.filter((f) => f.rel === 'link').map((f) => f.row)]]); let delta = db.get('len'), all = 1;
    for (let n = 1; n <= 6; n++) { const got = NG.consequences(p.rules[0], new Map([['len', delta], ['link', db.get('link')]])), known = new Set(db.get('len').map(String)), fresh = [...new Map(got.filter((r) => !known.has(String(r))).map((r) => [String(r), r])).values()]; db.get('len').push(...fresh); delta = fresh; all += fresh.length; out.push(`   round ${n}   new: ${fresh.map((r) => `${r[0]} ${r[1]}`).join(', ').padEnd(36)}rows: ${all}`); }
    return ['start     len(a,0)', ...out, '   and so on, without end'].join('\n');
  },
  // the merging column, round by round, with every rule match
  ng_dist_run: () => {
    const r = NG.record(NG_LINKS + 'dist(a,0).\ndist(Y,min(C+W)) :- dist(X,C), link(X,Y,W).\n'), out = [];
    r.rounds.forEach((q, i) => {
      const d = i ? q.before.dist.delta : q.before.dist.old, best = new Map(q.before.dist.old.concat(q.before.dist.delta).map((x) => x)); out.push(`round ${q.n}, ${i ? 'delta' : 'known'} = ${d.map((x) => `${x[0]} ${x[1]}`).join(', ')}`);
      for (const J of q.joins) for (const M of J.matches) { const was = best.get(M.row[0]), better = was === undefined || M.row[1] < was; out.push(`   ${`dist(${M.env.X},${M.env.C}), link(${M.env.X},${M.env.Y},${M.env.W})`.padEnd(26)}gives ${M.row[0]} ${M.row[1]}   ${was === undefined ? 'new' : better ? `better than ${was}` : `no better than ${was}`}`); if (better) best.set(M.row[0], M.row[1]); }
      if (!q.joins.some((J) => J.matches.length)) out.push('   no link leaves d: stop');
    });
    return [...out, '', `result: ${[...r.db.get('dist')].sort().map((x) => `${x[0]} ${x[1]}`).join(', ')}, after ${r.count.matches} rule matches`].join('\n');
  },
  // the three parts of dist for the key c, with the best value they share: the loop of Datalog.seminaive, one step at a time
  ng_parts: () => {
    const p = NG.program(NG_LINKS + 'dist(a,0).\ndist(Y,min(C+W)) :- dist(X,C), link(X,Y,W).\n'), use = { ...DG.standard, ...NG.seams(p) }, db = new Map([...DG.load(p, use.relation)].map(([k, v]) => [k, new DG.Growing(v)])), g = db.get('dist'), of = (part) => ([...part].find((r) => r[0] === 'c') || ['', ''])[1], out = ['                     best   old   delta   next'];
    const note = (t) => out.push(`${t.padEnd(21)}${String(g.old.best.get('["c"]') ?? '').padStart(3)}${String(of(g.old)).padStart(6)}${String(of(g.delta)).padStart(7)}${String(of(g.next)).padStart(7)}`.trimEnd()), rule = p.rules[0];
    for (let n = 1; ; n++) { if (n > 1) note(`start of round ${n}`); if (n === 1) DG.fire(rule, ['all', 'all'], db, use); else for (const v of use.versions(rule, ['dist'])) DG.fire(rule, v, db, use); if (n < 3) note(`end of round ${n}`); if (!DG.advance(['dist'], db)) break; }
    return out.join('\n');
  },
  // three orders, each with one merge
  ng_orderpics: () => {
    let o = ''; const box = (x, y, t, on) => { const w = V.cw(t, 11) + 12; return V.rect(x - w / 2, y - 12, w, 20, on ? 'f-paper acc' : 'f-paper ink', { sw: on ? 1.8 : 1 }) + V.code(x, y + 2, t, on ? 'acc b' : '', { a: 'middle', size: 11 }); }, ln = (a, b) => V.line(a[0], a[1] - 12, b[0], b[1] + 8, 'mut');
    o += V.text(90, 18, 'lengths, merged by min', 'b', { a: 'middle', size: 12 }); ['1', '2', '3', '4', '5'].forEach((t, i) => { if (i < 4) o += ln([90, 84 + i * 42], [90, 42 + i * 42]); }); ['1', '2', '3', '4', '5'].forEach((t, i) => { o += box(90, 42 + i * 42, t, t === '3'); });
    const at = { '{}': [330, 210], '{a}': [250, 154], '{b}': [330, 154], '{c}': [410, 154], '{a,b}': [250, 98], '{a,c}': [330, 98], '{b,c}': [410, 98], '{a,b,c}': [330, 42] }, names = Object.keys(at), items = (s) => s.slice(1, -1).split(',').filter(Boolean);
    o += V.text(330, 18, 'sets, merged by union', 'b', { a: 'middle', size: 12 }); for (const s of names) for (const t of names) if (items(t).length === items(s).length + 1 && items(s).every((q) => items(t).includes(q))) o += ln(at[s], at[t]); for (const s of names) o += box(...at[s], s, s === '{a,b}');
    o += V.text(570, 18, 'one number, or many', 'b', { a: 'middle', size: 12 }); [0, 1, 2, 3].forEach((i) => { o += ln([498 + i * 48, 154], [570, 60]) + box(498 + i * 48, 154, String(i + 1)); }); o += box(570, 60, 'many', true);
    o += V.text(90, 238, '3 and 5 merge to 3', 'mut', { a: 'middle' }) + V.text(330, 238, '{a} and {b} merge to {a,b}', 'mut', { a: 'middle' }) + V.text(570, 238, '1 and 2 merge to many', 'mut', { a: 'middle' });
    return V.svg(250, o);
  },
  // heights and an explanation
  ng_why: () => { const h = NG.heights(ngEdges(['ab', 'bc', 'ca', 'cd']) + 'path(X,Y) :- edge(X,Y).\npath(X,Y) :- path(X,Z), edge(Z,Y).\n'); return NG.explainText(NG.explain(h, 'path', ['a', 'd'])); },
};
