// figs/13.js: the static figures and printed runs of Chapter 13, all computed by lib/13.js.
const J = globalThis.Joins, D = globalThis.Datalog, K = globalThis.J13, pad = (s, n) => String(s).padEnd(n), lpad = (s, n) => String(s).padStart(n);
const site = () => K.load(K.facts('link', K.site) + 'new(c).\n' + K.near), ring = (e) => K.load(K.facts('link', e) + K.ring);
module.exports = {
  // the site: h in the middle, five pages around it
  jn_site: () => {
    const at = { h: [330, 100], a: [178, 44], b: [330, 20], c: [482, 44], d: [442, 172], e: [218, 172] }; let o = '';
    for (const [a, b] of K.site) { const [ax, ay] = at[a], [bx, by] = at[b], d = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / d, uy = (by - ay) / d, off = a === 'h' || b === 'h' ? 4 : 0; o += V.line(ax + ux * 13 - uy * off, ay + uy * 13 + ux * off, bx - ux * 14 - uy * off, by - uy * 14 + ux * off, off ? 'ink' : 'acc', { arrow: off ? true : 'ara', sw: off ? 1.1 : 1.6 }); }
    for (const [c, [x, y]] of Object.entries(at)) o += V.circle(x, y, 12, c === 'c' ? 'f-sel ink' : 'f-paper ink', { sw: c === 'h' ? 2 : 1.2 }) + V.text(x, y + 4, c, 'b', { a: 'middle', size: 12 });
    return V.svg(196, o + V.text(at.c[0] + 20, at.c[1] + 4, 'the new page') + V.text(330, 162, 'the home page', '', { a: 'middle' }));
  },
  jn_index_run: () => {
    const m = site(), r = J.recordIndexJoin([2, 1, 0].map((i) => m.body[i]), [2, 1, 0].map((i) => m.sources[i])), b = [2, 1, 0].map((i) => m.body[i]), out = [pad('goal, with its values', 24) + pad('lookup', 30) + 'rows handed out']; let cur = null; const rows = [];
    for (const e of r.events) { if (e.kind !== 'row') { cur = { e, rows: [] }; rows.push(cur); } else [...rows].reverse().find((q) => q.e.i === e.i).rows.push(e.row); }
    for (const q of rows) out.push(pad(D.showGoal(b[q.e.i], q.e.env), 24) + pad(q.e.kind === 'scan' ? 'none: go through all rows' : `second column = ${q.e.values[0]}`, 30) + q.rows.map((x) => `(${x.join(',')})`).join(' '));
    return [...out, '', `${r.lookups} lookups + ${r.tests} row tests = work ${r.work}, for ${r.matches.length} rule matches; ${r.filed} rows filed`].join('\n');
  },
  jn_explain: () => { const m = site(), d = K.planCase('a version with a delta'); return ['near(X,Z) :- link(X,Y), link(Y,Z), new(Z).', '', J.explainText(m.body, m.sources), '', '', 'path(X,Y) :- path(X,Z), path(Z,Y).    the version old, delta, with 60 old rows and 6 in the delta', '', J.explainText(d.m.body, d.m.sources)].join('\n'); },
  // partial matches of every pairwise plan, the bound and the matches, over the number of pages
  jn_growth: () => {
    const rows = [5, 10, 15, 20, 25, 30, 35, 40].map((n) => { const m = ring(K.hub(n)), x = J.explain(m.body, m.sources, [0, 1, 2]), N = K.hub(n).length; return { n, N, pairs: x.steps[1].fits, bound: N ** 1.5, matches: x.matches }; });
    let o = V.plot({ x: 60, y: 26, w: 250, h: 160, xmin: 5, xmax: 40, ymin: 0, ymax: 1700, xticks: [5, 10, 20, 30, 40], yticks: [500, 1000, 1500], xlab: 'n, pages besides h', ylab: '', labels: false, series: [{ name: '', pts: rows.map((q) => [q.n, q.pairs]), cls: 'ink' }, { name: '', pts: rows.map((q) => [q.n, q.bound]), cls: 'mut', dash: true }, { name: '', pts: rows.map((q) => [q.n, q.matches]), cls: 'acc' }] });
    o += V.text(318, 34, 'partial matches') + V.text(318, 48, 'after two goals') + V.text(318, 98, 'N · √N', 'mut') + V.text(318, 184, 'matches', 'acc');
    o += V.text(440, 26, 'n', 'mut', { size: 10.5 }) + ['links N', 'partial', 'N · √N', 'matches'].map((t, i) => V.text(500 + i * 52, 26, t, 'mut', { a: 'end', size: 10.5 })).join(''); rows.filter((q) => [5, 10, 20, 40].includes(q.n)).forEach((q, i) => { const y = 50 + i * 26; o += V.text(440, y, q.n, 'b', { size: 12 }) + [q.N, q.pairs, Math.floor(q.bound), q.matches].map((v, j) => V.text(500 + j * 52, y, v.toLocaleString('en-US'), j === 3 ? 'acc b' : j === 1 ? 'b' : '', { a: 'end', size: 12 })).join('') + V.line(436, y + 9, 662, y + 9, 'hair'); });
    return V.svg(222, o);
  },
  jn_leap_run: () => {
    const lists = [[1, 3, 4, 7, 10, 13], [3, 5, 8, 10, 11], [2, 3, 6, 9, 10, 12]], names = 'ABC', r = J.recordLeapfrog(lists), out = lists.map((l, i) => `${names[i]}:  ${l.join('  ')}`); out.push('', pad('move', 26) + 'A stands on   B stands on   C stands on'); const pos = lists.map(() => 0), line = (t) => pad(t, 26) + lists.map((l, i) => pad(lpad(l[pos[i]] ?? 'the end', 6), 14)).join('').trimEnd(); out.push(line('at the start'));
    for (const e of r.events) { if (e.kind === 'agree') { out.push(`   all on ${e.value}: common to the three lists`); continue; } pos[e.list] = e.at[e.list]; out.push(line(`${names[e.list]} ${e.kind === 'seek' ? `seeks ${e.to}` : 'goes to its next key'}`)); }
    return [...out, '', `common keys: ${r.common.join(', ')}; ${r.moves} moves`].join('\n');
  },
  // the step for Z of the method by hand: one line for each X and Y, with the values that each method goes through
  jn_var_run: () => {
    const m = ring(K.site), from = (x) => K.site.filter((e) => e[0] === x).map((e) => e[1]).sort(), to = (x) => K.site.filter((e) => e[1] === x).map((e) => e[0]).sort(), all = [...'abcdeh'], out = [' X   Y   links from Y   links to X     in both   gone through   pairwise plan']; let sum = [0, 0], n = 0;
    for (const x of all) for (const y of from(x).filter((q) => from(q).length)) { const A = from(y), B = to(x), Z = A.filter((q) => B.includes(q)); n += Z.length; sum[0] += Math.min(A.length, B.length); sum[1] += A.length; out.push(` ${x}   ${y}   ${pad(A.join(' '), 15)}${pad(B.join(' '), 15)}${pad(Z.join(' ') || 'none', 10)}${lpad(Math.min(A.length, B.length), 7)}${lpad(A.length, 16)}`); }
    if (n !== [...J.triejoin(m.body, m.sources)].length) throw new Error('the table misses a match'); return [...out, '', ` ${n} matches${' '.repeat(39)}${lpad(sum[0], 7)}${lpad(sum[1], 16)}`].join('\n');
  },
  // the triejoin until X leaves its first value: the path to the key of each iterator after every move
  jn_tri_run: () => {
    const m = ring(K.site), r = J.recordTriejoin(m.body, m.sources, ['X', 'Y', 'Z']), rows = r.tries.map((t) => t.trie.rows), W = 15, out = [pad('move', 30) + m.body.map((g) => pad(D.showGoal(g), W)).join('').trimEnd()], first = r.events.find((e) => e.kind === 'agree').value; let moves = 0, open = [];
    const spot = (e, t) => e.at[t].map((l, d) => l.at === l.end ? 'end' : rows[t][l.at][d]).join(' ') || '-', line = (t, e) => out.push((pad(t, 30) + m.body.map((_, i) => pad(spot(e, i), W)).join('')).trimEnd()), g = (t) => `goal ${t + 1}`;
    for (let i = 1; i < r.events.length; i++) {
      const e = r.events[i], n = r.events[i + 1]; if (e.kind === 'found') continue; if (e.kind === 'agree') { const v = r.order[Math.max(...e.at.map((l, t) => l.length ? r.order.indexOf(r.tries[t].vars[l.length - 1]) : 0))]; if (v === 'X' && e.value !== first) break; out.push(`   ${v} = ${e.value}${n.kind === 'found' ? `, a match: ${D.showGoal(m.rule.head, n.found)}` : ''}`); continue; }
      moves++; if (e.kind === 'open') { open.push(e.trie); if (open.length === 2) { line(`goals ${open.map((t) => t + 1).join(' and ')} open`, e); open = []; } continue; }
      const alone = e.kind === 'seek' ? `${g(e.trie)} seeks ${e.to}` : `${g(e.trie)} goes on`; line(alone, e); if (e.kind === 'next' && r.tries[e.trie].vars[e.at[e.trie].length - 1] === 'X') break;
    }
    return [...out, '', `${moves} moves so far; the whole run takes ${r.lookups} and finds ${r.matches.length} matches`].join('\n');
  },
};
