// The update bench: a program, a list of updates, five ways to carry them out, and what each of them does, costs and keeps.
Book.playground('incremental', {
  ch: 19, title: 'Update bench', short: 'Updates',
  examples: {
    'an edge comes and goes': { m: 'count proofs', u: '+ edge(s,a)\n- edge(s,a)', t: 'Proof counting leaves four false rows. Switch to *delete and rederive* and compare. Then add a third update, `- edge(c,a)`, and go back to proof counting.', p: 'edge(a,b).  edge(b,c).\nedge(c,a).  edge(c,d).\n\npath(X,Y) :- edge(X,Y).\npath(X,Y) :- path(X,Z), edge(Z,Y).\n' },
    'six keys': { m: 'delete and rederive', u: '- signs(a,b)', t: 'Four keys are taken out and two come back. Compare with *by height*. Which signature do you have to add so that `b` stays?', p: 'root(a).\nsigns(a,b).  signs(a,d).\nsigns(b,c).  signs(b,f).\nsigns(f,b).  signs(d,c).\nsigns(c,e).\n\ntrusted(X) :- root(X).\ntrusted(Y) :- trusted(X), signs(X,Y).\n' },
    'two at once': { m: 'weights by round', u: '- edge(c,a), + edge(d,a)', t: 'One update deletes an edge and adds another. Open Compare: which method makes the fewest matches here? Then split the update into two lines.', p: 'edge(a,b).  edge(b,c).\nedge(c,a).  edge(c,d).\n\npath(X,Y) :- edge(X,Y).\npath(X,Y) :- path(X,Z), edge(Z,Y).\n' },
    'no recursion': { m: 'count proofs', u: '- edge(a,b)\n- edge(a,c)\n+ edge(a,b)', t: '`two(a,d)` has two matches. Follow its count in the log. Add a rule for paths of three edges.', p: 'edge(a,b).  edge(a,c).\nedge(b,d).  edge(c,d).\nedge(d,e).\n\ntwo(X,Y) :- edge(X,Z), edge(Z,Y).\n' },
    'what can be built': { m: 'by height', u: '- source(util)\n+ source(util)', t: 'A match uses two derived rows here. Without `util`, what can still be built? Add a second way to build `lib` and try again.', p: 'source(main).  source(util).  source(data).\nneeds(lib, util, data).\nneeds(app, lib, main).\nneeds(test, main, lib).\nneeds(pack, app, test).\nneeds(release, data, pack).\n\nbuilt(T) :- source(T).\nbuilt(T) :- needs(T,A,B), built(A), built(B).\n' },
    'paths from paths': { m: 'delete and rederive', u: '- edge(b,c)\n+ edge(b,c)', t: 'Rule 2 has two recursive goals, so a row has many matches. Open Compare and look at the first update. Then rewrite rule 2 with one path goal.', p: 'edge(a,b).  edge(b,c).  edge(c,d).\nedge(d,e).  edge(b,e).\n\npath(X,Y) :- edge(X,Y).\npath(X,Y) :- path(X,Z), path(Z,Y).\n' },
    empty: { m: 'delete and rederive', u: '', t: 'Your own program with plain goals, and your own updates. One line is one update: `+ fact` adds, `- fact` deletes, and a comma joins several changes.', p: '' },
  },
  goals: [
    { t: 'Write a program and updates after which proof counting leaves at least six false rows.', run: (r) => r.steps.length && r.steps.at(-1).wrong >= 6 },
    { t: 'Delete a single fact so that delete and rederive takes out at least five derived rows and puts all of them back.', run: (r) => r.steps.some((q) => q.change.remove.length === 1 && !q.change.add.length && q.out['delete and rederive'].length >= 5 && !q.lost.length) },
    { t: 'Find an update that deletes a single fact and for which starting again costs fewer units than each of the other methods that give the right rows.', run: (r) => r.steps.some((q) => q.change.remove.length === 1 && !q.change.add.length && Object.entries(q.cost).every(([w, c]) => w === 'recompute' || (w === 'count proofs' && q.wrong) || c.total > q.cost.recompute.total)) },
    { t: 'Find a deletion for which *by height* takes out nothing derived and delete and rederive takes out something.', run: (r) => r.steps.some((q) => q.change.remove.length && !q.out['by height'].length && q.out['delete and rederive'].length) },
    { t: 'Write an update with at least one deletion and one addition that changes input rows but no derived row.', run: (r) => r.steps.some((q) => q.change.remove.length && q.change.add.length && !q.lost.length && !q.won.length) },
  ],
  ways: ['delete and rederive', 'by height', 'weights by round', 'count proofs', 'recompute'],
  // one line -> { add, remove }; '%' starts a comment
  readUpdates(text) {
    const out = []; text.split('\n').forEach((raw, i) => { const line = raw.replace(/%.*/, '').trim(); if (!line) return; const u = { add: [], remove: [], text: line, line: i + 1 }, bad = (m) => { throw new Datalog.Problem(`update ${out.length + 1}: ${m}`, -1); };
      let depth = 0, cur = ''; const parts = []; for (const ch of line) { if (ch === '(') depth++; if (ch === ')') depth--; if (ch === ',' && !depth) { parts.push(cur); cur = ''; } else cur += ch; } parts.push(cur);
      for (const p of parts) { const m = p.trim().match(/^([+\-−])\s*(.+?)\.?$/); if (!m) bad(`write + or - before each fact, for example + edge(a,b)`); (m[1] === '+' ? u.add : u.remove).push(m[2]); } out.push(u); });
    if (out.length > 12) throw new Datalog.Problem('at most 12 updates, please', -1); return out;
  },
  // runs all methods on all updates; also used by checks/19.js
  study(text, updates, limit = { max: 20000, tests: 2500000 }) {
    const I = Incremental, D = Datalog, us = this.readUpdates(updates), p = I.program(text); D.count.tests = 0; D.count.max = limit.tests;
    try {
      const st = Object.fromEntries(this.ways.map((w) => { const s = I.emptyState(p); I.record(s, w, { add: p.facts }, { max: limit.max, keep: false }); return [w, s]; })), steps = [];
      for (const u of us) {
        const step = { text: u.text, cost: {}, out: {}, back: {}, events: {}, kept: {}, now: {} };
        try { step.change = I.effective(p, st.recompute.db, u); } catch (e) { throw new D.Problem(`update ${steps.length + 1}: ${e.message}`, -1); }
        for (const w of this.ways) { const s = st[w], r = I.record(s, w, u, { max: limit.max }), out = [], back = []; let up = false; for (const e of r.events) if (e.kind === 'round') { up = e.up; for (const [rel, rows] of Object.entries(e.changes)) if (p.derived.has(rel)) (up ? back : out).push(...rows.map((row) => D.showRow(rel, row))); } if (w === 'weights by round') { out.length = back.length = 0; } step.cost[w] = r.cost; step.out[w] = out; step.back[w] = back; step.events[w] = r.events; step.kept[w] = I.kept(s, w); step.now[w] = I.factsOf(s.db); if (w === 'recompute') { const der = (f) => p.derived.has(f.replace(/\(.*/, '')); step.lost = r.lost.filter(der); step.won = r.won.filter(der); } }
        step.false = [...step.now['count proofs']].filter((f) => !step.now.recompute.has(f)); step.wrong = step.false.length; steps.push(step);
      }
      return { p, st, steps };
    } finally { D.count.max = Infinity; }
  },
  mount(root) {
    const { el, editor, debounce, seg, store, mini } = UI, D = Datalog, I = Incremental, ex = this.examples, goals = this.goals, ways = this.ways, won = new Set(store.get('incremental-goals') || []), it = (s) => mini(s).replace(/\*([^*]+)\*/g, '<i>$1</i>'), num = (n) => n.toLocaleString('en-US'), sign = (n) => (n > 0 ? '+' : '−') + Math.abs(n), key = (p, u) => p.trim() + '\n@' + u.trim(), shipped = new Set(Object.values(ex).map((e) => key(e.p, e.u)));
    let view = 'Log', cur = null;
    const msg = el('div', { class: 'msg', role: 'status' }), res = el('div', { class: 'res' }), hint = el('div', { class: 'try' }), run = debounce(() => go(), 300), ed = editor('', { change: run }), up = editor('', { change: run, label: 'updates' });
    const sel = el('select', { class: 'field', id: 'inc-ex', on: { change: (e) => load({ ex: e.target.value }) } }, Object.keys(ex).map((k) => el('option', {}, k))), way = el('select', { class: 'field', id: 'inc-way', on: { change: () => { save(); paint(); } } }, ways.map((w) => el('option', { value: w }, w === 'recompute' ? 'start again' : w))), tabs = seg(['Log', 'Compare', 'Kept', 'Goals'], view, (v) => { view = v; paint(); });
    up.box.style.minHeight = '92px'; up.box.style.height = '108px';
    root.append(el('div', { class: 'row' }, el('label', { for: 'inc-ex' }, 'Example'), el('span', { class: 'grow' }, sel)), hint, ed.box, el('div', { class: 'row' }, el('b', {}, 'Updates'), el('span', { class: 'dim' }, 'one on each line, + adds and - deletes')), up.box, msg, el('div', { class: 'row' }, el('label', { for: 'inc-way' }, 'Method'), way, el('span', { class: 'grow' }), tabs), res);
    const save = () => store.set('incremental', { ex: sel.value, p: ed.value, u: up.value, m: way.value });
    const load = ({ ex: name }) => { const k = ex[name] ? name : 'an edge comes and goes'; sel.value = k; ed.value = ex[k].p; up.value = ex[k].u; way.value = ex[k].m; hint.innerHTML = '<b>Try it.</b> ' + it(ex[k].t); go(); };
    const go = () => {
      save(); try { cur = this.study(ed.value, up.value); ed.error(0); msg.className = 'msg'; const last = cur.steps.at(-1), size = (db) => [...cur.p.derived].reduce((a, r) => a + db.get(r).size, 0); msg.innerHTML = `<span class="stats"><span><b>${num(size(cur.st.recompute.db))}</b> rows derived after ${cur.steps.length} update${cur.steps.length === 1 ? '' : 's'}</span>${last && last.wrong ? `<span class="bad"><b>${num(last.wrong)}</b> false rows by proof counting</span>` : '<span>all methods agree</span>'}</span>`; }
      catch (e) { cur = null; ed.error(e.line > 0 ? e.line : 0); msg.className = 'msg bad'; msg.textContent = (e.line > 0 ? `Line ${e.line}: ` : '') + e.message; }
      if (cur && !shipped.has(key(ed.value, up.value))) goals.forEach((g, i) => { if (won.has(i)) return; try { if (g.run(cur)) { won.add(i); store.set('incremental-goals', [...won]); UI.toast('Goal reached. See the Goals tab.'); } } catch { /* not yet */ } });
      paint();
    };
    const dim = (t) => el('p', { class: 'dim' }, t), plain = (f) => f.replace(I.GIVEN, ''), chips = (l, cls = '') => el('div', { class: 'facts' }, l.slice(0, 40).map((f) => el('span', { class: 'fact ' + cls }, plain(f))), l.length > 40 ? el('span', { class: 'fact' }, `and ${l.length - 40} more`) : null), table = (head, rows) => el('div', { style: 'overflow-x:auto' }, el('table', { class: 't' }, el('thead', {}, el('tr', {}, head.map((h) => el('th', {}, h)))), el('tbody', {}, rows.map((r) => el('tr', {}, r.map((c) => el('td', { style: 'white-space:pre-wrap' }, String(c))))))));
    const body = (e) => plain(e.rule.body.map((g) => D.showGoal(g, e.env)).join(', ')), head = (e) => plain(D.showRow(e.rule.head.rel, e.row));
    function logOf(w, step) {                       // what the method did in one update, as lines
      const out = []; for (const e of step.events[w]) {
        if (e.kind === 'round') out.push(`${e.up ? 'added' : 'taken out'}: ${Object.entries(e.changes).flatMap(([rel, rows]) => rows.map((r) => plain(D.showRow(rel, r)))).join(' ')}`);
        else if (e.kind === 'match') out.push(`   ${body(e)} → ${head(e)}`); else if (e.kind === 'count') out[out.length - 1] += `   count ${e.n}`;
        else if (e.kind === 'search') out.push(`   ${w === 'by height' ? 'another match' : 'a match'} for ${plain(D.showRow(e.rel, e.row))}? ${e.rule ? 'yes: ' + body(e) : 'no'}`); else if (e.kind === 'weigh') out.push(`round ${e.round}: ${body(e)} → ${head(e)} ${sign(e.n)}`);
      } return out;
    }
    function paint() {
      if (view === 'Goals') { res.replaceChildren(el('p', {}, 'Five tasks. Each is ticked when your program and your updates do it.'), el('ul', { class: 'goals' }, goals.map((g, i) => el('li', { class: won.has(i) ? 'ok' : '', html: `<span>${it(g.t)}</span>` })))); return; }
      if (!cur) { res.replaceChildren(dim('Correct the program or the updates to see results.')); return; } const out = [], w = way.value, { p, st, steps } = cur;
      if (view !== 'Kept' && !steps.length) { res.replaceChildren(dim('Write an update above, for example + edge(a,b).')); return; }
      if (view === 'Log') steps.forEach((q, i) => {
        const c = q.cost[w], lines = logOf(w, q), lost = q.lost, gain = q.won; out.push(el('h4', {}, `${i + 1}.  ${q.text}`), el('p', {}, `${num(c.matches)} rule match${c.matches === 1 ? '' : 'es'}${c.searches ? `, ${num(c.searches)} search${c.searches === 1 ? '' : 'es'}` : ''}. ${lost.length || gain.length ? `In the right result, ${lost.length} derived row${lost.length === 1 ? ' is' : 's are'} gone and ${gain.length} ${gain.length === 1 ? 'is' : 'are'} new.` : 'No derived row changes.'}`));
        if (w === 'count proofs' && q.wrong) out.push(el('p', { class: 'bad' }, `False rows after this update: ${q.wrong}`), chips(q.false, 'on'));
        if (!q.change.add.length && !q.change.remove.length) out.push(dim('Nothing to do: the input has these rows already, or does not have them.')); else if (w === 'recompute') out.push(dim('All rows were derived anew.')); else out.push(el('pre', { style: 'margin-top:8px;max-height:260px;overflow:auto' }, lines.slice(0, 120).join('\n') + (lines.length > 120 ? `\n… and ${lines.length - 120} more lines` : '')));
      });
      else if (view === 'Compare') { out.push(el('p', {}, 'Units of work for each update: rule matches and searches.'), table(['method', ...steps.map((_, i) => `update ${i + 1}`)], ways.map((x) => [x === 'recompute' ? 'start again' : x, ...steps.map((q) => num(q.cost[x].total) + (x === 'count proofs' && q.wrong ? ` (${q.wrong} false)` : ''))])), el('p', { class: 'dim', style: 'margin-top:14px' }, 'Derived rows taken out, and how many of them were lost in the end.'), table(['method', ...steps.map((_, i) => `update ${i + 1}`)], [['delete and rederive', ...steps.map((q) => `${q.out['delete and rederive'].length}, lost ${q.lost.length}`)], ['by height', ...steps.map((q) => `${q.out['by height'].length}, lost ${q.lost.length}`)]])); }
      else {
        const s = st[w], k = I.kept(s, w); out.push(table(['kept by', 'input rows', 'derived rows', 'numbers', 'items in all'], ways.map((x) => { const q = I.kept(st[x], x); return [x === 'recompute' ? 'start again' : x, q.input, q.derived, q.extra, q.total]; })), el('h4', {}, w === 'recompute' ? 'start again' : w)); void k;
        for (const rel of p.derived) { const rows = [...s.db.get(rel)].slice(0, 60), t = JSON.stringify; if (!rows.length) continue; const spread = (table, row) => table.get(rel).map((c, r) => c && c.weight(row) ? `round ${r}: ${c.weight(row)}` : '').filter(Boolean).join(', '); out.push(table(w === 'weights by round' ? ['row', 'known from', 'weights of its matches'] : w === 'count proofs' ? ['row', 'count'] : w === 'by height' ? ['row', 'height'] : ['row'], rows.map((row) => { const n = plain(D.showRow(rel, row)); return w === 'weights by round' ? [n, `round ${s.before.known.get(rel).findIndex((c) => c && c.weight(row))}`, spread(s.before.found, row)] : w === 'count proofs' ? [n, s.counts.get(rel).get(t(row))] : w === 'by height' ? [n, s.heights.get(rel).get(t(row))] : [n]; }))); }
      }
      res.replaceChildren(...out);
    }
    const kept = store.get('incremental'); if (kept?.p) { const k = ex[kept.ex] ? kept.ex : 'an edge comes and goes'; sel.value = k; hint.innerHTML = '<b>Try it.</b> ' + it(ex[k].t); ed.value = kept.p; up.value = kept.u || ''; way.value = ways.includes(kept.m) ? kept.m : ways[0]; go(); } else load({ ex: 'an edge comes and goes' });
    return { load };
  },
});
