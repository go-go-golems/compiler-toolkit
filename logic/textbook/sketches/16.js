// Chapter 16's interactives: a memo table that fails, a goal that waits, the rest of a goal as a value, tables, tries and components.
const TB = {
  graph: 'edge(a,b).\nedge(b,c).\nedge(c,a).\nedge(c,d).\n', chain: 'edge(a,b).\nedge(b,c).\nedge(c,d).\n', table: ':- table path/2.\n',
  first: 'path(X,Y) :- edge(X,Y).\npath(X,Y) :- path(X,Z), edge(Z,Y).\n', last: 'path(X,Y) :- edge(X,Y).\npath(X,Y) :- edge(X,Z), path(Z,Y).\n', twice: 'path(X,Y) :- edge(X,Y).\npath(X,Y) :- path(X,Z), path(Z,Y).\n',
  fib: ':- table fib/2.\nfib(0, 1).\nfib(1, 1).\nfib(N, F) :-\n  N > 1, A is N - 1, B is N - 2,\n  fib(A, X), fib(B, Y), F is X + Y.\n',
  roads: 'road(a,b,4).\nroad(a,c,1).\nroad(c,b,2).\nroad(b,d,1).\nroad(d,a,1).\n', dist: 'dist(X,Y,D) :- road(X,Y,D).\ndist(X,Y,D) :- dist(X,Z,A), road(Z,Y,B), D is A+B.\n',
  bill: 'price(Y) :- shift(number(X)), Y is X * 3.\nbill(T) :- price(Y), T is Y + 1.\n', win: ':- table win/1.\nwin(X) :- edge(X,Y), \\+ win(Y).\n',
  words: (a) => a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a.at(-1)}` : a[0] || 'nothing',
  rowsOf: (t) => t.rows.filter((r) => r), text: (r) => Tabling.values(r) || 'yes',
};
const tick = (s) => '`' + s + '`', lines = (o, src, x, y, { size = 11, gap = 16, hot = () => false } = {}) => { src.trimEnd().split('\n').forEach((t, i) => { const pad = t.length - t.trimStart().length; o.push(V.code(x + V.cw(' '.repeat(pad), size), y + i * gap, t.trimStart(), hot(t) ? 'b' : '', { size })); }); return y + src.trimEnd().split('\n').length * gap; };
const choice = (x, y, w, t, act, on, right) => V.rect(x, y, w, 26, on ? (right === false ? 'f-acc acc' : 'f-ink ink') : right ? 'f-sel acc' : 'f-paper ink', { act, name: t, sw: right && !on ? 1.8 : 1 }) + V.text(x + w / 2, y + 17, t, on ? 'f-paper b' : 'b', { a: 'middle', size: 12, act });

/* ---- 16.1 a table alone ---- */
const NOW = 'An unfinished table hands out the answers it has.', AGAIN = 'An unfinished table is not used: the clauses run again.';
TB.memo = [
  { p: TB.table + TB.chain + TB.last, q: 'path(a,Q)', memo: 'now', why: 'path(a,Q) asks for path(b,_), that asks for path(c,_), and that for path(d,_). No goal asks for a table that is not finished.' },
  { p: TB.table + TB.chain + TB.first, q: 'path(a,Q)', memo: 'now', why: 'When the second clause asks for path(a,_), its table has b only. That leads to c, but nobody comes back for c.' },
  { p: TB.table + TB.chain + TB.first, q: 'path(a,Q)', memo: 'again', why: 'The second clause begins with the goal itself, so it is asked again before any run is finished. The graph has no cycle, and that does not help.' },
  { p: TB.fib, q: 'fib(6,F)', memo: 'again', why: 'Every goal asks only for goals with smaller numbers. Each table is finished when somebody asks for it a second time.' },
  { p: TB.table + TB.graph + TB.last, before: 'path(a,Q)', q: 'path(c,Q)', memo: 'now', why: 'While path(a,_) was worked out, path(c,_) asked for it and got b, all it had. So c was never found from c. The table of path(c,_) was then taken for finished, and the second query reads it.' },
];
Book.sketch('16/memo', {
  title: 'A table of answers, and nothing else', kind: 'drill', paper: { reveal: true }, about: 'The table is looked up before the clauses are run. Decide what the query gives, then look.',
  params: { n: { value: 1, min: 1, max: TB.memo.length, step: 1, label: 'case' }, reveal: { value: false, label: 'show the result' } },
  setup: ({ n }) => { const c = TB.memo[n - 1], tables = new Tabling.Tables(), o = { memo: c.memo, tables, limit: 20000 }; if (c.before) Tabling.solve(c.p, c.before, { ...o, answers: 99 }); const got = Tabling.solve(c.p, c.q, o), want = Tabling.solve(c.p, c.q); return { c, got, want: want.answers, missing: want.answers.filter((a) => !got.answers.includes(a)), is: got.end === 'stopped' ? 'it never ends' : got.answers.length < want.answers.length ? 'answers are missing' : 'all answers' }; }, init: () => ({ said: null }),
  draw({ m, s, p }) {
    const o = [V.label(20, 18, 'program')], seen = s.said || p.reveal; lines(o, m.c.p, 20, 38); o.push(V.label(20, 210, 'rule for tables'), V.text(20, 228, m.c.memo === 'now' ? NOW : AGAIN, '', { size: 12 }));
    o.push(V.label(400, 18, m.c.before ? 'first query, then second' : 'query')); if (m.c.before) o.push(V.code(400, 38, `?- ${m.c.before}.`, 'mut', { size: 12 })); o.push(V.code(400, m.c.before ? 56 : 38, `?- ${m.c.q}.`, 'b', { size: 12 }));
    ['all answers', 'answers are missing', 'it never ends'].forEach((t, i) => o.push(choice(400, 72 + i * 32, 170, t, `say:${t}`, s.said === t, seen ? t === m.is : undefined)));
    o.push(V.label(400, 190, 'what comes out')); if (!seen) o.push(V.text(400, 212, 'Decide first.', 'mut', { size: 12 }));
    else if (m.got.end === 'stopped') o.push(V.text(400, 212, 'nothing, and no end', 'acc b', { size: 12 })); else { let x = 400; for (const a of m.want) { const t = a.replace(/^\w+ = /, ''), gone = m.missing.includes(a), c = V.chip(x, 212, t, gone ? 'acc dash' : 'ink', { text: gone ? 'acc' : 'b' }); o.push(c.svg); x += c.w + 8; } if (m.missing.length) o.push(V.text(400, 236, 'dashed: an answer that is lost', 'acc')); }
    return V.svg(246, o.join(''));
  },
  say: ({ m, s, p }) => !s.said && !p.reveal ? 'Does any goal ask for a table while the clauses that fill it are still running?' : `${s.said ? (s.said === m.is ? 'Right. ' : 'No. ') : ''}${m.c.why.replace(/\b(path|fib)\([^)]*\)/g, tick)}`,
  act(a, { s }) { s.said = a.slice(4); },
});

/* ---- 16.2 the reader hands out the answers ---- */
class Chosen extends Tabling.Tables {           // the table space of the engine, but the next pair comes from a script; at its end the run is stopped
  constructor(script, close) { super(); this.script = [...script]; this.close_ = close; }
  next(table) {
    const c = table.component; if (c[0] !== table) return null; const pairs = c.flatMap((t) => t.waiting.flatMap((w) => t.rows.map((row, i) => ({ goal: w, i, row })).filter((q) => !(w.done ||= new Set()).has(q.i))));
    if (!this.script.length) { if (!pairs.length && this.close_) return null; throw Object.assign(new Error('pause'), { pause: true }); }
    const [n, i] = this.script.shift(), q = pairs.find((q) => q.goal.n === n && q.i === i); q.goal.done.add(i); this.last = { ...q, news: [], known: [] }; return q;
  }
}
const FEED = {
  'the running graph': { p: TB.table + TB.graph + TB.first, q: 'path(a,Q)' },
  'edges in both directions': { p: ':- table linked/2.\nedge(a,b).\nedge(c,b).\nedge(c,d).\nedge(e,f).\nlinked(X,Y) :- edge(X,Y).\nlinked(X,Y) :- linked(X,Z), edge(Z,Y).\nlinked(X,Y) :- linked(X,Z), edge(Y,Z).\n', q: 'linked(a,Q)' },
  'a program with an error': { p: ':- table path/2.\nedge(a,b).\nedge(b,c).\npath(X,Y) :- path(X,Z), edge(Z,Y).\n', q: 'path(a,Q)' },
};
TB.play = ({ p, q }, script, close = false) => { const tables = new Chosen(script, close), log = (what, d) => { if (what === 'answer' && tables.last) (d.isNew ? tables.last.news : tables.last.known).push(TB.text(d.row)); }; let r = null; try { r = Tabling.solve(p, q, { tables, log }); } catch (e) { if (!e.pause) throw e; } return { tables, r, t: tables.all[0] }; };
TB.rests = ({ p, q }) => { const r = Tabling.record(p, q), all = new Map(); for (const f of r.frames) for (const t of f.tables) for (const w of t.waiting) all.set(w.n, w); return { waiting: [...all.values()], goal: Tabling.showGoal(r.tables.all[0].goal) }; };
Book.sketch('16/feed', {
  title: 'Hand every answer to every goal that waits', kind: 'builder', about: 'The clauses have been run once. Each row of squares belongs to a goal that waits, and each column to an answer in the table.',
  params: { program: { value: 'the running graph', options: Object.keys(FEED) } }, setup: ({ program }) => ({ ...FEED[program], ...TB.rests(FEED[program]) }), init: () => ({ script: [], done: false, msg: '' }),
  draw({ m, s }) {
    const { t, tables } = TB.play(m, s.script, s.done), o = [V.label(20, 18, 'program')]; lines(o, m.p, 20, 38); const X = 400; o.push(V.label(X, 18, 'the table of'), V.code(X, 38, m.goal, 'b', { size: 13 }), V.text(X + 110, 38, s.done ? 'complete' : 'not finished', s.done ? 'b' : 'acc', { size: 12 }));
    const size = 34, x0 = X, y0 = 78, news = new Set(tables.last ? tables.last.news : []); o.push(V.label(X, 60, 'answers')); t.rows.forEach((r, i) => { const v = TB.text(r); o.push(V.text(x0 + i * size + size / 2, y0, v, news.has(v) ? 'acc b' : 'b', { a: 'middle', size: 13 })); }); if (!t.rows.length) o.push(V.text(x0, y0, 'none', 'mut', { size: 12 }));
    const goals = m.waiting; goals.forEach((g, j) => { const y = y0 + 34 + j * (size + 24), w = t.waiting.find((x) => x.n === g.n); o.push(V.code(x0, y - 4, `${g.wants}: ${g.rest}`, '', { size: 11 }));
      for (let i = 0; i < t.rows.length; i++) { const had = s.done || (w && w.done && w.done.has(i)), now = tables.last && !s.done && tables.last.goal.n === g.n && tables.last.i === i; o.push(V.rect(x0 + i * size, y + 3, size - 5, size - 9, had ? (now ? 'f-acc acc' : 'f-ink ink') : 'f-paper ink', { act: had ? undefined : `feed:${g.n},${i}`, name: `hand ${TB.text(t.rows[i])} to ${g.rest}`, sw: had ? 1 : 1.6 }) + (had ? V.text(x0 + i * size + (size - 5) / 2, y + 20, '✓', 'f-paper b', { a: 'middle', size: 12 }) : '')); } });
    if (!goals.length) o.push(V.text(X, 112, 'No goal waits.', 'mut')); return V.svg(226, o.join(''));
  },
  say({ m, s }) { if (s.msg) return s.msg; const { t } = TB.play(m, s.script, s.done); return `The table has ${t.rows.length ? TB.words(t.rows.map(TB.text)) : 'no answers'}. Select an open square to hand the answer of its column to the goal of its row.`; },
  actions: [{ act: 'close', label: 'Nothing is left: the table is complete' }, { act: 'over', label: 'Start over' }],
  act(a, { m, s }) {
    if (a === 'over') return Object.assign(s, { script: [], done: false, msg: '' }); if (s.done) return;
    if (a === 'close') { const { t } = TB.play(m, s.script), open = t.waiting.flatMap((w) => t.rows.map((r, i) => [w, r, i]).filter(([w, , i]) => !(w.done && w.done.has(i)))); if (open.length) { s.msg = `Not yet. ${open.length === 1 ? 'One square is open' : `${open.length} squares are open`}: the answer ${TB.text(open[0][1])} has not been handed to \`${m.waiting.find((g) => g.n === open[0][0].n).rest}\`, and it might lead to something new.`; return; } s.done = true; s.msg = t.rows.length ? `Right. Every answer has been handed to every waiting goal, and nothing new has come. The answers are ${TB.words(t.rows.map(TB.text))}.` : 'Right. The clauses have been run and gave nothing, so there is nothing to hand out. The answer to the query is no.'; return; }
    const [n, i] = a.slice(5).split(',').map(Number); s.script.push([n, i]); const { t, tables } = TB.play(m, s.script), l = tables.last, g = m.waiting.find((g) => g.n === n); s.msg = `${g.wants} = ${TB.text(t.rows[i])}: the goal \`${g.rest}\` goes on and gives ${l.news.length + l.known.length ? [l.news.length ? `${TB.words(l.news)}, new` : '', l.known.length ? `${TB.words(l.known)}, known already` : ''].filter(Boolean).join('; and ') : 'nothing'}.`;
  },
});

/* ---- 16.3 the rest of a goal ---- */
const REST = {
  'two clauses': { p: TB.bill, g: 'bill(T)', v: 'T' },
  'three clauses': { p: TB.bill + 'pay(S) :- bill(T), S is T * 2.\n', g: 'pay(S)', v: 'S' },
  'nothing left to do': { p: 'price(Y) :- shift(number(Y)).\n', g: 'price(T)', v: 'T' },
  'a choice before the shift': { p: 'unit(3).\nunit(10).\nprice(Y) :- unit(K), shift(number(X)), Y is X * K.\nbill(T) :- price(Y), T is Y + 1.\n', g: 'bill(T)', v: 'T' },
  'two questions': { p: 'price(Y) :- shift(number(X)), Y is X * 3.\nboth(T) :- price(A), price(B), T is A + B.\n', g: 'both(T)', v: 'T' },
  'no shift': { p: 'price(6).\nbill(T) :- price(Y), T is Y + 1.\n', g: 'bill(T)', v: 'T' },
};
TB.capture = ({ p, g, v }, n) => {
  const r = Tabling.load(p, `reset(${g}, number(N), Rest)`, { limit: 9999 }), found = []; while (found.length < 3 && r.machine.next()) { const seen = r.machine.values(r.vars), names = r.vars.map((x) => x.name), rest = L.deref(seen[names.indexOf('Rest')]); found.push(rest.type === 'cmp' ? { parts: Tabling.partsOf(r.machine, rest), text: Prolog.writeq(rest, { name: (x) => x.name.startsWith('_') ? '_' : x.name }) } : { parts: null, text: '0', result: Tabling.write(seen[names.indexOf(v)]) }); }
  const run = Tabling.solve(p, `reset(${g}, number(N), Rest), Rest \\== 0, N = ${n}, call(Rest)`); return { found, results: run.answers.map((a) => a.split(', ')[0]), error: run.error && run.error.replace(/_\d+/g, '_') };
};
Book.sketch('16/rest', {
  title: 'What is left of a goal', kind: 'explorer', paper: { reveal: true }, about: 'The goal is run inside a reset. Each box is the captured rest of one clause. A value for N goes in below, and the rest is run.',
  params: { program: { value: 'three clauses', options: Object.keys(REST) }, n: { value: 2, min: 0, max: 9, step: 1, label: 'the value for N' }, reveal: { value: false, label: 'show what is left' } }, setup: ({ program, n }) => ({ c: REST[program], ...TB.capture(REST[program], n) }),
  draw({ m, p }) {
    const o = [V.label(20, 18, 'program')]; lines(o, m.c.p, 20, 38); o.push(V.label(20, 114, 'query'), V.code(66, 114, `?- reset(${m.c.g}, number(N), Rest).`, 'b', { size: 12 }));
    if (!p.reveal) return V.svg(302, o.join('') + V.rect(20, 134, 640, 114, 'f-paper hair dash') + V.text(340, 186, 'Which goals are left, in which clauses, when shift is called?', '', { a: 'middle', size: 13 }) + V.text(340, 208, 'Decide first. Then show it.', 'mut', { a: 'middle', size: 12 }));
    m.found.slice(0, 2).forEach((f, j) => { let x = 20; const y = 134 + j * 66; if (!f.parts) { o.push(V.text(20, y + 24, 'The goal has succeeded without a shift. Rest = 0.', 'b', { size: 12 })); return; } if (!f.parts.length) { o.push(V.rect(20, y, 250, 48, 'f-paper hair dash') + V.text(32, y + 28, 'Nothing of any clause is left to do.', 'mut', { size: 12 })); x = 282; }
      for (const q of f.parts) { const t = q.goals.map(Tabling.write).join(', ') || 'no goal', vals = q.values.map(([n, t]) => t.type === 'var' ? `${n} unbound` : `${n} = ${Tabling.write(t)}`).join(', '), w = Math.max(V.cw(t, 12), V.cw(vals, 10) * .86, 96) + 22; o.push(V.rect(x, y, w, 48, 'f-sel ink') + V.text(x + 10, y + 14, `rest of ${q.pred}`, 'mut', { size: 10 }) + V.code(x + 10, y + 29, t, 'b', { size: 12 }) + V.text(x + 10, y + 42, vals, '', { size: 10 }) + V.line(x + w, y + 24, x + w + 14, y + 24, 'ink', { arrow: true })); x += w + 16; } o.push(V.line(x + 4, y - 4, x + 4, y + 52, 'acc', { sw: 2.4 }) + V.text(x + 12, y + 20, 'the reset:', 'acc b', { size: 11 }) + V.text(x + 12, y + 34, 'the rest ends here', 'acc', { size: 11 })); });
    const y = 288; o.push(V.line(20, y - 18, 660, y - 18, 'hair') + V.code(20, y, `N = ${p.n}, call(Rest)`, 'b', { size: 12 }) + V.text(190, y, 'gives', 'mut', { size: 12 })); let x = 230; if (m.error) o.push(V.code(x, y, m.error, 'acc', { size: 11 })); else if (!m.results.length) o.push(V.text(x, y, m.found[0].parts ? 'no answer' : 'nothing to run: there is no rest', 'mut', { size: 12 })); else for (const a of m.results.slice(0, 5)) { const c = V.chip(x, y, a, 'ink', { text: 'b' }); o.push(c.svg); x += c.w + 8; } return V.svg(302, o.join(''));
  },
  say: ({ m, p }) => { if (!p.reveal) return 'Follow the goal down to `shift`. For every clause on the way, look at what stands behind the goal that is running.'; const f = m.found[0]; if (!f.parts) return '`price(Y)` is a fact here, and nobody calls `shift`. The reset succeeds like an ordinary call, and `Rest` is 0.'; if (m.error) return 'The rest contains a second `shift`. It is reached while `call(Rest)` runs, and there is no reset around that call. So the machine raises an error.'; if (m.found.length > 1) return 'The choice point of `unit(K)` was saved before the shift. It is still there, so on backtracking the reset succeeds a second time, with another rest.'; return f.parts.length ? `The rest consists of ${f.parts.length} piece${f.parts.length > 1 ? 's' : ''}, one for each clause that is not finished. Run with N = ${p.n}, it gives \`${m.results.join('`, `')}\`.` : 'The shift was the last goal of the last clause, so nothing is left. Running the rest succeeds at once.'; },
});

/* ---- 16.9 the same in memory ---- */
TB.memory = () => {
  const r = Tabling.load(TB.bill, 'reset(bill(T), number(N), Rest), N = 2, call(Rest)', { heap: 100, stack: 200 }), m = r.machine, { mem, program } = m, shots = [], blocks = [], owner = new Map(), Q = () => new Map([...m.vars].map(([v, a]) => [a, v.name]));
  const show = (c) => { const t = mem.read(c); return t.type === 'var' ? 'unbound' : t.type === 'cmp' && t.name === 'call_continuation' ? 'Rest' : Tabling.write(L.copy(t)).replace(/_\w+/g, '_'); };
  const snap = (title, text, extra = {}) => { const stack = Engine.framesOf(m).map((f) => { const w = owner.get(f.at) || { pred: '?', names: [] }; return { at: f.at, pred: w.pred, e: mem.cells[f.at], cp: mem.cells[f.at + 1], vars: Array.from({ length: f.n }, (_, i) => ({ name: w.names[i] || `Y${i + 1}`, cell: mem.say(mem.cells[f.at + 3 + i]), value: show(mem.cells[f.at + 3 + i]) })) }; }); shots.push({ title, text, stack, cp: m.cp, e: m.e, heap: blocks.map((b) => ({ ...b, value: b.cells.map((c) => show(c)), cell: b.cells.map((c) => mem.say(c)) })), query: [...m.vars].map(([v, a]) => [v.name, show(Cells.cell(Cells.REF, a))]), ...extra }); };
  const namesOf = (o) => o.pred.name === 'reset' ? ['the ball', 'Rest'] : (o.pred.clauses.find((c) => c.n === o.n) || o.pred.clauses[0] || {}).names || [], pack = m.pack, titles = ['The place to go on is in `price`, behind its first goal. The environment becomes a term on the heap: the address 6 and the two variables.', 'The word CP of that environment leads into `bill`. Its environment becomes a term too.'];
  m.pack = function (cp, e) { const c = pack.call(this, cp, e), a = Cells.valueOf(c), n = Cells.symbols[Cells.valueOf(mem.cells[a])].arity, o = program.owner[cp - 1]; blocks.push({ at: a, pred: o.pred.name, names: ['go on at', ...namesOf(o)], cells: Array.from({ length: n }, (_, i) => mem.cells[a + 1 + i]) }); snap('shift walks up the chain', titles[blocks.length - 1], { hot: e }); return c; };
  let seen = 0; while (!m.answered) {
    const at = m.p, op = m.code[at][0], o = program.owner[at]; if (op === 'shift') snap('before the shift', '`price`, `bill`, `reset/3` and the query are not finished. CP and E are the first link of the chain: go on at 6 with the environment at 115.', { hot: m.e }); if (op === 'resume') snap('N gets a value', '`N = 2` has been carried out. Both terms refer to the same variables, so the value shows in them. Now the rest is called.');
    m.step(); if (op === 'allocate') owner.set(m.e, { pred: o.pred.name, names: namesOf(o) });
    if (op === 'shift') { for (const e of [...owner.keys()]) if (e > m.e) owner.delete(e); snap('after the shift', `The next CP was ${shots[0].stack.find((s) => s.pred === 'bill').cp}, the place behind the call in \`reset/3\`. There the walk ends. The reset has succeeded, and the rest hangs on the variable Rest.`); }
    if (op === 'resume') { let e = m.e; for (const b of blocks) { owner.set(e, { pred: b.pred, names: b.names.slice(1) }); e = mem.cells[e]; } snap('the rest is called', 'New environments are made from the terms, the outer clause first. They lie at other addresses than before. CP and E are again the first link of the chain.', { hot: m.e }); }
    if (op === 'builtin' && o.pred.name !== '$query') snap(++seen === 1 ? 'price goes on' : 'bill goes on', seen === 1 ? '`Y is X * 3` has been carried out. The clause for `price` ends, and CP leads to 18, into `bill`.' : '`T is Y + 1` has been carried out. T is 7. The terms on the heap still have the same cells. If the machine now goes back and undoes the bindings, the rest can be run with another number.');
  } return shots;
};
Book.sketch('16/frames', {
  title: 'Out of the stack and back', kind: 'stepper', about: 'The query is reset(bill(T), number(N), Rest), N = 2, call(Rest). On the left the environments, on the right the terms made from them.',
  params: {}, setup: () => ({ shots: TB.memory() }), steps: (m) => m.shots.length - 1, k0: 2,
  draw({ m, k }) {
    const f = m.shots[k], o = [V.label(20, 18, 'environments on the stack'), V.label(370, 18, 'terms on the heap')];
    f.stack.forEach((s, i) => { const y = 30 + i * 62, hot = s.at === f.hot; o.push(V.rect(20, y, 300, 54, `f-paper ${hot ? 'acc' : 'ink'}`, { sw: hot ? 1.8 : 1 }) + V.text(30, y + 15, s.at, 'mut', { size: 10 }) + V.text(58, y + 15, s.pred === '$query' ? 'the query' : s.pred === 'reset' ? 'reset/3' : `${s.pred}/1`, 'b', { size: 12 }) + V.text(310, y + 15, `E ${s.e}, CP ${s.cp}, n ${s.vars.length}`, 'mut', { a: 'end', size: 11 })); s.vars.forEach((v, j) => { o.push(V.code(58, y + 30 + j * 15, v.name, '', { size: 11 }) + V.code(130, y + 30 + j * 15, v.cell, 'mut', { size: 11 }) + V.code(210, y + 30 + j * 15, V.cut(v.value, 14), v.value === 'unbound' ? 'mut' : 'b', { size: 11 })); }); });
    f.heap.forEach((b, i) => { const y = 30 + i * 76; o.push(V.rect(370, y, 290, 68, 'f-sel ink') + V.text(380, y + 15, b.at, 'mut', { size: 10 }) + V.code(408, y + 15, "'$frame'/3", 'b', { size: 11 }) + V.text(650, y + 15, `rest of ${b.pred}/1`, 'mut', { a: 'end', size: 11 })); b.names.forEach((n, j) => { o.push((j ? V.code(408, y + 30 + j * 14, n, '', { size: 11 }) : V.text(408, y + 30, n, '', { size: 11 })) + V.code(480, y + 30 + j * 14, b.cell[j], 'mut', { size: 11 }) + V.code(560, y + 30 + j * 14, V.cut(b.value[j], 13), b.value[j] === 'unbound' ? 'mut' : 'b', { size: 11 })); }); }); if (!f.heap.length) o.push(V.text(370, 48, 'none yet', 'mut', { size: 12 }));
    o.push(V.label(370, 200, 'registers') + V.code(370, 220, `CP ${f.cp}   E ${f.e}`, 'b', { size: 12 }) + V.label(370, 246, 'the query now') + V.code(370, 266, f.query.map(([n, v]) => v === 'unbound' ? `${n} unbound` : v === 'Rest' ? 'Rest known' : `${n} = ${v}`).join(', '), 'b', { size: 11 })); return V.svg(286, o.join(''));
  },
  say: ({ m, k }) => m.shots[k].text,
});

/* ---- 16.4 the whole table space, step by step ---- */
const RUNS = {
  'path first': { p: TB.table + TB.graph + TB.first, q: 'path(a,Q)' }, 'edges both ways': { p: FEED['edges in both directions'].p, q: 'linked(a,Q)' }, 'edge first': { p: TB.table + TB.graph + TB.last, q: 'path(a,Q)' }, 'path twice': { p: TB.table + TB.graph + TB.twice, q: 'path(a,Q)' },
  'Fibonacci numbers': { p: TB.fib, q: 'fib(5,F)' }, 'shortest ways': { p: ':- table dist(_,_,min).\n' + TB.roads + TB.dist, q: 'dist(a,Y,D)' },
};
const STATE = { new: 'new', open: 'open', complete: 'complete', broken: 'given up' };
TB.space = (f, { top = 0, rows = 6, waits = 8 } = {}) => {         // tables on the left, waiting goals on the right
  const o = [V.label(24, top + 18, 'tables and their answers'), V.label(384, top + 18, 'goals that wait')], goal = new Map(f.tables.map((t) => [t.n, t.goal])), y = (i) => top + 40 + i * 32, shown = f.tables.slice(0, rows), at = new Map(shown.map((t, i) => [t.n, i]));
  shown.forEach((t, i) => { const hot = f.table === t.n || (f.done || []).includes(t.n) || (f.younger || []).includes(t.n); o.push(V.code(24, y(i), V.cut(t.goal, 14), hot ? 'acc b' : 'b', { size: 12 }) + V.text(24, y(i) + 13, STATE[t.state], t.state === 'open' ? 'acc' : 'mut', { size: 10 })); let x = 136; const last = f.isNew ? t.rows.length - 1 : -1; t.rows.forEach((r, j) => { if (r === null) { return; } const c = r.replace(/, /g, ','), w = V.cw(c, 11) + 12; if (x + w > 366) return; const now = hot && (f.event === 'answer' ? (f.isNew ? j === last : r === f.row) : false) || (f.goal && f.event === 'feed' && f.goal.source === t.n && r === f.row); o.push(V.rect(x, y(i) - 13, w, 19, now ? 'f-acc acc' : t.state === 'complete' ? 'f-ink ink' : 'f-paper ink') + V.code(x + 6, y(i), c, now || t.state === 'complete' ? 'f-paper b' : '', { size: 11 })); x += w + 4; }); });
  for (const c of f.open) if (c.length > 1) { const ys = c.filter((n) => at.has(n)).map((n) => y(at.get(n))); if (ys.length) o.push(V.path(`M18,${Math.min(...ys) - 12} H12 V${Math.max(...ys) + 14} H18`, 'acc', { sw: 1.6 })); }
  if (f.tables.length > rows) o.push(V.text(24, y(rows), `and ${f.tables.length - rows} more`, 'mut'));
  const all = f.tables.flatMap((t) => t.waiting.map((w) => ({ ...w, of: t }))).sort((a, b) => a.n - b.n), list = all.slice(-waits); list.forEach((w, i) => { const hot = f.goal && f.goal.n === w.n, yy = top + 38 + i * 27; o.push((w.rest ? V.code(384, yy, V.cut(`${w.wants || 'yes'}: ${w.rest}`, 42), hot ? 'acc b' : 'b', { size: 10.5 }) : V.text(384, yy, 'hands each answer on', hot ? 'acc b' : '', { size: 11 })) + V.text(384, yy + 11, `waits for ${goal.get(w.source)}, works for ${goal.get(w.into)}, has had ${w.of.rows.slice(0, w.had).filter((r) => r !== null).length} of ${w.of.rows.filter((r) => r !== null).length}`, 'mut', { size: 10 })); }); if (!all.length) o.push(V.text(384, top + 38, 'none', 'mut', { size: 12 })); if (all.length > waits) o.push(V.text(384, top + 38 + waits * 27, `and ${all.length - waits} older ones`, 'mut'));
  return o.join('');
};
TB.height = (frames, rows = 6, waits = 8) => 50 + Math.max(...frames.map((f) => Math.max(Math.min(f.tables.length, rows + 1) * 32, Math.min(f.tables.reduce((n, t) => n + t.waiting.length, 0), waits + 1) * 27, 32)));
Book.sketch('16/run', {
  title: 'Tables, answers and waiting goals', kind: 'stepper', about: 'Every event of a run. A goal that waits is written with the variable it waits for and what is left to do.',
  params: { program: { value: 'path first', options: Object.keys(RUNS) } }, model: (r, rule, q) => ({ frames: r.frames, h: TB.height(r.frames), rule, q }),
  setup({ program }) { const { p, q } = RUNS[program]; return this.model(Tabling.record(p, q), p.trimEnd().split('\n').slice(program === 'Fibonacci numbers' ? 3 : program === 'edges both ways' ? -3 : -2).map((t) => t.trim()).join('  '), q); }, steps: (m) => m.frames.length - 1, k0: 3,
  draw: ({ m, k }) => V.svg(m.h + 30, V.code(24, 16, V.cut(m.rule, 106), 'mut', { size: 10 }) + V.code(24, 31, `?- ${m.q}.`, 'b', { size: 11 }) + TB.space(m.frames[k], { top: 30 })), say: ({ m, k }) => m.frames[k].text,
});

/* ---- 16.5 which tables are finished together ---- */
const GROUPS = [
  { e: ['ab', 'bc', 'ca', 'cd'], q: 'a', of: 'b' }, { e: ['ab', 'ba', 'bc', 'cd', 'dc'], q: 'a', of: 'c' }, { e: ['ab', 'ba', 'bc', 'cd', 'dc'], q: 'a', of: 'a' }, { e: ['ab', 'bc', 'cd', 'da', 'be'], q: 'b', of: 'd' }, { e: ['ab', 'bc', 'cb', 'cd', 'de', 'ec', 'ef'], q: 'a', of: 'e' }, { e: ['ab', 'ac', 'bd', 'cd', 'de'], q: 'a', of: 'c' },
];
TB.group = ({ e, q, of }) => { const nodes = [...new Set(e.join(''))].sort(), r = Tabling.record(TB.table + e.map((x) => `edge(${x[0]},${x[1]}).\n`).join('') + TB.last, `path(${q},Q)`), name = (t) => Tabling.showGoal(t.goal)[5], done = r.frames.filter((f) => f.event === 'complete').map((f) => f.done.map((n) => name(r.tables.at(n)))), asks = r.tables.all.flatMap((t) => [...t.needs].map((u) => name(t) + name(u))); return { nodes: nodes.join(''), asks, done, group: done.find((g) => g.includes(of)), called: r.tables.all.map(name) }; };
Book.sketch('16/together', {
  title: 'Which tables become complete at the same moment?', kind: 'puzzle', paper: { reveal: true }, about: 'The rule with the edge first. A circle x is the goal path(x,_), and an arrow leads to a goal that it asks for. Select all goals that are finished together with the marked one.',
  params: { n: { value: 1, min: 1, max: GROUPS.length, step: 1, label: 'case' }, reveal: { value: false, label: 'show the answer' } }, setup: ({ n }) => ({ c: GROUPS[n - 1], ...TB.group(GROUPS[n - 1]) }), init: (m) => ({ sel: new Set([m.c.of]), said: '' }),
  draw({ m, s, p }) {
    const o = [V.label(24, 18, 'goals and what they ask for')], sel = p.reveal ? new Set(m.group) : s.sel; o.push(V.graph(m.nodes, m.asks, { cx: 170, cy: 132, r: 82, size: 17, sel, act: (c) => `pick:${c}` })); const a = -Math.PI / 2 - Math.PI / m.nodes.length * (m.nodes.length === 4 ? 1 : 0) + [...m.nodes].indexOf(m.c.of) / m.nodes.length * 2 * Math.PI; o.push(V.text(170 + 112 * Math.cos(a), 136 + 112 * Math.sin(a), 'marked', 'acc', { a: Math.cos(a) > .3 ? 'start' : Math.cos(a) < -.3 ? 'end' : 'middle', size: 11 }));
    o.push(V.label(380, 18, 'query') + V.code(380, 38, `?- path(${m.c.q},Q).`, 'b', { size: 13 }) + V.label(380, 72, 'edges') + V.code(380, 90, m.c.e.map((x) => `${x[0]}→${x[1]}`).join('  '), '', { size: 11 }) + V.label(380, 124, 'order of completion')); if (p.reveal || s.said === 'right') m.done.forEach((g, i) => { o.push(V.text(380, 144 + i * 20, `${i + 1}.`, 'mut', { size: 12 }) + V.code(400, 144 + i * 20, [...g].sort().map((x) => `path(${x},_)`).join(', '), g.includes(m.c.of) ? 'acc b' : '', { size: 10 })); }); else o.push(V.text(380, 144, 'shown when your group is right', 'mut', { size: 12 })); return V.svg(256, o.join(''));
  },
  say: ({ m, s, p }) => p.reveal || s.said === 'right' ? `${s.said === 'right' ? 'Right. ' : ''}${m.group.length > 1 ? `Each of ${TB.words([...m.group].sort().map((x) => tick(`path(${x},_)`)))} asks for the others, directly or through others. None of them can be finished alone.` : `\`path(${m.c.of},_)\` does not lead back to itself, so its table is complete before anybody who asked for it goes on.`}` : s.said || `Red circles are your group. Follow the arrows from \`path(${m.c.of},_)\`. From which goals can you get back?`,
  actions: [{ act: 'check', label: 'Check my group' }, { act: 'next', label: 'Next case' }],
  act(a, { m, s, p, set }) { if (a === 'next') return set({ n: p.n % GROUPS.length + 1 }); if (a.startsWith('pick:')) { const c = a.slice(5); if (c !== m.c.of) { if (s.sel.has(c)) s.sel.delete(c); else s.sel.add(c); } s.said = ''; return; } const extra = [...s.sel].filter((x) => !m.group.includes(x)), left = m.group.filter((x) => !s.sel.has(x)); s.said = extra.length ? `Not \`path(${extra[0]},_)\`: ${m.done.findIndex((g) => g.includes(extra[0])) < m.done.indexOf(m.group) ? 'it never asks for the marked goal, so it is finished earlier' : 'the marked goal does not depend on it, so it is finished later'}.` : left.length ? `Something is missing. There is a goal that the marked one needs and that needs the marked one.` : 'right'; },
});

/* ---- 16.6 goals in a trie ---- */
TB.file = (text) => {
  const { term } = L.parseTerm(`[${text.trim().replace(/[.,\s]+$/, '')}]`), goals = []; for (let t = L.deref(term); t.type === 'cmp' && t.name === '.' && t.args.length === 2; t = L.deref(t.args[1])) goals.push(L.deref(t.args[0])); if (!goals.length) throw new Error('Write one or more goals, with commas between them.'); if (goals.length > 8) throw new Error('At most eight goals, please.'); const bad = goals.find((g) => g.type === 'var' || typeof g.value === 'number'); if (bad) throw new Error(`${L.show(bad)} is not a goal.`);
  const tables = new Tabling.Tables(), rows = goals.map((g) => { const before = tables.all.length, t = tables.find(g, null); return { text: L.show(g).replace(/, /g, ','), n: t.n, isNew: tables.all.length > before, symbols: Tabling.symbolsOf(g) }; }), tree = (node, label) => ({ label, table: node.table && node.table.n, kids: [...node.next].map(([s, k]) => tree(k, String(s).replace(/^'(.*)'$/, '$1'))) }); const root = tree(tables.index.root, 'start'); let size = 0; (function c(x) { size++; x.kids.forEach(c); })(root); if (size > 44) throw new Error('These goals are too large to draw.'); return { rows, root, tables: tables.all.length };
};
Book.sketch('16/trie', {
  title: 'Goals filed by their symbols', kind: 'map', about: 'Each goal is read from left to right, and variables are numbered as they come. Goals that lead to the same place share a table.',
  params: { goals: { value: 'path(a,Q), path(b,Q), path(a,Z), path(X,X), path(X,Y), path(a,d)', text: true, label: 'goals, in the order in which they are asked' } }, setup: ({ goals }) => TB.file(goals),
  draw({ m }) {
    const lay = V.layout(m.root, { width: (d) => Math.max(V.cw(d.label, 11) + 14, d.table ? 26 : 0), gapX: 10, gapY: 40, x: 20, y: 24 }), o = []; for (const q of lay.nodes) if (q.parent) o.push(V.line(q.parent.x, q.parent.y + 6, q.x, q.y - 13, 'mut')); for (const q of lay.nodes) { o.push(V.rect(q.x - q.w / 2, q.y - 12, q.w, 18, q.parent ? 'f-paper ink' : 'f-paper hair') + V.code(q.x, q.y + 1, q.d.label, q.parent ? '' : 'mut', { a: 'middle', size: 11 })); if (q.d.table) o.push(V.line(q.x, q.y + 6, q.x, q.y + 16, 'mut') + V.rect(q.x - 11, q.y + 16, 22, 17, 'f-ink ink') + V.text(q.x, q.y + 28, q.d.table, 'f-paper b', { a: 'middle', size: 11 })); }
    const X = Math.max(400, lay.width + 60); o.push(V.label(X, 18, 'goal') + V.label(X + 190, 18, 'table')); m.rows.forEach((r, i) => { o.push(V.code(X, 38 + i * 19, V.cut(r.text, 25), r.isNew ? 'b' : '', { size: 11 }) + V.text(X + 190, 38 + i * 19, r.isNew ? `${r.n}, new` : `${r.n}, found`, r.isNew ? '' : 'acc b', { size: 11 })); }); return V.svg(Math.max(24 + lay.depth * 40 + 44, 48 + m.rows.length * 19), o.join(''), X + 270);
  },
  say: ({ m }) => { const same = m.rows.filter((r) => !r.isNew); return `${m.rows.length} goals, ${m.tables} table${m.tables === 1 ? '' : 's'}. ${same.length ? `\`${same[0].text}\` is read as ${same[0].symbols.map((s) => `\`${String(s).replace(/^'(.*)'$/, '$1')}\``).join(', ')}, and that place has a table already.` : 'No two of them are the same up to the names of their variables.'}`; },
});

/* ---- 16.7 keeping the best ---- */
TB.race = () => {                                // the table before and after every answer that is handed over
  const states = (r) => { const out = []; let fed = null; r.frames.forEach((f, i) => { if (f.event === 'feed' || f.event === 'complete') { out.push({ ...r.frames[i - 1], fed }); fed = f.row; } }); return out; };
  const best = Tabling.record(':- table dist(_,_,min).\n' + TB.roads + TB.dist, 'dist(a,Y,D)'), free = Tabling.record(':- table dist/3.\n' + TB.roads + TB.dist, 'dist(a,Y,D)', { max: 60 }); return { best: states(best), all: states(free).slice(0, 13), answers: best.answers };
};
Book.sketch('16/best', {
  title: 'All lengths, or only the smallest', kind: 'race', about: 'Two tables for dist(a,Y,D). After each step one more answer has been handed to the goal that waits. The upper table keeps the smallest D for each Y.',
  params: {}, setup: () => TB.race(), steps: (m) => m.all.length - 1, k0: 2,
  draw({ m, k }) {
    const o = [], f = m.best[Math.min(k, m.best.length - 1)], g = m.all[k], done = k >= m.best.length - 1, roads = TB.roads.trim().split('\n').map((t) => t.match(/\((\w),(\w),(\d)\)/).slice(1)), now = new Map(f.tables[0].rows.filter((r) => r).map((r) => r.split(', '))); o.push(V.graph('acbd', roads.map(([a, b]) => a + b), { cx: 110, cy: 110, r: 70, size: 14 })); const at = (c) => { const i = 'acbd'.indexOf(c), t = -Math.PI * 3 / 4 + i * Math.PI / 2; return [110 + 70 * Math.cos(t), 110 + 70 * Math.sin(t)]; };
    for (const [a, b, w] of roads) { const [x, y] = at(a), [u, v] = at(b), dx = u - x, dy = v - y, d = Math.hypot(dx, dy); o.push(V.text((x + u) / 2 + dy / d * 10, (y + v) / 2 - dx / d * 10 + 4, w, 'b', { a: 'middle', size: 12 })); } for (const c of 'abcd') { const [x, y] = at(c); o.push(V.text(x, y + (y < 110 ? -21 : 30), now.has(c) ? `D = ${now.get(c)}` : 'no way yet', now.has(c) ? 'acc b' : 'mut', { a: 'middle', size: 11 })); }
    const X = 250, row = (y0, title, f, max, ended) => { o.push(V.code(X, y0, title, 'b', { size: 12 }) + V.text(660, y0, ended ? 'complete' : `${f.tables[0].waiting.length ? f.tables[0].rows.slice(f.tables[0].waiting[0].had).filter((r) => r).length : 0} answers still to be handed over`, ended ? 'b' : 'acc', { a: 'end', size: 11 })); let x = X, y = y0 + 22; const w = f.tables[0].waiting[0]; f.tables[0].rows.forEach((r, i) => { const t = r === null ? null : r.replace(', ', ' '); if (t === null) return; const had = ended || (w && i < w.had), cw = V.cw(t, 11) + 12; if (x + cw > 660) { x = X; y += 25; } o.push(V.rect(x, y - 13, cw, 19, had ? 'f-ink ink' : 'f-paper ink') + V.code(x + 6, y, t, had ? 'f-paper' : '', { size: 11 })); x += cw + 5; }); };
    row(24, ':- table dist(_,_,min).', f, 4, done); row(92, ':- table dist/3.', g, 40, false); o.push(V.text(X, 216, 'Filled: handed to the waiting goal already.', 'mut')); return V.svg(226, o.join(''));
  },
  say({ m, k }) { const f = m.best[Math.min(k, m.best.length - 1)], done = k >= m.best.length - 1, n = m.all[k].tables[0].rows.length; if (k === 0) return 'The first clause has given the lengths of the two roads from a. Nothing has been handed over yet.'; const old = k < m.best.length ? m.best[k - 1].tables[0].rows : [], now = f.tables[0].rows, gone = old.map((r, i) => r && !now[i] ? r : null).filter(Boolean); return `${done ? `With min the table is complete after ${m.best.length - 1} answers handed over. Without it there are ${n} answers so far, and one more round is always longer.` : `Handed over: ${f.fed.replace(', ', ' at distance ')}. ${gone.length ? `The answer ${TB.words(gone.map((r) => r.replace(', ', ' ')))} has been replaced by a better one.` : 'No value has improved.'} Without min the table has ${n} answers.`}`; },
});

/* ---- 16.8 absence ---- */
const BESIDE = [
  { p: TB.table + TB.graph + TB.first + 'node(a).  node(b).  node(c).  node(d).\napart(X,Y) :- node(Y), \\+ path(X,Y).\n', q: 'apart(d,Q)', why: 'Nothing on the way to `path(d,_)` asks for `apart`. Each table is complete before `\\+` decides.' },
  { p: TB.chain + TB.win, q: 'win(a)', why: 'The rule negates itself, but the goals do not: `win(a)` asks for `win(b)`, that for `win(c)`, that for `win(d)`. No goal comes back to one that is open.' },
  { p: TB.graph + TB.win, q: 'win(a)', why: 'From a the moves lead to b and c and back to a. So `\\+ win(a)` is asked while the table of `win(a)` is open, and it cannot be decided there.' },
  { p: TB.graph + TB.win, q: 'win(d)', why: 'The program is the one of the last case, but no move leaves d. Only the goals that are asked count, not the rules.' },
  { p: TB.table + TB.graph + 'path(X,Y) :- edge(X,Y).\npath(X,Y) :- path(X,Z), !, edge(Z,Y).\n', q: 'path(a,Q)', why: 'The cut stands behind a goal that has to wait. The library would run the rest, with the cut in it, once for every answer. That is not what the cut asks for, so it stops.' },
  { p: TB.table + TB.graph + TB.last + 'places(X,L) :- findall(Y, path(X,Y), L).\n', q: 'places(a,L)', why: '`findall/3` needs all answers at once. It is called by the query, outside of all open tables, so `path(a,_)` can be finished first.' },
];
Book.sketch('16/absent', {
  title: 'Can it be decided now?', kind: 'drill', paper: { reveal: true }, about: 'Each program contains a goal that needs a finished table: under a negation, before a cut, or in a findall. Is the query answered, or does it stop with an error?',
  params: { n: { value: 1, min: 1, max: BESIDE.length, step: 1, label: 'case' }, reveal: { value: false, label: 'show the result' } }, setup: ({ n }) => { const c = BESIDE[n - 1], r = Tabling.solve(c.p, c.q), clean = r.end === 'error' ? Tabling.showGoal(L.parseTerm(r.error).term.args[0]) : ''; return { c, answers: r.answers, end: r.end, error: clean, tables: r.tables.all.map((t) => [Tabling.showGoal(t.goal), STATE[t.state]]) }; }, init: () => ({ said: null }),
  draw({ m, s, p }) {
    const seen = s.said !== null || p.reveal, ok = m.end !== 'error', o = [V.label(20, 18, 'program')]; lines(o, m.c.p, 20, 38, { hot: (t) => /\\\+|!|findall/.test(t) }); o.push(V.label(400, 18, 'query') + V.code(400, 38, `?- ${m.c.q}.`, 'b', { size: 13 }) + choice(400, 54, 122, 'is answered', 'say:yes', s.said === 'yes', seen ? ok : undefined) + choice(534, 54, 122, 'error', 'say:no', s.said === 'no', seen ? !ok : undefined)); if (!seen) return V.svg(226, o.join('') + V.text(400, 112, 'Decide first.', 'mut', { size: 12 }));
    o.push(V.label(400, 106, 'result') + V.code(400, 124, ok ? V.cut(m.answers.join(' ; ') || 'no', 36) : m.error, ok ? 'b' : 'acc b', { size: 11 }) + V.label(400, 148, 'tables')); m.tables.slice(0, 8).forEach(([g, st], i) => { o.push(V.code(400 + (i % 2) * 135, 166 + (i >> 1) * 16, g, '', { size: 10.5 }) + V.text(400 + (i % 2) * 135 + V.cw(g, 10.5) + 6, 166 + (i >> 1) * 16, st, st === 'complete' ? 'mut' : 'acc', { size: 10 })); }); return V.svg(226, o.join(''));
  },
  say: ({ m, s, p }) => s.said === null && !p.reveal ? 'Which goals does the query ask for, one after the other? Does one of them need the answer of a goal that is still open?' : `${s.said ? ((s.said === 'yes') === (m.end !== 'error') ? 'Right. ' : 'No. ') : ''}${m.c.why}`,
  actions: [{ act: 'next', label: 'Next case' }], act(a, { s, p, set }) { if (a === 'next') return set({ n: p.n % BESIDE.length + 1 }); s.said = a.slice(4); },
});
