// The fact workshop: write facts and rules, see everything that follows, and ask why any fact holds.
Book.playground('workshop', {
  ch: 1, title: 'Fact workshop', short: 'Facts',
  examples: {
    'paths in a graph': { q: 'path(a,Y)', t: 'Delete the fact edge(c,a) and watch which path facts disappear.', p: 'edge(a,b).\nedge(b,c).\nedge(c,a).\nedge(c,d).\n\npath(X,Y) :- edge(X,Y).\npath(X,Y) :- path(X,Z), edge(Z,Y).\n' },
    'a family': { q: 'ancestor(ada,Y)', t: 'Add a rule for sibling(X,Y): two people with the same parent. Is everyone their own sibling?', p: 'parent(ada,ben).\nparent(ada,cora).\nparent(ben,dov).\nparent(cora,eli).\nparent(eli,fay).\n\nancestor(X,Y) :- parent(X,Y).\nancestor(X,Y) :- parent(X,Z), ancestor(Z,Y).\n' },
    'who may read a file': { q: 'may_read(X,report)', t: 'Put gus into the group staff. How many new facts follow from that one?', p: 'member(ana,editors).\nmember(gus,guests).\nincludes(staff,editors).    % every editor is staff\nincludes(everyone,staff).\nincludes(everyone,guests).\nreadable(report,staff).\nreadable(menu,everyone).\n\nin_group(U,G) :- member(U,G).\nin_group(U,G) :- in_group(U,H), includes(G,H).\nmay_read(U,F) :- in_group(U,G), readable(F,G).\n' },
    'what to study first': { q: 'before(X,databases)', t: 'Add needs(logic,databases). What does before(X,X) tell you now?', p: 'needs(databases,data_structures).\nneeds(databases,logic).\nneeds(data_structures,programming).\nneeds(logic,sets).\n\nbefore(X,Y) :- needs(Y,X).\nbefore(X,Y) :- before(X,Z), needs(Y,Z).\n' },
    'a rule that proves itself': { q: 'happy(X)', t: 'Nothing is derived. Add the fact happy(kim) and see what each rule contributes.', p: 'friend(kim,lee).\nfriend(lee,kim).\n\nhappy(X) :- friend(X,Y), happy(Y).\n' },
    empty: { q: '', t: 'Write your own. Constants start with a small letter, variables with a capital, and every clause ends with a full stop.', p: '' },
  },
  goals: [
    ['In the graph, define `both(X,Y)`: there is a path from X to Y and one back.', (k) => [...k].filter((f) => f.startsWith('both(')).sort().join() === ['a', 'b', 'c'].flatMap((x) => ['a', 'b', 'c'].map((y) => `both(${x},${y})`)).join()],
    ['Write a program of at most three clauses that derives at least ten facts.', (k, r, c) => c.length <= 3 && k.size >= 10],
    ['Write a program that needs at least seven rounds to finish.', (k, r) => r.rounds.length >= 7],
    ['Write two facts and one rule from which nothing new follows, although the rule is not useless: adding one more fact makes it fire.', (k, r, c) => c.length === 3 && c.filter((x) => x.body.length).length === 1 && k.size === 2],
  ],
  mount(root) {
    const { el, esc, editor, debounce, seg, store, svg, mini } = UI, ex = this.examples, goals = this.goals, saved = store.get('workshop'); let r = null, clauses = [], view = 'Facts', pick = null, won = new Set(store.get('workshop-goals') || []);
    const msg = el('div', { class: 'msg', role: 'status' }), res = el('div', { class: 'res' }), hint = el('div', { class: 'try' });
    const sel = el('select', { class: 'field', id: 'ws-ex', 'aria-label': 'Example', on: { change: (e) => load({ ex: e.target.value }) } }, Object.keys(ex).map((k) => el('option', {}, k)));
    const q = el('input', { class: 'field code', id: 'ws-q', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', placeholder: 'path(a,Y)', 'aria-label': 'Query', on: { input: debounce(() => paint(), 120) } });
    const ed = editor('', { change: debounce(() => run(), 160) }), tabs = seg(['Facts', 'Rounds', 'Graph', 'Goals'], view, (v) => { view = v; paint(); });
    root.append(el('div', { class: 'row' }, el('label', { for: 'ws-ex' }, 'Example'), el('span', { class: 'grow' }, sel)), hint, ed.box, el('div', { class: 'row' }, el('label', { for: 'ws-q' }, '?-'), el('span', { class: 'grow' }, q)), msg, el('div', { class: 'row' }, tabs), res);
    function load({ ex: name }) { const e = ex[name] || ex['paths in a graph']; sel.value = ex[name] ? name : 'paths in a graph'; ed.value = e.p; q.value = e.q; hint.innerHTML = '<b>Try it.</b> ' + mini(e.t); pick = null; run(); }
    function run() {
      store.set('workshop', { ex: sel.value, p: ed.value, q: q.value });
      try { clauses = L.parseProgram(ed.value); r = L.evaluate(clauses); ed.error(0); msg.className = 'msg'; msg.innerHTML = `<span class="stats"><span><b>${r.known.size}</b> facts</span><span><b>${r.known.size - clauses.filter((c) => !c.body.length).length}</b> derived</span><span><b>${r.rounds.length}</b> rounds</span><span><b>${r.matches}</b> rule matches</span></span>${r.stopped ? ' Stopped at 4,000 facts.' : ''}`; }
      catch (e) { r = null; ed.error(e.line); msg.className = 'msg bad'; msg.textContent = (e.line ? `Line ${e.line}: ` : '') + e.message; }
      if (r) goals.forEach(([, ok], i) => { try { if (ok(new Set(r.known.keys()), r, clauses) && !won.has(i)) { won.add(i); store.set('workshop-goals', [...won]); UI.toast('Goal reached. See the Goals tab.'); } } catch { /* not yet */ } });
      paint();
    }
    const match = () => { const t = q.value.trim(); if (!t) return () => false; try { const g = L.parseTerm(t.replace(/^\?-/, '')).term; return (f) => { const tr = [], ok = L.keyOf(g) === L.keyOf(f.term) && L.unify(g, f.term, tr); L.undo(tr, 0); return ok; }; } catch { return () => false; } };
    const chip = (f, hit) => el('button', { class: `fact${f.from.length ? '' : ' base'}${hit ? ' on' : ''}`, title: 'Why?', on: { click: () => { pick = f.text; paint(); } } }, f.text);
    function why(text, seen = [], depth = 0) { const f = r.known.get(text), pad = '  '.repeat(depth); if (!f.from.length && !clauses[f.rule - 1].body.length) return `${pad}${text}   a fact, line ${ed.value.slice(0, clauses[f.rule - 1].pos).split('\n').length}\n`; return `${pad}${text}   by ${clauses[f.rule - 1].text}\n` + f.from.map((g) => why(g, [...seen, text], depth + 1)).join(''); }
    function paint() {
      if (view === 'Goals') { res.replaceChildren(el('p', {}, 'Four things to write. Each is ticked when your program does it.'), el('ul', { class: 'goals' }, goals.map(([t], i) => el('li', { class: won.has(i) ? 'ok' : '', html: `<span>${mini(t)}</span>` })))); return; }
      if (!r) { res.replaceChildren(el('p', { class: 'dim' }, 'Fix the line marked in red to see results.')); return; }
      const all = [...r.known.values()], hit = match(), hits = all.filter(hit), out = [];
      if (pick && r.known.has(pick)) out.push(el('h4', {}, `Why ${pick} holds`), el('pre', {}, why(pick)));
      if (view === 'Facts') {
        if (q.value.trim()) out.push(el('h4', {}, hits.length ? `${hits.length} answer${hits.length > 1 ? 's' : ''} to ?- ${q.value.trim().replace(/^\?-\s*/, '')}` : `No fact matches ?- ${q.value.trim()}`), el('div', { class: 'facts' }, hits.map((f) => chip(f, true))));
        const by = new Map(); all.forEach((f) => { const k = L.keyOf(f.term); if (!by.has(k)) by.set(k, []); by.get(k).push(f); });
        for (const [k, fs] of by) out.push(el('h4', {}, `${k.replace(/\/\d+$/, '')}: ${fs.length} fact${fs.length > 1 ? 's' : ''}`), el('div', { class: 'facts' }, fs.map((f) => chip(f, hit(f)))));
        if (!all.length) out.push(el('p', { class: 'dim' }, 'No facts yet.'));
      } else if (view === 'Rounds') r.rounds.forEach((fs, i) => out.push(el('h4', {}, `Round ${i + 1}: ${fs.length ? fs.length + ' new' : 'nothing new, so the engine stops'}`), el('div', { class: 'facts' }, fs.map((f) => chip(f, hit(f))))));
      else {
        const bin = all.filter((f) => f.term.args?.length === 2), rels = [...new Set(bin.map((f) => f.term.name))];
        if (!rels.length) out.push(el('p', { class: 'dim' }, 'A graph needs a relation with two arguments.'));
        for (const n of rels) { const fs = bin.filter((f) => f.term.name === n), v = [...new Set(fs.flatMap((f) => f.term.args.map((a) => L.show(a))))]; if (v.length > 14) { out.push(el('p', { class: 'dim' }, `${n} has ${v.length} nodes, too many to draw.`)); continue; } const at = new Map(v.map((x, i) => [x, [210 + 130 * Math.cos(i / v.length * 6.283 - 1.57), 110 + 82 * Math.sin(i / v.length * 6.283 - 1.57)]])); let s = V.label(8, 14, n);
          for (const f of fs) { const [a, b] = f.term.args.map((x) => at.get(L.show(x))), cls = f.from.length ? 'acc' : 'ink', ar = f.from.length ? 'ara' : 'ar'; if (a === b) { s += V.path(`M${V.n(a[0] - 6)},${V.n(a[1] - 9)} C${V.n(a[0] - 20)},${V.n(a[1] - 34)} ${V.n(a[0] + 20)},${V.n(a[1] - 34)} ${V.n(a[0] + 6)},${V.n(a[1] - 10)}`, cls, { arrow: ar }); continue; } const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy), tx = Math.abs(dx / d) * 16 + 10, mx = (a[0] + b[0]) / 2 - dy * .12, my = (a[1] + b[1]) / 2 + dx * .12; const e2 = [b[0] - (b[0] - mx) / Math.hypot(b[0] - mx, b[1] - my) * tx, b[1] - (b[1] - my) / Math.hypot(b[0] - mx, b[1] - my) * tx]; s += V.path(`M${V.n(a[0])},${V.n(a[1])} Q${V.n(mx)},${V.n(my)} ${V.n(e2[0])},${V.n(e2[1])}`, cls, { arrow: ar }); }
          for (const [x, [cx, cy]] of at) { const w = V.cw(x, 11) + 10; s += V.rect(cx - w / 2, cy - 9, w, 18, 'f-paper ink') + V.code(cx, cy + 4, x, '', { a: 'middle', size: 11 }); } out.push(svg(V.svg(222, s, 420))); }
        out.push(el('p', { class: 'dim' }, 'Plain arrows are facts you wrote. Red arrows were derived.'));
      }
      res.replaceChildren(...out);
    }
    if (saved?.p !== undefined && saved.p !== '') { load({ ex: saved.ex }); ed.value = saved.p; q.value = saved.q; run(); } else load({ ex: 'paths in a graph' });
    return { load };
  },
});
