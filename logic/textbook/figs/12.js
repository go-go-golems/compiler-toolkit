// figs/12.js: the static figures and printed runs of Chapter 12, all from lib/12.js.
const BU_E = 'edge(a,b).\nedge(b,c).\nedge(c,a).\nedge(c,d).\n', BU_ONE = BU_E + 'path(X,Y) :- edge(X,Y).\npath(X,Y) :- path(X,Z), edge(Z,Y).\n';
const BU_ODD = BU_E + 'odd(X,Y) :- edge(X,Y).\nodd(X,Y) :- even(X,Z), edge(Z,Y).\neven(X,Y) :- odd(X,Z), edge(Z,Y).\nboth(X,Y) :- odd(X,Y), even(X,Y).\nloop(X) :- both(X,X).\n';
const bu = (src, o) => globalThis.Datalog.record(src, o), rowText = (r) => r.join(','), facts = (rel, rows) => rows.map((r) => `${rel}(${rowText(r)})`).join(' ');
const bodyText = (J, M) => J.rule.body.map((g) => globalThis.Datalog.showGoal(g, M.env)).join(', ');
module.exports = {
  // four path rows, four edge rows, and the lines between rows that agree on Z
  bu_match: () => {
    const R = bu(BU_ONE).rounds[1], J = R.joins[0], P = R.before.path.delta, E = [...bu(BU_ONE).db.get('edge')]; let o = V.code(24, 20, 'path(X,Z)', 'b') + V.code(230, 20, 'edge(Z,Y)', 'b') + V.code(480, 20, 'path(X,Y)', 'b');
    const cell = (x, y, t, cls) => V.rect(x, y, 46, 22, cls) + V.code(x + 23, y + 15, t, '', { a: 'middle' }), Y = (i) => 48 + i * 30, head = (x, a, b) => V.text(x + 23, 41, a, 'mut', { a: 'middle' }) + V.text(x + 69, 41, b, 'mut', { a: 'middle' });
    o += head(24, 'X', 'Z') + head(230, 'Z', 'Y') + head(480, 'X', 'Y'); P.forEach((r, i) => { o += cell(24, Y(i), r[0], 'f-paper ink') + cell(70, Y(i), r[1], 'f-fill ink'); }); E.forEach((r, i) => { o += cell(230, Y(i), r[0], 'f-fill ink') + cell(276, Y(i), r[1], 'f-paper ink'); });
    J.matches.forEach((M, k) => { const i = P.findIndex((r) => r[0] === M.env.X && r[1] === M.env.Z), j = E.findIndex((r) => r[0] === M.env.Z && r[1] === M.env.Y); o += V.line(118, Y(i) + 11, 228, Y(j) + 11, 'acc', { sw: 1.4 }) + V.line(324, Y(j) + 11, 476, Y(k) + 11, 'ink', { arrow: true }) + cell(480, Y(k), M.row[0], 'f-paper acc') + cell(526, Y(k), M.row[1], 'f-paper acc'); });
    return V.svg(176, o + V.text(590, 62, 'each red line', 'mut') + V.text(590, 76, 'is one rule', 'mut') + V.text(590, 90, 'match', 'mut'));
  },
  bu_naive_run: () => { const r = bu(BU_ONE, { method: 'naive' }), out = ['round   path rows known   rule matches   new rows   rows found again']; let sum = 0; r.rounds.forEach((q) => { const m = q.joins.reduce((a, j) => a + j.matches.length, 0); sum += m; out.push(`${String(q.n).padEnd(8)}${String(q.before.path.old.length).padStart(9)}${String(m).padStart(17)}${String(q.added.length).padStart(13)}${String(m - q.added.length).padStart(16)}`); }); out.push(`total${String(sum).padStart(29)}${String(r.count.facts).padStart(13)}${String(sum - r.count.facts).padStart(16)}`); return out.join('\n'); },
  bu_semi_run: () => {
    const r = bu(BU_ONE), out = []; let sum = 0;
    r.rounds.forEach((q) => { out.push(q.n === 1 ? 'round 1, every rule on everything known' : `round ${q.n}, rule 2 with delta = ${facts('path', q.before.path.delta)}`); q.joins.forEach((J) => { if (!J.matches.length) out.push(`   rule ${J.rule.n}: no path row is known yet, so nothing matches`); J.matches.forEach((M) => { sum++; out.push(`   ${bodyText(J, M).padEnd(27)}gives ${facts('path', [M.row])}   ${M.isNew ? 'new' : 'known already'}`); }); }); out.push(q.added.length ? '' : '   nothing new: stop', ...(q.added.length ? [] : [''])); });
    return out.join('\n') + `${sum} rule matches, ${r.count.facts} path rows`;
  },
  // the build tool, round by round, with the two versions of its second rule
  bu_tool_run: () => {
    const src = 'source(main).\nsource(util).\nsource(data).\nneeds(lib, util, data).\nneeds(app, lib, main).\nneeds(test, main, lib).\nneeds(pack, app, test).\nneeds(release, data, pack).\nbuilt(T) :- source(T).\nbuilt(T) :- needs(T,A,B), built(A), built(B).\n', r = bu(src), out = [];
    r.rounds.forEach((q) => { out.push(q.n === 1 ? 'round 1, both rules on all rows' : `round ${q.n}, delta = ${q.before.built.delta.map(rowText).join(' ')}`); q.joins.forEach((J) => { const tag = q.n === 1 ? `rule ${J.rule.n}` : J.version.join(', '); if (!J.matches.length) out.push(`   ${tag.padEnd(17)}-`); J.matches.forEach((M, i) => out.push(`   ${(i ? '' : tag).padEnd(17)}${bodyText(J, M).padEnd(52)}gives ${rowText(M.row)}`)); }); });
    return [...out, '   nothing new: stop', '', `${r.count.matches} rule matches, ${r.count.facts} targets built`].join('\n');
  },
  // every rule match of both methods: one line per match, one column per round
  bu_pair: () => {
    const N = bu(BU_ONE, { method: 'naive' }), S = bu(BU_ONE), key = (J, M) => `${globalThis.Datalog.showRow('path', M.row)} :- ${bodyText(J, M)}`, all = []; S.rounds.forEach((q) => q.joins.forEach((J) => J.matches.forEach((M) => all.push(key(J, M)))));
    const y0 = 50, H = 15.5; let o = V.label(24, 18, 'instances whose body holds in the end') + V.label(340, 18, 'naive, by round') + V.label(508, 18, 'semi-naive, by round'); const col = (x, r) => x + (r - 1) * 32;
    for (const [run, x] of [[N, 352], [S, 520]]) run.rounds.forEach((q) => { o += V.text(col(x, q.n), 38, q.n, 'mut', { a: 'middle' }); let c = 0; const seen = new Set(); q.joins.forEach((J) => J.matches.forEach((M) => { c++; const i = all.indexOf(key(J, M)), k = M.row.join(); if (M.isNew && !seen.has(k)) seen.add(k); o += V.rect(col(x, q.n) - 11, y0 + i * H - 1, 22, H - 3, M.isNew ? 'f-acc' : 'f-mut'); })); o += V.text(col(x, q.n), y0 + 16 * H + 16, c, 'b', { a: 'middle', size: 12 }); });
    all.forEach((t, i) => { o += V.code(24, y0 + i * H + 9, t, '', { size: 10.5 }) + V.line(24, y0 + i * H + 12.5, 660, y0 + i * H + 12.5, 'hair'); });
    const y = y0 + 16 * H + 16; return V.svg(y + 26, o + V.text(24, y, 'rule matches', 'b', { size: 12 }) + V.text(466, y, `= ${N.count.matches}`, 'b', { size: 12 }) + V.text(634, y, `= ${S.count.matches}`, 'acc b', { size: 12 }) + V.rect(24, y + 11, 14, 9, 'f-acc') + V.text(44, y + 19, 'finds a new row', 'mut') + V.rect(140, y + 11, 14, 9, 'f-mut') + V.text(160, y + 19, 'finds a row that is known already', 'mut'));
  },
  // where the rows of path are kept in each round
  bu_parts: () => {
    const r = bu(BU_ONE), X = [96, 316, 450], W = [196, 110, 110]; let o = V.label(X[0], 18, 'old') + V.label(X[1], 18, 'delta') + V.label(X[2], 18, 'next'); const cells = (x, y, rows, n, cls) => rows.map((q, i) => V.code(x + 8 + (i % n) * 31, y + 15 + Math.floor(i / n) * 15, rowText(q), cls, { size: 11 })).join('');
    r.rounds.forEach((q, i) => { const y = 28 + i * 58, b = q.before.path, nx = q.added.map((a) => a.row); o += V.text(24, y + 21, `round ${q.n}`, 'b', { size: 12 }) + V.rect(X[0], y, W[0], 36, 'f-fill hair') + V.rect(X[1], y, W[1], 36, 'f-paper acc', { sw: 1.4 }) + V.rect(X[2], y, W[2], 36, 'f-paper ink') + cells(X[0], y, b.old, 6, '') + cells(X[1], y, b.delta, 3, 'b') + cells(X[2], y, nx, 3, '');
      if (i < r.rounds.length - 1) o += V.path(`M${X[2] + 30},${y + 36} V${y + 47} H${X[1] + 55} V${y + 57}`, 'acc', { arrow: 'ara', sw: 1.2 }) + V.path(`M${X[1] + 25},${y + 36} V${y + 47} H${X[0] + 98} V${y + 57}`, 'ink', { arrow: true, sw: 1.2 }); });
    return V.svg(28 + 3 * 58 + 44, o + V.text(580, 46, 'next becomes', 'acc') + V.text(580, 60, 'delta, and', 'acc') + V.text(580, 78, 'delta is added') + V.text(580, 92, 'to old'));
  },
  bu_layers_run: () => {
    const r = bu(BU_ODD), out = []; r.rounds.forEach((q) => { if (q.first) out.push(`component ${q.rels.join(', ')}`); const m = q.joins.reduce((a, j) => a + j.matches.length, 0), by = q.rels.map((rel) => [rel, q.added.filter((a) => a.rel === rel)]).filter(([, l]) => l.length).map(([rel, l]) => facts(rel, l.map((a) => a.row))).join(' '), t = by.length > 62 ? `${q.added.length} rows` : by || 'nothing'; out.push(`   round ${String(q.n).padEnd(3)}${String(q.joins.length).padStart(2)} join${q.joins.length > 1 ? 's' : ' '} ${String(m).padStart(3)} matches   new: ${t}`); });
    return [...out, `in all: ${r.count.joins} joins, ${r.count.matches} rule matches, ${r.count.facts} rows`].join('\n');
  },
};
