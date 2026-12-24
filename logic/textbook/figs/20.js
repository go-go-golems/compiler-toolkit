// figs/20.js: the static figures and printed runs of Chapter 20, computed by lib/20.js. EQ20 comes from sketches/20.js.
const E20 = () => ({ E: Equal, X: EQ20 }), pad20 = (s, n) => String(s).padEnd(n);
// Every match of a run that changes the store: [{ n, matches, news: [{ rule, at, adds, unites }] }], and the names of the classes at that moment
const replay = (term, rules) => {
  const { E } = E20(), p = E.program(rules), store = E.start(p), root = store.add(L.parseTerm(term).term), rounds = [], first = [...store.nodes()].map((n) => `${E.showNode(n)} = ${n.id}`), sh = (x) => E.show(E.asTerm(x)); store.asked = new Map();
  for (let n = 1; n < 20; n++) {
    const parts = store.parts(), found = p.rules.flatMap((r) => [...E.matches(r, store, parts, E.standard)].map((env) => [r, env])), news = [];
    for (const [r, env] of found) {
      const was = new Set([...store.nodes()].map((q) => `${E.showNode(q)} = ${sh(q.id)}`)), at = r.head.left.name === undefined ? '' : env[r.head.left.name]; store.log = []; E.act(r.head, env, store);
      const adds = [...store.nodes()].map((q) => `${E.showNode(q)} = ${sh(q.id)}`).filter((t) => !was.has(t)), unites = store.log.filter((e) => e.unite).map((e) => { const [a, b] = e.unite.map(sh); return e.stays === e.unite[0] ? `${b} is ${a}` : `${a} is ${b}`; }); store.log = null; if (adds.length || unites.length) news.push({ rule: r, at: sh(at), adds, unites });
    }
    E.rebuild(store); rounds.push({ n, matches: found.length, news }); if (!store.changed) break;
  }
  return { first, rounds, store, root };
};
module.exports = {
  replay20: replay,
  eq_terms: () => {                                                     // a term as a tree and as rows
    const { E } = E20(), st = new E.Store(); st.add(L.parseTerm('(a*2)/2').term); const rows = [...st.nodes()], t = V.termTree(L.parseTerm('(a*2)/2').term, L, { x: 60, y: 50, gapY: 46, gapX: 26 }); let o = V.label(24, 18, 'the term') + V.code(86, 18, '(a*2)/2', 'b') + t.svg;
    const [top, star] = [t.nodes[0], t.nodes.find((n) => n.d.name === '*')]; o += V.code(top.x + 18, top.y + 1, '#2', 'acc b') + V.code(star.x - 34, star.y + 1, '#1', 'acc b');
    const box = (x, y, head, cols) => { let s = V.label(x, y, 'table of the function') + V.code(x + 146, y, head, 'b', { size: 13 }); cols.forEach((c, i) => { const last = i === cols.length - 1, cx = x + i * 58 + (last ? 14 : 0); s += V.rect(cx, y + 26, 52, 22, last ? 'f-paper acc' : 'f-paper ink', { sw: last ? 1.6 : 1 }) + V.code(cx + 26, y + 41, c, last ? 'acc b' : '', { a: 'middle' }) + V.text(cx + 26, y + 20, last ? 'class' : ['first', 'second'][i], 'mut', { a: 'middle', size: 10 }); }); return s; };
    const of = (n) => [...n.args.map((x) => E.show(E.asTerm(x))), n.id]; o += box(250, 18, '*', of(rows[0])) + box(250, 92, '/', of(rows[1])) + V.label(470, 18, 'written as equations') + rows.map((n, i) => V.code(470, 59 + i * 74, `${E.showNode(n)} = ${n.id}`, 'b', { size: 14 })).join(''); return V.svg(156, o);
  },
  eq_closure_run: () => {                                               // f(f(f(a))) = a and f(f(f(f(f(a))))) = a, pass by pass
    const { E } = E20(), st = new E.Store(), T = (n) => { let t = L.con('a'); while (n--) t = L.cmp('f', t); return t; }, five = st.add(T(5)), three = st.add(T(3)), sh = (x) => E.show(E.asTerm(x)), row = (r) => `f(${sh(r[0])}) = ${sh(r[1])}`, out = ['rows at the start:  ' + [...st.tables.get('f').rows.values()].map(row).join('   ')]; st.log = [];
    st.unite('a', three); st.unite('a', five); out.push(`united:             ${sh(three)} with a, ${sh(five)} with a`); st.log = []; E.rebuild(st); let n = 0, line = null;
    const lines = []; for (const e of st.log) { if (e.pass) { n++; line = null; lines.push({ n, text: [] }); } else if (e.row) lines[lines.length - 1].text.push(line = { t: `${pad20(row(e.row), 12)} becomes  ${row(e.now)}` }); else if (e.unite) line.t = `${pad20(line.t, 34)}  conflict: ${e.unite.map(sh).join(' = ')}`; }
    for (const l of lines) l.text.length ? l.text.forEach((t, i) => out.push(pad20(i ? '' : `pass ${l.n}`, 8) + t.t)) : out.push(`pass ${l.n}  every row is up to date`); out.push('', 'rows at the end:    ' + [...st.tables.get('f').rows.values()].map(row).join('   ')); return out.join('\n');
  },
  eq_order_run: () => {                                                 // two orders of the same four rules
    const { E, X } = E20(), rules = E.program(X.four).rules, t = '((a*2)/2)+((b*2)/c)', run = (o) => E.replaceAll(o.map((n) => rules[n - 1]), L.parseTerm(t).term).steps.map((s) => ({ t: E.show(s.term), r: s.rule || '', c: E.costOf(s.term) })), A = run([1, 2, 3, 4]), B = run([2, 1, 3, 4]), f = (s) => s ? pad20(s.t, 25) + pad20(s.r, 6) + String(s.c).padStart(4) : ' '.repeat(35);
    return [pad20('order 1, 2, 3, 4', 25) + 'rule  cost     ' + pad20('order 2, 1, 3, 4', 25) + 'rule  cost', ...Array.from({ length: Math.max(A.length, B.length) }, (_, i) => (f(A[i]) + '     ' + f(B[i])).trimEnd())].join('\n');
  },
  eq_graph: () => {                                                     // the e-graph of the same term when no rule adds anything
    const { E, X } = E20(), r = E.simplify('((a*2)/2)+((b*2)/c)', X.four), d = X.draw(r.store.graph(), { root: r.root, best: r.best }); return V.svg(d.h, d.svg, d.w);
  },
  eq_sat_run: () => {                                                   // the rounds for (a*2)/2
    const { X } = E20(), r = replay('(a*2)/2', X.four), out = ['start    ' + r.first.join(',  ')];
    for (const q of r.rounds) { if (!q.news.length) { out.push(`round ${q.n}  nothing new`); continue; } q.news.forEach((w, i) => out.push(pad20(i ? '' : `round ${q.n}`, 9) + pad20(`rule ${w.rule.n} at ${w.at}`, 14) + [...(w.adds.length ? [`adds ${w.adds.join(', ')}`] : []), ...w.unites.map((u) => `now ${u}`)].join('; '))); } return out.join('\n');
  },
};
