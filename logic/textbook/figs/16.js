// figs/16.js: the static figures and printed traces of Chapter 16, from the engine.
const GRAPH = 'edge(a,b).\nedge(b,c).\nedge(c,a).\nedge(c,d).\n', TABLE = ':- table path/2.\n', FIRST = 'path(X,Y) :- edge(X,Y).\npath(X,Y) :- path(X,Z), edge(Z,Y).\n', LAST = 'path(X,Y) :- edge(X,Y).\npath(X,Y) :- edge(X,Z), path(Z,Y).\n';
const ROADS = 'road(a,b,4).\nroad(a,c,1).\nroad(c,b,2).\nroad(b,d,1).\nroad(d,a,1).\n', DIST = ':- table dist(_,_,min).\ndist(X,Y,D) :- road(X,Y,D).\ndist(X,Y,D) :- dist(X,Z,A), road(Z,Y,B), D is A+B.\n';
const rowsOf = (t) => t ? t.rows.filter((r) => r !== null) : [], gives = (news, known, word) => [news.length ? news.join(', ') : '', known.length ? `${known.join(', ')} (${word})` : ''].filter(Boolean).join(', ') || 'nothing';

// one line for every step a reader would write down: the clauses, a goal that waits, an answer handed over
function steps(r, show = (x) => x, word = 'known') {
  const out = [], F = r.frames; let i = 0; const answers = () => { const news = [], known = []; while (i + 1 < F.length && F[i + 1].event === 'answer') { i++; (F[i].isNew ? news : known).push(show(F[i].row)); } return gives(news, known, word); };
  for (; i < F.length; i++) { const f = F[i], start = i; let what; if (f.event === 'call' && f.state === 'new') what = `the clauses are run: ${answers()}`; else if (f.event === 'wait') what = `a goal waits, with ${f.goal.rest} to do`; else if (f.event === 'feed') { const v = show(f.row); what = `${v} is handed over: ${answers()}`; } else if (f.event === 'complete') what = 'nothing is left to hand over'; else continue; out.push({ what, table: rowsOf(F[i].tables[0]).map(show), done: f.event === 'complete', start }); }
  return out;
}
const print = (list, w, head) => [head.padEnd(w + 6) + 'the table', ...list.map((s, i) => `${String(i + 1).padStart(3)}   ${s.what.padEnd(w)}${s.done ? 'complete' : s.table.join(', ')}`)].join('\n');

module.exports = {
  tb_memo: () => {
    const run = (memo) => Tabling.record(TABLE + GRAPH + FIRST, 'path(a,Q)', { memo, max: 12 }), now = run('now'), again = run('again'), out = [];
    const tell = (r) => { let depth = 0; for (const f of r.frames) { const pad = '  '; if (f.event === 'call') { if (depth === 4) { out.push(`${pad}and so on, without end`); return; } out.push(`${pad}path(a,_) is asked${depth ? ' again' : ''}${f.state === 'new' || r === again ? ': the clauses are run' : ''}`); depth++; } if (f.event === 'answer') out.push(`${pad}  answer ${f.row}${f.isNew ? '' : ', known'}`); if (f.event === 'read') out.push(`${pad}  its table hands out ${rowsOf(f.tables[0]).join(', ')}`); if (f.event === 'complete') out.push(`${pad}the clauses are finished. The table holds ${rowsOf(f.tables[0]).join(', ')}`); } };
    out.push('An unfinished table hands out what it has:'); tell(now); out.push('', 'An unfinished table is not used:'); tell(again); return out.join('\n');
  },
  tb_left: () => print(steps(Tabling.record(TABLE + GRAPH + FIRST, 'path(a,Q)')), 46, 'path(a,_)'),
  // the run with several tables: indented while the clauses of a goal are running
  tb_right: () => {
    const r = Tabling.record(TABLE + GRAPH + LAST, 'path(a,Q)'), F = r.frames, nameOf = new Map(r.tables.all.map((t) => [t.n, Tabling.showGoal(t.goal)[5]])), out = [], line = (what, f) => { const t = new Map(f.tables.map((x) => [nameOf.get(x.n), rowsOf(x).join(' ')])); out.push(`${String(out.length + 1).padStart(3)}  ${what.padEnd(62)}${['a', 'b', 'c'].map((c) => (t.get(c) || '').padEnd(9)).join('')}`.trimEnd()); };
    let depth = 0; for (let i = 0; i < F.length; i++) {
      const f = F[i], pad = '  '.repeat(depth), next = () => F[i + 1];
      if (f.event === 'call' && f.state === 'new') { const got = []; while (next().event === 'answer') got.push(F[++i].row); let done = ''; if (next().event === 'complete' && next().done.length === 1) { i++; done = ', complete'; } line(`${pad}${depth ? 'asks' : 'the query asks'} for path(${nameOf.get(f.table)},_), new: ${got.length ? `its clauses give ${got.join(', ')}` : 'no answers'}${done}`, F[i]); if (!done) depth++; }
      else if (f.event === 'call') { while (next().event === 'unite') i++; const w = F[++i].goal; line(`${pad}asks for path(${nameOf.get(w.source)},_), open: waits for it, works for ${nameOf.get(w.into)}`, F[i]); }
      else if (f.event === 'wait') { depth--; line(`${'  '.repeat(depth)}table ${nameOf.get(f.goal.source)} is still open: the call waits for it, works for ${nameOf.get(f.goal.into)}`, f); }
      else if (f.event === 'feed') { const g = F[++i]; line(`answer ${f.row}, from table ${nameOf.get(f.goal.source)} to table ${nameOf.get(f.goal.into)}: ${g.isNew ? 'new' : 'known'}`, g); }
      else if (f.event === 'complete') line(`nothing is left to hand over: ${f.done.map((n) => nameOf.get(n)).join(', ')} complete`, f); else throw new Error(f.event);
    } return [`${' '.repeat(5)}${'what happens'.padEnd(62)}${['table a', 'b', 'c'].map((c) => c.padEnd(9)).join('')}`.trimEnd(), ...out].join('\n');
  },
  tb_dist: () => print(steps(Tabling.record(ROADS + DIST, 'dist(a,Y,D)'), (s) => s.replace(', ', ' '), 'no better'), 58, 'dist(a,_,_)'),

  tb_chain: () => {
    const box = (x, w, title, goals, cls) => V.rect(x, 58, w, 50, `${cls} ink`) + V.text(x + 10, 74, title, 'mut', { size: 11 }) + V.code(x + 10, 94, goals, 'b', { size: 12 }), go = (x) => V.line(x, 83, x + 18, 83, 'ink', { arrow: true });
    const r = Tabling.load('price(Y) :- shift(number(X)), Y is X * 3.\nbill(T) :- price(Y), T is Y + 1.', 'reset(bill(T), number(N), Rest)'); r.machine.next(); const [p, b] = Tabling.partsOf(r.machine, L.deref(r.machine.values(r.vars).at(-1))).map((q) => q.goals.map(Tabling.write).join(', '));
    return V.svg(142, box(20, 128, 'left of price', p, 'f-sel') + go(148) + box(168, 128, 'left of bill', b, 'f-sel') + go(296) + V.rect(316, 50, 92, 66, 'f-paper acc', { sw: 2 }) + V.text(362, 80, 'reset/3', 'acc b', { a: 'middle', size: 13 }) + V.text(362, 97, 'the marker', 'acc', { a: 'middle', size: 11 }) + go(408) + box(428, 232, 'left of the query', 'N = 2, call(Rest)', 'f-paper')
      + V.path('M20,44 V34 H296 V44', 'acc', { sw: 1.6 }) + V.text(158, 26, 'the delimited continuation: this becomes Rest', 'acc b', { a: 'middle', size: 12 }) + V.path('M20,122 V130 H660 V122', 'mut') + V.rect(258, 122, 164, 16, 'f-paper') + V.text(340, 134, 'the whole continuation', 'mut', { a: 'middle', size: 12 }));
  },
  tb_needs: () => {
    const r = Tabling.record(TABLE + GRAPH + LAST, 'path(a,Q)'), T = r.tables.all, name = (t) => Tabling.showGoal(t.goal), done = r.frames.filter((f) => f.event === 'complete').map((f) => f.done.map((n) => name(T[n - 1]))); if (done.length !== 2 || done[0][0] !== 'path(d,_)' || T.map((t) => [...t.needs].map((u) => u.n).join()).join('|') !== '2|3|1,4|') throw new Error('unexpected run');
    const node = (x, y, t, k) => V.rect(x, y, 106, 44, 'f-paper ink') + V.code(x + 53, y + 18, name(t), 'b', { a: 'middle', size: 13 }) + V.text(x + 53, y + 35, t.answers.length ? t.rows.map(Tabling.values).join(', ') : 'no answers', 'mut', { a: 'middle', size: 12 });
    return V.svg(178, V.rect(20, 30, 470, 132, 'f-fill hair') + V.rect(534, 30, 126, 132, 'f-fill hair') + V.text(32, 48, 'complete second, together', 'acc b', { size: 12 }) + V.text(546, 48, 'complete first', 'acc b', { size: 12 }) + node(40, 66, T[0]) + node(196, 66, T[1]) + node(352, 66, T[2]) + node(544, 66, T[3]) + V.line(146, 88, 194, 88, 'ink', { arrow: true }) + V.line(302, 88, 350, 88, 'ink', { arrow: true }) + V.line(458, 88, 542, 88, 'ink', { arrow: true }) + V.path('M405,110 V138 H93 V112', 'acc', { arrow: 'ara', sw: 1.6 }) + V.text(249, 153, 'asks for an older table that is still open', 'acc', { a: 'middle', size: 11 }) + V.text(20, 18, 'An arrow leads from a goal to a goal that its clauses ask for.', 'mut', { size: 12 }));
  },
};
