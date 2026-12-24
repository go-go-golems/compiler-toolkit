// The join bench: a program, the plan of one of its rules, all orders of its goals, what semijoins remove, and seven ways to run it.
Book.playground('joins', {
  ch: 13, title: 'Join bench', short: 'Joins',
  examples: {
    'pages near a new page': { t: 'Open Orders. Then add `new(h).` Which orders become more expensive, and does the planner still begin with `new(Z)`?', p: '% every page links to h and back\n' + J13.site.map((r, i) => `link(${r.join(',')}).${i % 4 === 3 ? '\n' : ' '}`).join('') + 'new(c).\n\nnear(X,Z) :- link(X,Y), link(Y,Z), new(Z).\n' },
    'rings of links': { t: 'Open Compare. Then delete the last line of facts, which holds the links that do not touch h. What does the ring rule cost now, and how many matches are left?', p: '% twelve pages and a home page h\n' + ((l) => l.filter((r) => r.includes('h')).map((r, i) => `link(${r.join(',')}).${i % 4 === 3 ? '\n' : ' '}`).join('') + l.filter((r) => !r.includes('h')).map((r) => `link(${r.join(',')}).`).join(' '))(J13.hub(12)) + '\n\nring(X,Y,Z) :- link(X,Y), link(Y,Z), link(Z,X).\n' },
    'bus, train, ferry': { t: 'Open Semijoins and see which rows are left. Then add `bus(a9,v1).` Which rows survive now?', p: Object.entries(J13.trip(6)).map(([k, l]) => l.map((r, i) => `${k}(${r.join(',')}).${i % 4 === 3 || i === l.length - 1 ? '\n' : ' '}`).join('')).join('') + '\nroute(A,D) :- bus(A,B), train(B,C), ferry(C,D).\n' },
    'two goals that look alike': { t: 'The planner takes `link(X,Y)` before `by(X,P)`. See what that costs in Orders. Then exchange the two goals in the rule and look again.', p: 'front(h).\n' + J13.hub(8).map((r, i, l) => `link(${r.join(',')}).${i % 4 === 3 || i === l.length - 1 ? '\n' : ' '}`).join('') + 'by(h,ann). ' + J13.hub(8).filter((r) => r[1] === 'h').map((r, i) => `by(${r[0]},bob).${i === 3 ? '\n' : ' '}`).join('') + '\nby(z1,bob). by(z2,bob). by(z3,bob). by(z4,bob). by(z5,bob).\nby(z6,bob). by(z7,bob). by(z8,bob). by(z9,bob). by(z10,bob).\nreads(ann,c). reads(ann,z1). reads(bob,a). reads(bob,b).\nreads(bob,d). reads(bob,e). reads(bob,p6). reads(bob,p7).\n\nseen(Y) :- front(X), link(X,Y), by(X,P), reads(P,Y).\n' },
    'paths on a chain': { t: 'Open Compare. Which method pays for its preparation again in every round? Then replace `edge(Z,Y)` by `path(Z,Y)` and look at the row for the planned index join.', p: Array.from({ length: 19 }, (_, i) => `edge(n${i},n${i + 1}).${i % 3 === 2 ? '\n' : ' '}`).join('') + '\n\npath(X,Y) :- edge(X,Y).\npath(X,Y) :- path(X,Z), edge(Z,Y).\n' },
    'a circle of four goals': { t: 'Pairs of people who were in the same two shops. The goals form a circle, and everyone goes to the market. Open Compare: the triejoin gains little here. Look at the number of rule matches. Why can no method do much better?', p: Array.from({ length: 10 }, (_, i) => `was(p${i},market). was(p${i},shop${i % 5}).${i % 2 ? '\n' : ' '}`).join('') + '\nboth(P,Q,S,T) :- was(P,S), was(Q,S), was(P,T), was(Q,T).\n' },
    empty: { t: 'Your own rule and facts. The bench matches the rule you choose once, against all rows that the program derives.', p: '' },
  },
  goals: [
    { t: 'Write a rule and facts for which the order as written costs at least 20 times as much as the planner\'s order.', run: ({ written, mine }) => written.work >= 20 * mine.work },
    { t: 'Write a rule for which the planner\'s order costs at least twice as much as the best order.', run: ({ all, mine }) => all && mine.work >= 2 * all[0].work },
    { t: 'Write a rule for which semijoins and the join after them together cost less than half as much as the best order.', run: ({ all, semi }) => all && semi().total * 2 < all[0].work },
    { t: 'With at most 25 links, let `ring(X,Y,Z) :- link(X,Y), link(Y,Z), link(Z,X)` have 125 matches.', run: ({ rule, db, mine }) => /^link\(X,Y\), link\(Y,Z\), link\(Z,X\)$/.test(rule.body.map((g) => Datalog.showGoal(g)).join(', ')) && db.get('link').size <= 25 && mine.matches === 125 },
    { t: 'Write a rule and facts for which Leapfrog Triejoin does less than half of the work of every pairwise order.', run: ({ all, leap }) => all && leap().work * 2 < all[0].work },
  ],
  // everything about one rule, matched once against the finished relations; the checks use it as well
  looks(rule, db, { maxTests = 400000 } = {}) {
    const body = rule.body, sources = body.map((g) => db.get(g.rel)), ids = body.map((_, i) => i), memo = (f) => { let v; return () => v ||= f(); };
    const cost = (o) => { try { return Joins.explain(body, sources, o, maxTests); } catch { return { order: o || ids, work: Infinity, steps: [], matches: NaN }; } }, written = cost(ids), mine = cost();
    return {
      rule, body, sources, db, written, mine, all: body.length <= 5 && mine.work < 60000 ? J13.perms(ids).map(cost).sort((a, b) => a.work - b.work) : null,
      semi: memo(() => { const r = Joins.measure(() => Joins.reduce(body, sources)), x = Joins.explain(body, r.result, undefined, maxTests); return { rows: r.result, cost: r.work, join: x.work, total: r.work + x.work }; }),
      leap: memo(() => Joins.measure(() => [...Joins.triejoin(body, sources)], maxTests)),
    };
  },
  mount(root) {
    const { el, editor, debounce, seg, store, svg, mini } = UI, D = Datalog, J = Joins, ex = this.examples, goals = this.goals, looks = this.looks, won = new Set(store.get('joins-goals') || []), it = (s) => mini(s).replace(/\*([^*]+)\*/g, '<i>$1</i>'), num = (n) => n === Infinity ? 'over the limit' : n.toLocaleString('en-US'), shipped = new Set(Object.values(ex).map((e) => e.p.trim()));
    let view = 'Plan', cur = null, pick = 0; const LIM = { max: 20000, maxTests: 400000 };
    const msg = el('div', { class: 'msg', role: 'status' }), res = el('div', { class: 'res' }), hint = el('div', { class: 'try' }), ed = editor('', { change: debounce(() => go(), 250) });
    const sel = el('select', { class: 'field', id: 'jn-ex', on: { change: (e) => load({ ex: e.target.value }) } }, Object.keys(ex).map((k) => el('option', {}, k))), which = el('select', { class: 'field', id: 'jn-rule', on: { change: (e) => { pick = +e.target.value; study(); } } }), tabs = seg(['Plan', 'Orders', 'Semijoins', 'Compare', 'Goals'], view, (v) => { view = v; paint(); });
    root.append(el('div', { class: 'row' }, el('label', { for: 'jn-ex' }, 'Example'), el('span', { class: 'grow' }, sel)), hint, ed.box, el('div', { class: 'row' }, el('label', { for: 'jn-rule' }, 'Rule'), el('span', { class: 'grow' }, which)), msg, el('div', { class: 'row' }, tabs), res);
    function load({ ex: name }) { const k = ex[name] ? name : 'pages near a new page'; sel.value = k; ed.value = ex[k].p; hint.innerHTML = '<b>Try it.</b> ' + it(ex[k].t); pick = 0; go(true); }
    const fail = (e) => { cur = null; ed.error(e.line); msg.className = 'msg bad'; msg.textContent = (e.line ? `Line ${e.line}: ` : '') + e.message; };
    function go(last) {
      store.set('joins', { ex: sel.value, p: ed.value });
      try { const p = D.program(ed.value); if (p.rules.some((r) => r.body.length > 8)) throw new D.Problem('at most 8 goals in a body here', p.rules.find((r) => r.body.length > 8).line); const run = J.run(p, 'index, planned', { ...LIM, keep: false }); cur = { p, run }; ed.error(0); if (last) pick = p.rules.length - 1; pick = Math.max(0, Math.min(pick, p.rules.length - 1)); which.replaceChildren(...p.rules.map((r, i) => el('option', { value: i }, r.text.replace(/\s+/g, ' ')))); which.value = String(pick); }
      catch (e) { fail(e); paint(); return; }
      study();
    }
    function study() {                              // everything about the chosen rule, matched once against the finished relations
      const { p, run } = cur; msg.className = 'msg'; if (!p.rules.length) { cur.rule = null; msg.textContent = 'There is no rule yet.'; paint(); return; }
      Object.assign(cur, looks(p.rules[pick], run.db, LIM)); const { mine, written, all } = cur;
      msg.innerHTML = `<span class="stats"><span><b>${num(mine.matches)}</b> rule matches</span><span>planner <b>${num(mine.work)}</b></span><span>as written <b>${num(written.work)}</b></span>${all ? `<span>best <b>${num(all[0].work)}</b></span>` : ''}</span>`;
      if (!shipped.has(ed.value.trim())) goals.forEach((g, i) => { if (won.has(i)) return; try { if (mine.matches > 0 && g.run(cur)) { won.add(i); store.set('joins-goals', [...won]); UI.toast('Goal reached. See the Goals tab.'); } } catch { /* not yet */ } });
      paint();
    }
    const table = (head, rows, cls = () => '') => el('table', { class: 't' }, el('thead', {}, el('tr', {}, head.map((h) => el('th', {}, h)))), el('tbody', {}, rows.map((r, i) => el('tr', { class: cls(i) }, r.map((c) => el('td', { style: 'white-space:pre-wrap' }, String(c))))))), dim = (t) => el('p', { class: 'dim' }, t), names = (o) => o.map((i) => D.showGoal(cur.body[i])).join(', ');
    function paint() {
      if (view === 'Goals') { res.replaceChildren(el('p', {}, 'Five tasks. Each is ticked when the chosen rule does it. The examples themselves do not count.'), el('ul', { class: 'goals' }, goals.map((g, i) => el('li', { class: won.has(i) ? 'ok' : '', html: `<span>${it(g.t)}</span>` })))); return; }
      if (!cur || !cur.rule) { res.replaceChildren(dim(cur ? 'Write a rule to see its plan.' : 'Change the program to see results.')); return; } const out = [], { mine, body } = cur;
      if (view === 'Plan') {
        const how = (s) => s.how === 'scan' ? 'all rows' : s.how === 'check' ? 'is it a row?' : `look up ${s.goal.args.filter((_, c) => s.columns.includes(c)).map((t) => t.var || D.showValue(t.value)).join(', ')}`;
        out.push(el('h4', {}, 'The planner’s order'), table(['goal', 'how', 'guess', 'lookups', 'row tests', 'fit'], mine.steps.map((s) => [D.showGoal(s.goal), how(s), s.how === 'check' ? '–' : s.guess < 10 ? Math.round(s.guess * 10) / 10 : Math.round(s.guess), num(s.lookups), num(s.rows), num(s.fits)])), dim('guess: rows expected for one lookup. fit: partial matches after this goal.'));
        const x = J.pairwisePlan(mine.order.map((i) => body[i])); out.push(el('h4', {}, 'Leapfrog Triejoin'), el('p', {}, `Takes the variables in the order ${J.variableOrder(body, cur.sources.map(J.sizeOf)).join(', ') || '(none)'}.`)); if (!x.length) out.push(dim('The body has no variables.'));
      } else if (view === 'Orders') {
        if (!cur.all) out.push(dim(body.length > 5 ? 'More than five goals: there are too many orders to try them all.' : 'The join is too large to try every order.')); else { const l = cur.all, show = l.length <= 14 ? l : [...l.slice(0, 10), ...l.slice(-3)], same = (o) => o.order.join() === mine.order.join(); out.push(table(['', 'order', 'partial matches', 'work'], show.map((o) => [`${same(o) ? 'planner' : ''}${same(o) && o.order.every((q, i) => q === i) ? ', ' : ''}${o.order.every((q, i) => q === i) ? 'as written' : ''}`, names(o.order), o.steps.map((s) => s.fits).join(' → '), num(o.work)]), (i) => same(show[i]) ? 'cur' : '')); if (show.length < l.length) out.push(dim(`The ten cheapest and the three most expensive of ${l.length} orders.`)); }
      } else if (view === 'Semijoins') {
        try { if (body.length < 2) { res.replaceChildren(dim('The body has one goal, so there is nothing to compare it with.')); return; } const s = cur.semi(), rowsOf = (i) => [...cur.sources[i]]; body.forEach((g, i) => { const kept = new Set(s.rows[i].map((r) => JSON.stringify(r))), all = rowsOf(i); out.push(el('h4', { style: 'font-family:var(--code);font-weight:400' }, `${D.showGoal(g)}   ${s.rows[i].length} of ${all.length} rows are left`), el('div', { class: 'facts' }, all.sort((a, b) => kept.has(JSON.stringify(b)) - kept.has(JSON.stringify(a))).slice(0, 30).map((r) => el('span', { class: 'fact' + (kept.has(JSON.stringify(r)) ? ' on' : ''), style: kept.has(JSON.stringify(r)) ? '' : 'text-decoration:line-through;color:var(--ink-2)' }, r.map(D.showValue).join(','))), all.length > 30 ? el('span', { class: 'fact' }, `and ${all.length - 30} more`) : null)); }); out.push(el('p', {}, `The two passes cost ${num(s.cost)}, the join of what is left ${num(s.join)}. Together ${num(s.total)}, against ${num(mine.work)} without semijoins.`)); } catch (e) { out.push(el('p', { class: 'bad' }, e.message)); }
      } else {
        const list = Object.keys(J.ways).map((w) => { try { return [w, J.run(cur.p, w, { ...LIM, keep: false }).count]; } catch { return [w, null]; } }), max = Math.max(1, ...list.map(([, c]) => c ? c.work : 0)); let o = ''; list.forEach(([w, c], i) => { const y = 16 + i * 34, W = c ? Math.max(2, c.work / max * 310) : 310; o += V.text(4, y, w, 'b', { size: 12 }) + V.rect(4, y + 6, W, 12, !c ? 'f-fill hair' : /leap/.test(w) ? 'f-acc' : 'f-ink') + V.text(12 + W, y + 16, c ? num(c.work) : 'over the limit', 'b', { size: 12 }); });
        const same = new Set(list.filter(([, c]) => c).map(([, c]) => c.matches)).size === 1; out.push(el('h4', {}, 'Work for the whole program'), svg(V.svg(16 + list.length * 34, o, 400)), table(['', 'lookups or moves', 'row tests', 'rows filed'], list.map(([w, c]) => c ? [w, num(c.lookups), num(c.tests), num(c.filed)] : [w, '–', '–', '–'])), dim(same ? `All that finished make the same ${num(list.find(([, c]) => c)[1].matches)} rule matches.` : 'The numbers of rule matches differ. That would be an error in the engine.'));
      }
      res.replaceChildren(...out);
    }
    const kept = store.get('joins'); if (kept?.p) { const k = ex[kept.ex] ? kept.ex : 'pages near a new page'; sel.value = k; hint.innerHTML = '<b>Try it.</b> ' + it(ex[k].t); ed.value = kept.p; go(true); } else load({ ex: 'pages near a new page' });
    return { load };
  },
});
