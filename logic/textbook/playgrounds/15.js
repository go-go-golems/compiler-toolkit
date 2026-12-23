// The layers bench: programs with negation, aggregates and merging columns; their layers, rounds, models and proofs.
Book.playground('strata', {
  ch: 15, title: 'Layers bench', short: 'Layers',
  examples: {
    'who is apart': { t: 'Add `edge(d,a)` and see which rows are lost. Then select a row of `apart` to see why it is there.', p: 'edge(a,b).  edge(b,c).\nedge(c,a).  edge(c,d).\nnode(a).  node(b).  node(c).  node(d).\n\npath(X,Y)  :- edge(X,Y).\npath(X,Y)  :- path(X,Z), edge(Z,Y).\napart(X,Y) :- node(X), node(Y), \\+ path(X,Y).\n' },
    'modules nobody needs': { t: 'Open Layers. Then let `parse` use `draw`: what changes on which layer?', p: 'module(app).  module(parse).  module(text).\nmodule(print).  module(demo).  module(draw).\nstart(app).\nuses(app,parse).  uses(parse,text).\nuses(app,print).  uses(demo,print).\nuses(demo,draw).\n\nneeded(X) :- start(X).\nneeded(Y) :- needed(X), uses(X,Y).\ndead(X)   :- module(X), \\+ needed(X).\nkeep(Y)   :- dead(X), uses(X,Y), \\+ dead(Y).\n' },
    'a game': { t: 'There are no layers here. Two positions stay undefined. Add one edge so that every position is decided.', p: '% whoever cannot move has lost\nedge(a,b).  edge(b,a).\nedge(b,c).  edge(c,d).\n\nwin(X) :- edge(X,Y), \\+ win(Y).\n' },
    'two colours': { t: 'Each stable model is a way to colour the nodes so that neighbours differ. Add `edge(a,c)` and predict how many models are left.', p: 'node(a).  node(b).  node(c).\nedge(a,b).  edge(b,c).\n\nred(X)  :- node(X), \\+ blue(X).\nblue(X) :- node(X), \\+ red(X).\n% a clash contradicts itself, so no model has one\nclash :- edge(X,Y), red(X), red(Y), \\+ clash.\nclash :- edge(X,Y), blue(X), blue(Y), \\+ clash.\n' },
    'shortest lengths': { t: 'Open Rounds and look for a row that is improved. Then change `min(C+W)` to `C+W` and read what the bench says.', p: 'link(a,b,1).  link(b,c,2).\nlink(c,a,1).  link(c,d,1).\nlink(a,c,5).\n\ndist(a,0).\ndist(Y, min(C+W)) :- dist(X,C), link(X,Y,W).\n' },
    'count and compare': { t: 'Add `edge(d,e)`. Which rows of `reach` are replaced, and does `hub` lose any?', p: 'edge(a,b).  edge(b,c).\nedge(c,a).  edge(c,d).\n\npath(X,Y) :- edge(X,Y).\npath(X,Y) :- path(X,Z), edge(Z,Y).\nreach(X, count(Y)) :- path(X,Y).\nhub(X) :- reach(X,N), N >= 4.\n' },
    'one value or many': { t: 'Which variable always holds the same number? Add `set(y,1)` and see how far `many` spreads.', p: '% set(X,V): somewhere the program has X = V\n% copy(X,Y): somewhere it has X = Y\nset(x,1).  set(y,2).\ncopy(z,x).  copy(u,z).  copy(u,y).  copy(v,z).\n\nvalue(X, same(V)) :- set(X,V).\nvalue(X, same(V)) :- copy(X,Y), value(Y,V).\nfixed(X) :- value(X,V), V \\= many.\n' },
    'a club with three places': { t: 'The engine refuses this program. Read the reason, then change the last rule so that it counts `founder` instead of `member`.', p: 'founder(ann).\ninvites(ann,bob).  invites(ann,cat).\ninvites(ann,dan).  invites(bob,eve).\n\nmember(X) :- founder(X).\nmember(Y) :- member(X), invites(X,Y), size(N), N < 3.\nsize(count(X)) :- member(X).\n' },
    empty: { t: 'Your own program. `\\+` negates one goal. The last column of a head may be `count(X)`, `sum(X)`, `min(X)`, `max(X)` or `same(X)`, and a head may compute with +, - and *. Conditions such as `X < 3` and `X \\= Y` stand in the body.', p: '' },
  },
  goals: [
    { t: 'In the example *who is apart*, define `centre(X)`: every node can be reached from X.', run: ({ rows }) => rows('centre') === 'a b c' && rows('edge') === 'a,b b,c c,a c,d' },
    { t: 'Write a program with a relation on layer 3 that is not empty.', run: ({ p, run }) => run && [...Strata.layers(p)].some(([rel, n]) => n === 3 && run.db.get(rel).size) },
    { t: 'Write a program with exactly three stable models.', run: ({ models }) => models().length === 3 },
    { t: 'In the example *shortest lengths*, define `far(Y)`: no place has a larger length than Y.', run: ({ rows }) => rows('far') === 'd' && rows('dist') === 'a,0 b,1 c,3 d,4' },
    { t: 'Write a recursive rule with `max` that the engine accepts, in a run that ends and improves some row at least once.', run: ({ p, run }) => {
      const recursive = (c, r) => p.merges.get(r) === 'max' && c.rules.some((q) => q.body.some((g) => c.rels.includes(g.rel)));
      const twice = (r) => { const keys = run.rounds.flatMap((q) => q.added.filter((a) => a.rel === r).map((a) => a.row.slice(0, -1).join())); return new Set(keys).size < keys.length; };
      return run && Datalog.components(p).some((c) => c.rels.some((r) => recursive(c, r) && twice(r)));
    } },
  ],
  // everything the views need, or a Problem; also used by checks/15.js
  study(text) {
    const D = Datalog, S = Strata, p = S.program(text), out = { p, text: text.trim() }, bounded = (f) => { D.count.tests = 0; D.count.max = 1500000; try { return f(); } finally { D.count.max = Infinity; } };
    try { S.stratify(p); } catch (e) { if (!(e instanceof D.Problem) || p.merges.size) throw e; out.why = e.message; }
    if (!out.why) out.run = S.record(p, { max: 30000, maxTests: 1500000 }); else out.wf = bounded(() => S.wellFounded(p));
    out.open = out.wf ? S.undecided(out.wf) : [];
    out.models = () => out.list ||= out.run ? [out.run.db] : out.open.length > 9 ? [] : bounded(() => S.stableModels(p));
    out.rows = (rel) => { const db = out.run ? out.run.db : out.wf.sure; return db.has(rel) ? [...db.get(rel)].map((q) => q.join(',')).sort().join(' ') : ''; };
    out.proofs = () => out.heights ||= bounded(() => S.heights(p)); return out;
  },
  mount(root) {
    const { el, editor, debounce, seg, store, mini } = UI, D = Datalog, S = Strata, ex = this.examples, goals = this.goals, study = this.study, won = new Set(store.get('strata-goals') || []), it = (s) => mini(s).replace(/\*([^*]+)\*/g, '<i>$1</i>'), num = (n) => n.toLocaleString('en-US'), shipped = new Set(Object.values(ex).map((e) => e.p.trim()));
    let view = 'Facts', cur = null, pick = null;
    const msg = el('div', { class: 'msg', role: 'status' }), res = el('div', { class: 'res' }), hint = el('div', { class: 'try' }), ed = editor('', { change: debounce(() => go(), 250) });
    const sel = el('select', { class: 'field', id: 'st-ex', on: { change: (e) => load({ ex: e.target.value }) } }, Object.keys(ex).map((k) => el('option', {}, k))), tabs = seg(['Facts', 'Layers', 'Rounds', 'Why', 'Goals'], view, (v) => { view = v; paint(); });
    root.append(el('div', { class: 'row' }, el('label', { for: 'st-ex' }, 'Example'), el('span', { class: 'grow' }, sel)), hint, ed.box, msg, el('div', { class: 'row' }, tabs), res);
    function load({ ex: name }) { const k = ex[name] ? name : 'who is apart'; sel.value = k; ed.value = ex[k].p; pick = null; hint.innerHTML = '<b>Try it.</b> ' + it(ex[k].t); go(); }
    function go() {
      store.set('strata', { ex: sel.value, p: ed.value });
      try {
        cur = study(ed.value); ed.error(0); msg.className = 'msg'; const { p, run, wf } = cur, n = (db) => [...p.derived].reduce((a, r) => a + db.get(r).size, 0);
        if (run) { const top = Math.max(0, ...S.layers(p).values()); msg.innerHTML = `<span class="stats"><span><b>${num(n(run.db))}</b> rows derived</span><span><b>${top + 1}</b> layer${top ? 's' : ''}</span><span><b>${run.count.rounds}</b> rounds</span><span><b>${num(run.count.matches)}</b> rule matches</span></span>`; }
        else msg.innerHTML = `<span class="stats"><span>no layers</span><span><b>${n(wf.sure)}</b> derived rows true</span><span><b>${cur.open.length}</b> undefined</span></span>`;
      } catch (e) { cur = null; ed.error(e.line); msg.className = 'msg bad'; msg.textContent = (e.line ? `Line ${e.line}: ` : '') + e.message; }
      if (cur) check(); paint();
    }
    function check() { goals.forEach((g, i) => { if (won.has(i) || shipped.has(cur.text)) return; try { if (g.run(cur)) { won.add(i); store.set('strata-goals', [...won]); UI.toast('Goal reached. See the Goals tab.'); } } catch { /* not yet */ } }); }
    const dim = (t) => el('p', { class: 'dim' }, t), why = (rel, row) => { pick = { rel, row }; view = 'Why'; tabs.set('Why'); paint(); };
    const chips = (rel, rows, cls = '', open = false) => el('div', { class: 'facts' }, rows.slice(0, 60).map((r) => open ? el('button', { class: 'fact ' + cls, title: 'Why?', on: { click: () => why(rel, r) } }, D.showRow(rel, r)) : el('span', { class: 'fact ' + cls }, D.showRow(rel, r))), rows.length > 60 ? el('span', { class: 'fact' }, `and ${rows.length - 60} more`) : null);
    const table = (head, rows) => el('table', { class: 't' }, el('thead', {}, el('tr', {}, head.map((h) => el('th', {}, h)))), el('tbody', {}, rows.map((r) => el('tr', {}, r.map((c) => el('td', { style: 'white-space:pre-wrap' }, String(c)))))));
    function paint() {
      if (view === 'Goals') { res.replaceChildren(el('p', {}, 'Five tasks. Each is ticked when your program does it.'), el('ul', { class: 'goals' }, goals.map((g, i) => el('li', { class: won.has(i) ? 'ok' : '', html: `<span>${it(g.t)}</span>` })))); return; }
      if (!cur) { res.replaceChildren(dim('Change the program to see results.')); return; } const out = [], { p, run, wf } = cur, rels = [...p.derived];
      if (!rels.length) { res.replaceChildren(dim('There is no rule yet, so nothing is derived.')); return; }
      if (view === 'Facts') {
        if (run) { for (const rel of rels) out.push(el('h4', {}, `${rel}: ${run.db.get(rel).size || 'no'} row${run.db.get(rel).size === 1 ? '' : 's'}`), chips(rel, [...run.db.get(rel)], '', true)); out.push(dim('Select a row to see why it is there.')); }
        else {
          for (const rel of rels) { const sure = [...wf.sure.get(rel)], open = cur.open.filter((q) => q.rel === rel).map((q) => q.row); out.push(el('h4', {}, `${rel}: ${sure.length} true, ${open.length} undefined`)); if (sure.length) out.push(chips(rel, sure)); if (open.length) out.push(el('p', { class: 'dim', style: 'margin:6px 0 4px' }, 'undefined'), chips(rel, open, 'on')); }
          out.push(el('h4', {}, 'Stable models')); if (cur.open.length > 9) out.push(dim(`${cur.open.length} facts are undefined. That is too many to try all sets of them here.`)); else { const ms = cur.models(); out.push(ms.length ? el('pre', {}, ms.slice(0, 24).map((m, i) => `${i + 1}. {${rels.flatMap((r) => [...m.get(r)].map((q) => D.showRow(r, q))).sort().join(', ')}}`).join('\n')) : dim('There is none. Every set of facts contradicts itself.')); if (ms.length > 24) out.push(dim(`and ${ms.length - 24} more`)); }
        }
      } else if (view === 'Layers') {
        if (!run) out.push(el('p', {}, `No layers fit this program. ${cur.why[0].toUpperCase()}${cur.why.slice(1)}. The Facts tab shows the well-founded model instead.`), table(['relations that need each other', 'rules'], D.components(p).map((c) => [c.rels.join(', '), c.rules.map((r) => r.text).join('\n')])));
        else { const at = S.layers(p), top = Math.max(...at.values()); for (let l = top; l >= 0; l--) { const here = [...at].filter(([, n]) => n === l).map(([r]) => r), rules = p.rules.filter((r) => here.includes(r.head.rel)); out.push(el('h4', {}, `Layer ${l}: ${here.join(', ')}`)); if (rules.length) out.push(el('pre', {}, rules.map((r) => r.text).join('\n'))); } out.push(dim('A relation is higher than everything it negates, counts or sums. Relations without rules are on layer 0.')); }
      } else if (view === 'Rounds') {
        if (run) { const seen = new Map(); if (run.rounds.length > 40) out.push(dim(`The first 40 of ${run.rounds.length} rounds.`)); run.rounds.slice(0, 40).forEach((r) => { const m = r.joins.reduce((a, j) => a + j.matches.length, 0); if (r.first) out.push(dim(`Component ${r.rels.join(', ')}`)); const better = r.added.filter((a) => p.merges.get(a.rel) && !S.TOTALS[p.merges.get(a.rel)] && seen.has(a.rel + JSON.stringify(a.row.slice(0, -1)))).length; r.added.forEach((a) => seen.set(a.rel + JSON.stringify(a.row.slice(0, -1)), 1)); out.push(el('h4', {}, `Round ${r.n}: ${m} rule match${m === 1 ? '' : 'es'}, ${r.added.length ? `${r.added.length} row${r.added.length === 1 ? '' : 's'} new${better ? ` or improved (${better})` : ''}` : 'nothing new'}`)); for (const rel of r.rels) { const a = r.added.filter((q) => q.rel === rel).map((q) => q.row); if (a.length && !S.TOTALS[p.merges.get(rel)]) out.push(chips(rel, a, 'on')); } }); }
        else { const db = (d) => rels.flatMap((r) => [...d.get(r)].map((q) => D.showRow(r, q))).join(', ') || 'nothing'; out.push(el('p', {}, 'Each step reads the negated goals against the result of the step before.'), table(['step', 'gives', 'which is'], wf.steps.map((s, i) => [i + 1, db(s.gives), s.kind]))); }
      } else if (!run) out.push(dim('Proofs are built for programs with layers.'));
      else {
        const all = rels.flatMap((rel) => [...run.db.get(rel)].slice(0, 80).map((row) => ({ rel, row }))); if (!all.length) { res.replaceChildren(dim('Nothing was derived, so there is nothing to explain.')); return; }
        const key = (q) => D.showRow(q.rel, q.row), at = Math.max(0, pick ? all.findIndex((q) => key(q) === key(pick)) : all.length - 1); out.push(el('div', { class: 'row', style: 'padding:0 0 8px;border:0' }, el('label', { for: 'st-why' }, 'Why'), el('select', { class: 'field', id: 'st-why', on: { change: (e) => { pick = all[+e.target.value]; paint(); } } }, all.map((q, i) => el('option', { value: i, ...(i === at ? { selected: '' } : {}) }, key(q))))));
        try { const t = S.explain(cur.proofs(), all[at].rel, all[at].row), text = t ? S.explainText(t).split('\n') : ['no proof found']; out.push(el('pre', {}, text.slice(0, 80).join('\n') + (text.length > 80 ? `\n… and ${text.length - 80} more lines` : '')), el('h4', {}, 'Rules'), el('pre', {}, p.rules.map((r) => `${r.n}  ${r.text}`).join('\n'))); } catch (e) { out.push(el('p', { class: 'bad' }, e.message)); }
      }
      res.replaceChildren(...out);
    }
    const kept = store.get('strata'); if (kept?.p) { const k = ex[kept.ex] ? kept.ex : 'who is apart'; sel.value = k; hint.innerHTML = '<b>Try it.</b> ' + it(ex[k].t); ed.value = kept.p; go(); } else load({ ex: 'who is apart' });
    return { load };
  },
});
