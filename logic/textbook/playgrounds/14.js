// The storage bench: a program, the searches of its rules and the orders that serve them, a structure for each relation, and one rule matched by many threads.
Book.playground('storage', {
  ch: 14, title: 'Storage bench', short: 'Storage',
  examples: {
    'six statements': { t: 'Open Searches. Then add the rule `alias(P,Q) :- pts(P,O), pts(Q,O).` Does `pts` need another order for it?', p: '% head = new Node()    tail = head    item = new Node()\n% tail.next = item     tail = item    cur = head.next\nnew(head,n0).  new(item,n1).\ncopy(tail,head).  copy(tail,item).\nstore(tail,next,item).\nload(cur,head,next).\n\n' + J14.rules },
    'one queue of 12 items': { t: 'Open Structures and choose the dense trie for `field`. What happens to its memory? Then choose it for `pts` too.', p: J14.queues([12]) + '\n' + J14.rules },
    'one long queue, five short ones': { t: 'Open Threads and choose rule 3. The first goal is `pts(Q,R)`. Divide its rows by the first column, then by the second.', p: J14.queues([24, 2, 2, 2, 2, 2]) + '\n' + J14.rules.replace('load(P,Q,F), pts(Q,R)', 'pts(Q,R), load(P,Q,F)') },
    'a poor order': { t: 'Open Threads and choose rule 3. How many threads make the order as written faster than one thread on the planner\'s order? Then take six queues away and look again.', p: J14.queues(Array(12).fill(3)) + '\n' + J14.rules.replace('pts(Q,R), field(R,F,O).', 'field(R,F,O), pts(Q,R).') },
    'names that are the same': { t: 'Open Structures. With a B-tree, `same` holds the rows of `copy` and nothing more. Choose the equivalence relation for it, and compare the number of rows, also in `linked`.', p: J14.queues([10]).replace(/copy\(cur,head\)\. load\(.*?\)\./, 'copy(cur,head).') + '\nsame(P,Q) :- copy(P,Q).\nlinked(P) :- same(head,P).\n' },
    'five searches of one relation': { t: 'Open Searches: five searches of `r`, two orders. Now add the rule `byAD(B) :- ad(A,D), r(A,B,C,D).` How many orders are needed now, and which search is to blame?', p: '% a relation with four columns A, B, C, D\n' + Array.from({ length: 24 }, (_, i) => `r(a${i % 4},b${i % 3},c${i % 5},d${i}).${i % 4 === 3 ? '\n' : ' '}`).join('') + 'a(a1).  c(c1).  ab(a1,b1).  ac(a1,c1).  abc(a1,b1,c0).\nad(a1,d5).\n\nbyA(D) :- a(A), r(A,B,C,D).\nbyC(D) :- c(C), r(A,B,C,D).\nbyAB(D) :- ab(A,B), r(A,B,C,D).\nbyAC(D) :- ac(A,C), r(A,B,C,D).\nbyABC(D) :- abc(A,B,C), r(A,B,C,D).\n' },
    empty: { t: 'Your own program. The constants are numbered before the run, so every structure can hold them.', p: '' },
  },
  goals: [
    { t: 'Write a program with a relation that is searched in at least four ways, all of them served by two orders.', run: ({ searches, orders }) => [...searches].some(([n, l]) => l.length >= 4 && orders.get(n).length === 2) },
    { t: 'Let the program derive a relation with at least 100 rows for which a dense trie needs less than a third of the memory of a B-tree.', run: ({ p, rows, memory }) => [...p.derived].some((n) => rows(n) >= 100 && memory(n, 'dense trie') * 3 < memory(n, 'B-tree')) },
    { t: 'Now a relation with at least 60 rows for which the dense trie needs more than four times the memory of a B-tree.', run: ({ p, rows, memory }) => [...p.arity.keys()].some((n) => rows(n) >= 60 && memory(n, 'dense trie') > 4 * memory(n, 'B-tree')) },
    { t: 'Write a rule that takes one thread at least 500 ticks, and that 16 workers match less than 1.5 times as fast if its first goal is divided by the first column.', run: ({ p, time }) => p.rules.some((r, i) => { const one = time(i, 'as written', 'free', 1); return one >= 500 && one < 1.5 * time(i, 'as written', '0', 16); }) },
    { t: 'Write a rule that takes 8 threads in the order as written longer than one thread in the planner\'s order.', run: ({ p, time }) => p.rules.some((r, i) => time(i, 'as written', 'free', 8) > time(i, 'the planner’s order', 'free', 1)) },
  ],
  // everything about a program; the checks use it as well. kinds: relation -> structure
  looks(text, kinds = {}, limit = 300000) {
    const S = Storage, p = S.encode(text), guard = (f) => { const keep = Datalog.count.max; Datalog.count.tests = 0; Datalog.count.max = limit; try { return f(); } finally { Datalog.count.max = keep; } }, memo = {}, once = (k, f) => memo[k] ||= f(), x = S.run(text, { kind: (n) => kinds[n] || 'B-tree', limit }), eq = Object.values(kinds).includes('equivalence');
    if ([...x.db.values()].reduce((n, r) => n + r.size, 0) > 60000) throw new Datalog.Problem('more than 60,000 rows are too many for this bench');
    return {
      p, x, searches: S.searches(p), orders: x.orders, versions: S.versionsOf(p), rows: (n) => x.db.get(n).size, eq,
      memory: (n, kind) => once('m' + n + kind, () => { const r = S.relationOf(kind, x.orders)(n, p.arity.get(n)); for (const row of x.db.get(n)) r.add(row); if (kind === 'hash table') for (const s of S.searches(p).get(n)) r.table(s); return r.lines(); }),
      total: (kind) => once('t' + kind, () => S.run(text, { kind, limit }).count.lines),
      // ticks for rule i, matched once against the finished relations; how: 'free', or the number of a column of the first goal
      time: (i, order, how, threads, insert) => once(['r', i, order, how, threads, insert].join(), () => guard(() => {
        const rule = p.rules[i], from = rule.body.map((g) => x.db.get(g.rel)), o = order === 'as written' ? rule.body.map((_, k) => k) : Joins.chooseOrder(rule.body, from.map((r) => r.size)), body = o.map((k) => rule.body[k]), sources = o.map((k) => from[k]);
        once('warm' + i + o, () => { for (const _ of Joins.indexJoin(body, sources)); return 1; }); const db = new Map([...x.db].map(([n, r]) => [n, new S.Merging(r)])); db.set('out ', new S.Merging(S.relationOf('B-tree')('out ', rule.head.args.length)));
        return S.matchParallel({ ...rule, body, head: { ...rule.head, rel: 'out ' } }, body.map(() => 'all'), db, { threads, insert: S.inserts[insert || 'a version in every node'], how: how === 'free' ? 'in turn' : S.partition([...sources[0]], threads, +how) }).ticks;
      })),
      first: (i, order) => { const r = p.rules[i], o = order === 'as written' ? r.body.map((_, k) => k) : Joins.chooseOrder(r.body, r.body.map((g) => x.db.get(g.rel).size)); return o.map((k) => r.body[k]); },
    };
  },
  mount(root) {
    const { el, editor, debounce, seg, store, svg, mini } = UI, S = Storage, D = Datalog, ex = this.examples, goals = this.goals, looks = this.looks, won = new Set(store.get('storage-goals') || []), it = (s) => mini(s), num = (n) => n.toLocaleString('en-US'), shipped = new Set(Object.values(ex).map((e) => e.p.trim()));
    let view = 'Searches', cur = null, kinds = {}, pick = 0, order = 'as written', how = 'free', lock = 'a version in every node'; const KIND = ['B-tree', 'sorted array', 'hash table', 'dense trie', 'equivalence relation'], TH = [1, 2, 4, 8, 16, 32];
    const msg = el('div', { class: 'msg', role: 'status' }), res = el('div', { class: 'res' }), hint = el('div', { class: 'try' }), ed = editor('', { change: debounce(() => go(), 250) });
    const sel = el('select', { class: 'field', id: 'st-ex', on: { change: (e) => load({ ex: e.target.value }) } }, Object.keys(ex).map((k) => el('option', {}, k))), tabs = seg(['Searches', 'Structures', 'Threads', 'Goals'], view, (v) => { view = v; paint(); });
    root.append(el('div', { class: 'row' }, el('label', { for: 'st-ex' }, 'Example'), el('span', { class: 'grow' }, sel)), hint, ed.box, msg, el('div', { class: 'row' }, tabs), res);
    const start = 'six statements';
    function load({ ex: name }) { const k = ex[name] ? name : start; sel.value = k; ed.value = ex[k].p; hint.innerHTML = '<b>Try it.</b> ' + it(ex[k].t); kinds = {}; pick = /queue|poor/.test(k) ? 2 : 0; order = 'as written'; how = 'free'; go(); }
    function go() {
      store.set('storage', { ex: sel.value, p: ed.value, kinds });
      try { const p = D.program(ed.value); for (const n of Object.keys(kinds)) if (!p.arity.has(n) || kinds[n] === 'equivalence relation' && p.arity.get(n) !== 2) delete kinds[n]; cur = looks(ed.value, Object.fromEntries(Object.entries(kinds).map(([n, k]) => [n, k === 'equivalence relation' ? 'equivalence' : k]))); ed.error(0); pick = Math.max(0, Math.min(pick, p.rules.length - 1)); }
      catch (e) { cur = null; ed.error(e.line); msg.className = 'msg bad'; msg.textContent = (e.line ? `Line ${e.line}: ` : '') + e.message; paint(); return; }
      const all = [...cur.p.arity.keys()], c = cur.x.count; msg.className = 'msg'; if (!all.length) msg.textContent = 'There is no clause yet.'; else msg.innerHTML = `<span class="stats"><span><b>${num(all.reduce((n, r) => n + cur.rows(r), 0))}</b> rows</span><span><b>${num(c.lines)}</b> lines touched</span><span><b>${num(c.stored)}</b> lines of memory</span></span>`;
      if (all.length && !shipped.has(ed.value.trim()) && !Object.keys(kinds).length) goals.forEach((g, i) => { if (won.has(i)) return; try { if (g.run(cur)) { won.add(i); store.set('storage-goals', [...won]); UI.toast('Goal reached. See the Goals tab.'); } } catch { /* not yet */ } });
      paint();
    }
    const table = (head, rows, cls = () => '') => el('table', { class: 't' }, el('thead', {}, el('tr', {}, head.map((h) => el('th', {}, h)))), el('tbody', {}, rows.map((r, i) => el('tr', { class: cls(i) }, r.map((c) => el('td', { style: 'white-space:pre-wrap' }, c instanceof Node ? c : String(c))))))), dim = (t) => el('p', { class: 'dim' }, t);
    const choose = (id, label, list, value, set) => el('div', { class: 'row' }, el('label', { for: id }, label), el('span', { class: 'grow' }, el('select', { class: 'field', id, on: { change: (e) => { set(e.target.value); paint(); } } }, list.map(([v, t]) => el('option', v === value ? { value: v, selected: 'selected' } : { value: v }, t)))));
    const cols = (s) => s.map((c) => c + 1).join(',');
    function paint() {
      if (view === 'Goals') { res.replaceChildren(el('p', {}, 'Five tasks. Each is ticked when your program does it with B-trees for all relations. The examples themselves do not count.'), el('ul', { class: 'goals' }, goals.map((g, i) => el('li', { class: won.has(i) ? 'ok' : '', html: `<span>${it(g.t)}</span>` })))); return; }
      if (!cur || !cur.p.arity.size) { res.replaceChildren(dim(cur ? 'Write a program to see its searches.' : 'Change the program to see results.')); return; } const out = [], { p } = cur;
      try {
        if (view === 'Searches') {
          const names = [...p.arity.keys()], total = names.reduce((n, r) => n + cur.searches.get(r).length, 0), kept = names.reduce((n, r) => n + (cur.searches.get(r).length ? cur.orders.get(r).length : 0), 0);
          out.push(el('p', {}, total ? `${total} searches in all, served by ${kept} order${kept === 1 ? '' : 's'}. Columns are numbered from 1.` : 'No rule searches a relation by some of its columns.'), table(['relation', 'searched by', 'orders kept'], names.map((n) => [`${n}/${p.arity.get(n)}`, cur.searches.get(n).map(cols).join('\n') || '–', cur.orders.get(n).map(cols).join('\n')])));
          if (p.rules.length) out.push(el('h4', {}, 'The plan of every rule version'), table(['rule', 'goals, in the order of matching'], cur.versions.slice(0, 40).map(({ rule, version }) => [rule.n, S.deltaFirst(rule, version).map((i) => D.showGoal(cur.x.program.rules[rule.n - 1].body[i]).replace(/\b\d+\b/g, (d) => D.showValue(p.names[+d])) + (version[i] === 'all' ? '' : ` ${version[i]}`)).join(', ')])));
        } else if (view === 'Structures') {
          out.push(table(['relation', 'rows', 'structure', 'memory'], [...p.arity.keys()].map((n) => { const s = el('select', { class: 'field', style: 'width:142px', 'aria-label': `structure for ${n}`, on: { change: (e) => { kinds[n] = e.target.value; if (kinds[n] === 'B-tree') delete kinds[n]; go(); } } }, KIND.filter((k) => k !== 'equivalence relation' || p.arity.get(n) === 2).map((k) => el('option', k === (kinds[n] || 'B-tree') ? { selected: 'selected' } : {}, k))); return [n, num(cur.rows(n)), s, num(cur.x.db.get(n).lines())]; })), dim('Memory is counted in cache lines, for all orders of the relation together.'));
          if (cur.eq) out.push(dim('An equivalence relation adds rows that no rule has found. So this program means more than it did with a B-tree.')); else { const list = S.kinds.map((k) => [k, cur.total(k)]), top = Math.max(...list.map((q) => q[1]), 1); let o = ''; list.forEach(([k, v], i) => { const y = 16 + i * 34, w = Math.max(2, v / top * 300); o += V.text(4, y, `${k} for every relation`, 'b', { size: 12 }) + V.rect(4, y + 6, w, 12, v === Math.min(...list.map((q) => q[1])) ? 'f-acc' : 'f-ink') + V.text(12 + w, y + 16, num(v), 'b', { size: 12 }); }); out.push(el('h4', {}, 'Lines touched in the whole run'), svg(V.svg(16 + list.length * 34, o, 400)), dim('The rules hand out many rows in rising order. That is the best case for a sorted array: a row that belongs at the end moves nothing.')); }
        } else {
          if (!p.rules.length) { res.replaceChildren(dim('There is no rule yet.')); return; } const rule = p.rules[pick], goal = cur.first(pick, order)[0]; if (how !== 'free' && +how >= goal.args.length) how = 'free';
          out.push(choose('st-rule', 'Rule', p.rules.map((r, i) => [String(i), r.text.replace(/\s+/g, ' ')]), String(pick), (v) => { pick = +v; }), choose('st-order', 'Order', [['as written', 'as written'], ['the planner’s order', 'the planner’s order']], order, (v) => { order = v; }), choose('st-how', 'Divide', [['free', 'each row to whoever is free'], ...goal.args.map((t, c) => [String(c), `by column ${c + 1} of ${goal.rel}${t.var ? `, ${t.var}` : ''}`])], how, (v) => { how = v; }), choose('st-lock', 'Insert with', Object.keys(S.inserts).map((k) => [k, k]), lock, (v) => { lock = v; }));
          const list = TH.map((t) => cur.time(pick, order, how, t, lock)), top = Math.max(...list, 1); let o = ''; list.forEach((v, i) => { const y = 14 + i * 22, w = Math.max(2, v / top * 230); o += V.text(4, y, `${TH[i]} thread${i ? 's' : ''}`, '', { size: 12 }) + V.rect(74, y - 10, w, 13, 'f-ink') + V.text(80 + w, y + 1, `${num(v)}${v && i ? `, ${(list[0] / v).toFixed(1)}×` : ''}`, 'b', { size: 12 }); });
          out.push(el('p', {}, `The rows of `, el('code', {}, goal.rel), ` are the outer loop: ${num(cur.x.db.get(goal.rel).size)} rows. The rule is matched once against the finished relations, and inserts into an empty B-tree.`), svg(V.svg(14 + TH.length * 22, o, 400)));
          const other = order === 'as written' ? 'the planner’s order' : 'as written', one = cur.time(pick, other, 'free', 1, lock); out.push(dim(`For comparison, one thread with ${other === 'as written' ? 'the order as written' : other} takes ${num(one)} ticks. A tick is one line read or written.`));
        }
      } catch (e) { out.push(el('p', { class: 'bad' }, e.message)); }
      res.replaceChildren(...out);
    }
    const kept = store.get('storage'); if (kept?.p) { const k = ex[kept.ex] ? kept.ex : start; sel.value = k; hint.innerHTML = '<b>Try it.</b> ' + it(ex[k].t); ed.value = kept.p; kinds = kept.kinds || {}; pick = /queue|poor/.test(k) ? 2 : 0; go(); } else load({ ex: start });
    return { load };
  },
});
