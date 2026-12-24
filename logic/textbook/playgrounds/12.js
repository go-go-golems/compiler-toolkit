// The Datalog bench: a program, its rounds and deltas, its rule versions, its components, and three evaluators side by side.
Book.playground('datalog', {
  ch: 12, title: 'Datalog bench', short: 'Datalog',
  examples: {
    'paths': { t: 'Look at the rounds. Then add `edge(d,a)` and predict how many path rows there will be.', p: 'edge(a,b).\nedge(b,c).\nedge(c,a).\nedge(c,d).\n\npath(X,Y) :- edge(X,Y).\npath(X,Y) :- path(X,Z), edge(Z,Y).\n' },
    'paths, two path goals': { t: 'Open Rules. Which of the two versions of rule 2 finds the new rows, and what does the other one find?', p: 'edge(a,b).\nedge(b,c).\nedge(c,a).\nedge(c,d).\n\npath(X,Y) :- edge(X,Y).\npath(X,Y) :- path(X,Z), path(Z,Y).\n' },
    'what can be built': { t: 'Delete `source(util)`. Which targets are lost? Then add a target that needs `release` and `main`: in which round is it built, and by which version?', p: 'source(main).\nsource(util).\nsource(data).\nneeds(lib, util, data).\nneeds(app, lib, main).\nneeds(test, main, lib).\nneeds(pack, app, test).\nneeds(release, data, pack).\n\nbuilt(T) :- source(T).\nbuilt(T) :- needs(T,A,B), built(A), built(B).\n' },
    'odd and even': { t: 'Open Graph, then Compare. Which count changes when all relations are put into one group, and which does not?', p: 'edge(a,b).\nedge(b,c).\nedge(c,a).\nedge(c,d).\n\nodd(X,Y)  :- edge(X,Y).\nodd(X,Y)  :- even(X,Z), edge(Z,Y).\neven(X,Y) :- odd(X,Z), edge(Z,Y).\nboth(X,Y) :- odd(X,Y), even(X,Y).\nloop(X)   :- both(X,X).\n' },
    'same generation': { t: 'Two people are of the same generation if their parents are. The recursive goal stands in the middle. Who is of fay\'s generation?', p: '% child, parent\nparent(ben,ada).\nparent(cora,ada).\nparent(dov,ben).\nparent(eli,cora).\nparent(fay,cora).\nparent(gus,eli).\nparent(hal,dov).\n\nperson(X) :- parent(X,Y).\nperson(Y) :- parent(X,Y).\nsame(X,X) :- person(X).\nsame(X,Y) :- parent(X,P), same(P,Q), parent(Y,Q).\n' },
    'what variables point to': { t: 'A small program analysis: which object can each variable refer to? `points` and `holds` need each other. Add `assign(x,y)` and see what follows.', p: '% p = new box;  x = new cell;  q = p;  p.f = x;  y = q.f;\nnew(p, box).\nnew(x, cell).\nassign(q, p).\nstore(p, x).\nload(y, q).\n\npoints(V,O) :- new(V,O).\npoints(V,O) :- assign(V,W), points(W,O).\npoints(V,O) :- load(V,P), points(P,A), holds(A,O).\nholds(A,O)  :- store(P,W), points(P,A), points(W,O).\nalias(V,W)  :- points(V,O), points(W,O).\n' },
    'a long chain': { t: 'Open Compare. Then replace `edge(Z,Y)` in the last rule by `path(Z,Y)`: fewer rounds, but what happens to the rule matches?', p: Array.from({ length: 23 }, (_, i) => `edge(n${i},n${i + 1}).`).reduce((a, e, i) => a + e + (i % 3 === 2 ? '\n' : ' '), '') + '\n\npath(X,Y) :- edge(X,Y).\npath(X,Y) :- path(X,Z), edge(Z,Y).\n' },
    empty: { t: 'Your own program. Every argument is a constant or a variable, every head variable must occur in the body, and every clause ends with a full stop.', p: '' },
  },
  goals: [
    { t: 'In the example *paths*, define `ring(X)`: X lies on a cycle.', run: ({ rows }) => rows('ring') === 'a b c' && rows('edge') === 'a,b b,c c,a c,d' },
    { t: 'Write a program with a component of at least two relations, none of which is empty at the end.', run: ({ p, run }) => Datalog.components(p).some((c) => c.rels.length > 1 && c.rels.every((r) => run.db.get(r).size)) },
    { t: 'Write a program for which naive evaluation makes at least ten times as many rule matches as semi-naive evaluation.', run: ({ run, naive }) => run.count.matches > 0 && naive().count.matches >= 10 * run.count.matches },
    { t: 'In a program of at most five clauses, let a version that takes old rows find a new row.', run: ({ p, run }) => p.rules.length + p.facts.length <= 5 && run.rounds.some((r) => r.joins.some((j) => j.version.includes('old') && j.matches.some((m) => m.isNew))) },
    { t: 'In the example *a long chain*, change the rules so that `path` has the same 276 rows after at most 7 rounds.', run: ({ run }) => run.db.get('path')?.size === 276 && run.db.get('edge')?.size === 23 && run.count.rounds <= 7 },
  ],
  mount(root) {
    const { el, editor, debounce, seg, store, svg, mini } = UI, D = Datalog, ex = this.examples, goals = this.goals, won = new Set(store.get('datalog-goals') || []), it = (s) => mini(s).replace(/\*([^*]+)\*/g, '<i>$1</i>'), num = (n) => n.toLocaleString('en-US');
    let view = 'Rounds', run = null, method = 'semi-naive'; const LIM = { max: 30000, maxTests: 1500000 }, shipped = new Set(Object.values(ex).map((e) => e.p.trim()));
    const msg = el('div', { class: 'msg', role: 'status' }), res = el('div', { class: 'res' }), hint = el('div', { class: 'try' }), ed = editor('', { change: debounce(() => go(), 250) });
    const sel = el('select', { class: 'field', id: 'dl-ex', on: { change: (e) => load({ ex: e.target.value }) } }, Object.keys(ex).map((k) => el('option', {}, k)));
    const how = el('select', { class: 'field', id: 'dl-how', on: { change: (e) => { method = e.target.value; go(); } } }, ['semi-naive', 'semi-naive, one group', 'naive'].map((k) => el('option', {}, k))), tabs = seg(['Rounds', 'Rules', 'Graph', 'Compare', 'Goals'], view, (v) => { view = v; paint(); });
    root.append(el('div', { class: 'row' }, el('label', { for: 'dl-ex' }, 'Example'), el('span', { class: 'grow' }, sel)), hint, ed.box, el('div', { class: 'row' }, el('label', { for: 'dl-how' }, 'Evaluation'), el('span', { class: 'grow' }, how)), msg, el('div', { class: 'row' }, tabs), res);
    const options = (m) => ({ ...LIM, ...(m === 'naive' ? { method: 'naive' } : m === 'semi-naive' ? {} : { components: D.oneLoop }) });
    function load({ ex: name }) { const k = ex[name] ? name : 'paths'; sel.value = k; ed.value = ex[k].p; hint.innerHTML = '<b>Try it.</b> ' + it(ex[k].t); go(); }
    function go() {
      store.set('datalog', { ex: sel.value, p: ed.value });
      try { const p = D.program(ed.value); p.text = ed.value.trim(); run = D.record(p, options(method)); ed.error(0); msg.className = 'msg'; const c = run.count; msg.innerHTML = `<span class="stats"><span><b>${num(c.facts)}</b> rows derived</span><span><b>${c.rounds}</b> rounds</span><span><b>${c.joins}</b> joins</span><span><b>${num(c.matches)}</b> rule matches</span><span><b>${num(c.tests)}</b> row tests</span></span>`; }
      catch (e) { run = null; ed.error(e.line); msg.className = 'msg bad'; msg.textContent = (e.line ? `Line ${e.line}: ` : '') + e.message; }
      if (run) check(); paint();
    }
    function check() { const semi = method === 'semi-naive' ? run : D.record(run.program, options('semi-naive')), ctx = { p: run.program, run: semi, naive: () => D.record(run.program, { ...LIM, method: 'naive', keep: false }), rows: (r) => semi.db.has(r) ? [...semi.db.get(r)].map((q) => q.join(',')).sort().join(' ') : '' }; goals.forEach((g, i) => { if (won.has(i) || ([1, 2].includes(i) && shipped.has(run.program.text))) return; try { if (g.run(ctx)) { won.add(i); store.set('datalog-goals', [...won]); UI.toast('Goal reached. See the Goals tab.'); } } catch { /* not yet */ } }); }
    const chips = (rel, rows, cls = '') => el('div', { class: 'facts' }, rows.slice(0, 48).map((r) => el('span', { class: 'fact ' + cls }, D.showRow(rel, r))), rows.length > 48 ? el('span', { class: 'fact' }, `and ${rows.length - 48} more`) : null);
    const table = (head, rows) => el('table', { class: 't' }, el('thead', {}, el('tr', {}, head.map((h) => el('th', {}, h)))), el('tbody', {}, rows.map((r) => el('tr', {}, r.map((c) => el('td', { style: 'white-space:pre-wrap' }, String(c)))))));
    function paint() {
      if (view === 'Goals') { res.replaceChildren(el('p', {}, 'Five tasks. Each is ticked when your program does it.'), el('ul', { class: 'goals' }, goals.map((g, i) => el('li', { class: won.has(i) ? 'ok' : '', html: `<span>${it(g.t)}</span>` })))); return; }
      if (!run) { res.replaceChildren(el('p', { class: 'dim' }, 'Change the program to see results.')); return; } const out = [], p = run.program;
      if (!p.rules.length) { res.replaceChildren(el('p', { class: 'dim' }, 'There is no rule yet, so nothing is derived.')); return; }
      if (view === 'Rounds') {
        if (run.count.rounds > 40) out.push(el('p', { class: 'dim' }, `The first 40 of ${run.count.rounds} rounds.`));
        run.rounds.slice(0, 40).forEach((r) => { const m = r.joins.reduce((a, j) => a + j.matches.length, 0); if (r.first && method !== 'naive') out.push(el('p', { class: 'dim' }, `Component ${r.rels.join(', ')}`)); out.push(el('h4', {}, `Round ${r.n}: ${m} rule match${m === 1 ? '' : 'es'}, ${r.added.length || 'no'} new row${r.added.length === 1 ? '' : 's'}`)); for (const rel of r.rels) { const a = r.added.filter((q) => q.rel === rel).map((q) => q.row); if (a.length) out.push(chips(rel, a, 'on')); } });
        out.push(el('p', { class: 'dim' }, method === 'naive' ? 'Every round matches every rule against all rows.' : 'The new rows of a round are the delta of the next.'));
      } else if (view === 'Rules') {
        for (const rule of p.rules) { const by = new Map(); run.rounds.forEach((r) => r.joins.filter((j) => j.rule === rule).forEach((j) => { const k = j.version.join(', ') || '-', q = by.get(k) || [k, 0, 0, 0, 0]; q[1]++; q[2] += j.matches.length; q[3] += j.matches.filter((x) => x.isNew).length; q[4] += j.tests; by.set(k, q); })); out.push(el('h4', { style: 'font-family:var(--code);font-weight:400' }, `${rule.n}. ${rule.text}`), table(['rows taken from', 'joins', 'matches', 'new rows', 'row tests'], [...by.values()])); }
      } else if (view === 'Graph') {
        const { comps, level, depth } = DL12.levels(p), long = Math.max(...[...p.arity.keys()].map((r) => V.cw(r, 12) + 16)), tall = Math.max(...Array.from({ length: depth + 1 }, (_, i) => [...level.values()].filter((l) => l === i).length)), h = Math.max(110, Math.min(420, tall * 44 + 24)), side = long / 2 + 8, w = depth * (long + 44);
        const pic = svg(V.svg(h + 28, DL12.depGraph(p, { x: side, w, h, y: 14 }), w + 2 * side + 22)); pic.firstChild.style.width = `${w + 2 * side + 22}px`; pic.firstChild.style.maxWidth = 'none'; pic.style.overflowX = 'auto';
        out.push(pic, el('p', { class: 'dim' }, 'Shaded: input relations. An arrow leads to a relation whose rules use the other. A dashed box is a component of several relations.'), el('h4', {}, 'Order of evaluation'), el('pre', {}, comps.map((c, i) => `${i + 1}. ${c.rels.join(', ')}${c.rels.length > 1 || c.rules.some((r) => r.body.some((g) => c.rels.includes(g.rel))) ? '   grows over several rounds' : '   one round'}`).join('\n')));
      } else {
        try {
          const all = ['naive', 'semi-naive, one group', 'semi-naive'].map((m) => [m, D.record(p, { ...options(m), keep: false })]), max = Math.max(...all.map(([, r]) => r.count.matches), 1), same = new Set(all.map(([, r]) => [...D.factsOf(r.db)].sort().join())).size === 1; let o = '';
          all.forEach(([m, r], i) => { const y = 16 + i * 40; o += V.text(4, y, m, 'b', { size: 12 }) + V.rect(4, y + 7, Math.max(2, r.count.matches / max * 330), 13, i === 2 ? 'f-acc' : 'f-ink') + V.text(12 + Math.max(2, r.count.matches / max * 330), y + 18, num(r.count.matches), 'b', { size: 12 }); });
          out.push(el('h4', {}, 'Rule matches'), svg(V.svg(128, o, 400)), table(['', 'rounds', 'joins', 'matches', 'row tests'], all.map(([m, r]) => [m, r.count.rounds, r.count.joins, num(r.count.matches), num(r.count.tests)])), el('p', { class: 'dim' }, same ? `All three give the same ${num(all[0][1].count.facts)} derived rows.` : 'The results differ. That would be an error in the engine.'));
        } catch (e) { out.push(el('p', { class: 'bad' }, `One of the three was ${e.message}. Make the input smaller to compare them.`)); }
      }
      res.replaceChildren(...out);
    }
    const kept = store.get('datalog'); if (kept?.p) { const k = ex[kept.ex] ? kept.ex : 'paths'; sel.value = k; hint.innerHTML = '<b>Try it.</b> ' + it(ex[k].t); ed.value = kept.p; go(); } else load({ ex: 'paths' });
    return { load };
  },
});
