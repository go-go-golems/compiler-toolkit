// Tables of answers (tables.ts): beside apps/datalog on graphs, and beside the textbook's machine of Chapter 16.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { datalog } from '@go-go-golems/ctk-datalog';
import { prolog, readGoal, writeq } from '../src/index.ts';
import type { Term } from '../src/index.ts';
import { SPECIAL } from '../src/capture.ts';
import { args, isCall, keyOf } from '../src/clauses.ts';
import { library } from '../src/link.ts';
import { numbers } from './random.ts';
import { Tabling } from './reference.ts';
import { ASK, besideTextbook, items, nameless, run, sorted, ways } from './tables.ts';

const once = (xs: readonly string[], what: string) => assert.equal(new Set(xs).size, xs.length, `${what}: a row twice in ${xs}`);

test('path in four forms on random graphs: the rows of apps/datalog, each one once', () => {
  const next = numbers(3), graphs = Array.from({ length: 12 }, (_, g) => { const n = 2 + g % 6, p = .1 + .3 * next(); return Array.from({ length: n * n }, (_, i) => [Math.floor(i / n), i % n]).filter(() => next() < p); });
  const facts = graphs.flatMap((edges, g) => edges.map(([a, b]) => `edge(${g}, ${a}, ${b}).`)).join('\n');
  const db = datalog.open(datalog.compiler(`${facts}\npath(G, X, Y) :- edge(G, X, Y). path(G, X, Z) :- path(G, X, Y), edge(G, Y, Z).`).get('program')), want = new Map<string, string[]>();
  for (const [g, a, b] of db.relation('path').rows()) for (const [key, value] of [[`from(${g},${a})`, b], [`pair(${g})`, `${a}-${b}`]]) want.set(String(key), [...want.get(String(key)) ?? [], String(value)]);
  const program = `:- table left/3, right/3, twice/3, go/3, on/3.
    left(G, X, Y) :- edge(G, X, Y).      left(G, X, Y) :- left(G, X, Z), edge(G, Z, Y).
    right(G, X, Y) :- edge(G, X, Y).     right(G, X, Y) :- edge(G, X, Z), right(G, Z, Y).
    twice(G, X, Y) :- twice(G, X, Z), twice(G, Z, Y).     twice(G, X, Y) :- edge(G, X, Y).
    go(G, X, Y) :- on(G, X, Z), edge(G, Z, Y).            go(G, X, Y) :- edge(G, X, Y).
    on(G, X, Y) :- edge(G, X, Z), go(G, Z, Y).            on(G, X, Y) :- go(G, X, Y).
    form(left). form(right). form(twice). form(go). form(on).
    question(P-from(G, X), Y, call(P, G, X, Y)) :- form(P), node(G, X).
    question(P-pair(G), X-Y, call(P, G, X, Y)) :- form(P), node(G, 0).
    ${facts}\n${graphs.flatMap((_, g) => Array.from({ length: 2 + g % 6 }, (_, i) => `node(${g}, ${i}).`)).join(' ')}\n`;
  for (const how of ways) {
    const { rows } = run(program, { ...how, every: 60 });
    assert.equal(rows.size, 5 * (12 + 54));
    for (const [key, found] of rows) { once(found, key); assert.deepEqual(sorted(found), sorted(want.get(key.replace(/^\w+-/, '')) ?? []), `${key} ${JSON.stringify(how)}`); }
  }
});

test('the work on a circle of n nodes: tables, waiting goals, and rows that are handed to them', () => {
  const { answers, looks } = run(`:- table left/3, right/3, twice/3.
    edge(N, X, Y) :- Y is (X + 1) mod N.
    left(N, X, Y) :- edge(N, X, Y).    left(N, X, Y) :- left(N, X, Z), edge(N, Z, Y).
    right(N, X, Y) :- edge(N, X, Y).   right(N, X, Y) :- edge(N, X, Z), right(N, Z, Y).
    twice(N, X, Y) :- edge(N, X, Y).   twice(N, X, Y) :- twice(N, X, Z), twice(N, Z, Y).
    question(P-N, Y, call(P, N, 0, Y)) :- member(P, [left, right, twice]), member(N, [6, 12, 24]).`, { goal: 'ask(P-N, L), length(L, K)' });
  let before = { tables: [] as unknown[], waits: 0, handed: 0, steps: 0 };
  answers.forEach(([form, size, , count], i) => {
    const n = Number(size), now = looks[i], tables = now.tables.length - before.tables.length, waits = now.waits - before.waits, handed = now.handed - before.handed, steps = now.steps - before.steps;
    assert.equal(count, size);
    assert.deepEqual([tables, waits, handed], { left: [1, 1, n], right: [n, n, n * n], twice: [n, n * n + n, n * n * (n + 1)] }[form], `${form} ${n}`);
    assert(steps <= 2 * handed + 2, `${form} ${n}: ${steps} goals were looked at for ${handed} rows`);
    before = now;
  });
});

/** optimized WebAssembly, and with a collection at every call: enough for what is the same on all engines */
const two = [ways[0], ways[3]];

test('leader: a table that stops leading while it hands out rows is not complete', () => {
  const program = `:- table a/1, b/1.
    a(X) :- b(X).   a(1).   b(X) :- b(_), a(X).   b(2).
    first(a).   first(b).
    both(P, K, L) :- first(P), abolish_all_tables, findall(X, call(P, X), M), first(Q), Q \\== P, findall(X, call(Q, X), N), msort(M, K), msort(N, L).\n`;
  for (const how of two) {
    const { answers, looks } = run(program, { ...how, goal: 'both(P, K, L)' });
    assert.deepEqual(answers, [['a', '[1,2]', '[1,2]'], ['b', '[1,2]', '[1,2]']]);
    for (const { tables } of looks) assert.deepEqual(tables.map(t => [t.goal.replace(/#0/, '_'), t.state, sorted(t.rows)]).sort(), [['a(_)', 'complete', ['1', '2']], ['b(_)', 'complete', ['1', '2']]]);
  }
});

test('questions and rows with any term', () => {
  const program = `:- table p/1, same/2, none/0, yes/0, grow/2, r/3, s/1, fib/2, wide/9.
    p(f(X, Y, X)). p([_, _|_]). p(Z) :- p(_), Z = g(1). p(f(_, _, _)). p(f(A, _, A)). p("text").
    same(X, X). same(X, Y) :- same(Y, X).
    none :- none.   yes :- yes. yes.
    grow(N, []) :- N >= 0.   grow(N, [N, x(M, L)|L]) :- N > 0, M is N - 1, grow(M, L).
    r(X, Y, f(X, Y, Z)) :- r(Y, X, _), Z = [X|Y].   r(_, _, a).
    s(X) :- s(Y), ( Y = a, X = b(_, c) ; Y = b(Z, _), Z = d, X = e(Z) ).   s(a).
    fib(0, 0). fib(1, 1). fib(N, F) :- N > 1, A is N - 1, B is N - 2, fib(A, X), fib(B, Y), F is X + Y.
    wide(A, B, C, D, E, F, G, H, I) :- wide(B, C, D, E, F, G, H, A, I).   wide(1, _, 3, _, 5, X, 7, X, z).
    q(p(_)). q(p(f(1, _, _))). q(p(f(1, _, 2))). q(p([_])). q(p([a, b])). q(same(_, _)). q(same(X, X)). q(same(1, _)). q(same(f(X), f(_))) :- X = 2. q(none). q(yes).
    q(grow(3, _)). q(grow(2, [_, _, _|_])). q(r(_, _, _)). q(r(X, X, _)). q(r(1, 2, _)). q(s(_)). q(fib(30, _)). q(fib(3, 2)). q(wide(_, _, _, _, _, _, _, _, _)).
    question(G, G, G) :- q(G).\n`;
  const want = Tabling.solve(program + ASK, 'ask(K, L)', { answers: 100 }).answers.map(text => { const [k, l] = args(readGoal(text)).map(t => args(t)[1]); return [nameless(k), sorted(items(l).map(nameless))] as const; });
  assert.equal(want.length, 20);
  for (const how of two) {
    const { answers } = run(program, { ...how, goal: 'ask(K, L)' }), found = answers.map(([k, l]) => [k, items(readGoal(l)).map(nameless)] as const);
    for (const [goal, rows] of found) once(rows, goal);
    assert.deepEqual(found.map(([goal, rows]) => [goal, sorted(rows)]), want);
  }
});

test('the rest of a goal with a cut: the same in a row, in a question, and in a goal that waits', () => {
  // The cut in Rest is a constant of the same kind as a variable of a question. It removes the 7, and no choice that was there before.
  const program = `:- table row/2, asked/3, waits/1, taken/1.
    rest(N, X, R) :- reset(( G = ( shift(b), member(X, [N, 7]), ! ; X = none ), call(G) ), b, R), R \\== 0.
    row(X, R) :- rest(1, X, R).
    asked(X, R, Y) :- call(R), Y = X.
    waits(1).   waits(Y) :- rest(1, X, R), waits(Z), Z < 3, call(R), Y is Z + X.
    taken(C) :- rest(1, _, call_continuation(Fs)), member(F, Fs), F =.. L, member(C, L), atomic(C), \\+ integer(C), \\+ atom(C).
    fails(G, T) :- catch(G, error(type_error(T, _), _), true).
    question(plain, S-X, ( member(S, [a, b]), rest(1, X, R), call(R) )).
    question(row, S-X, ( member(S, [a, b]), row(X, R), call(R) )).
    question(asked, S-Y, ( member(S, [a, b]), rest(1, X, R), asked(X, R, Y) )).
    question(waits, Y, waits(Y)).
    question(taken, T-U, ( taken(C), fails(C, T), fails(call(C, a), U) )).\n`;
  for (const how of ways) assert.deepEqual([...run(program, how).rows].sort(), [['asked', ['a-1', 'b-1']], ['plain', ['a-1', 'b-1']], ['row', ['a-1', 'b-1']], ['taken', ['callable-callable']], ['waits', ['1', '2', '3']]]);
});

test('random programs with tables, negation, cuts, conditions and findall/3, beside the textbook', () => {
  const { questions, refused, rows } = besideTextbook(11, 16, [ways[1], ways[3]]);
  assert(questions > 100 && refused < questions / 3 && rows > 800, JSON.stringify({ questions, refused, rows }));
});

test('an error ends the evaluations inside of the catch/3, and nothing of them stays', () => {
  // tick/0 throws when it is called for the N-th time. So the error comes at every step of every program once.
  const program = `:- dynamic left/1.
    tick :- retract(left(N)), M is N - 1, asserta(left(M)), ( M =:= 0 -> throw(stop) ; true ).
    :- table right/2, twice/2, a/1, b/1, out/1, c/1.
    edge(1, 2). edge(2, 3). edge(3, 1). edge(3, 4).
    right(X, Y) :- edge(X, Y), tick.          right(X, Y) :- edge(X, Z), right(Z, Y), tick.
    twice(X, Y) :- twice(X, Z), tick, twice(Z, Y).   twice(X, Y) :- edge(X, Y).
    a(X) :- b(X), tick.  a(1).  b(X) :- b(_), tick, a(X).  b(2).
    out(X) :- right(2, X).   out(X) :- catch(twice(X, _), stop, X = caught), tick.   out(X) :- out(Y), tick, X = [Y], Y \\= [_].
    c(X) :- catch(( c(Y), tick, X is Y + 1, X < 4 ), stop, X = 9).   c(1).
    goal(right(1, _)). goal(twice(1, _)). goal(a(_)). goal(b(_)). goal(out(_)). goal(right(_, _)). goal(c(_)).
    try(N, G, R) :- retract(left(_)), asserta(left(N)), catch(( findall(G, G, _), R = done ), stop, R = stopped).
    calm(G, L) :- retract(left(_)), asserta(left(100000)), findall(G, G, L).
    left(0).
    loop(N, G) :- try(N, G, R), ( R == done -> true ; calm(G, K), abolish_all_tables, calm(G, L), abolish_all_tables, msort(K, S), msort(L, T), ( S == T -> true ; throw(differ(N, G, S, T)) ), M is N + 1, loop(M, G) ).
    go :- goal(G), loop(1, G), fail.
    go.
    calls(0) :- !.
    calls(N) :- try(5, twice(_, _), stopped), try(3, out(_), stopped), M is N - 1, calls(M).\n`;
  for (const how of two) {
    const { answers, looks } = run(program, { ...how, goal: 'member(N, [0, 1, 200]), ( N = 0 -> go ; calls(N) ), abolish_all_tables' });
    assert.equal(answers.length, 3);
    for (const l of looks) assert.deepEqual([l.tables, l.open, l.old, l.used], [[], 0, 0, looks[0].used], 'all blocks of the tables have been given back');
  }
});

test('a goal that needs all answers of a table that is not complete is refused, and the others are not; errors come where they belong', () => {
  const program = `:- table win/1, out/1, early/1, late/1, older/1, younger/1, p/1, q/1, r/1, s/1, t/1, v/1, reach/2, far/2.
    move(a, b). move(b, a). move(b, c). move(c, d). edge(1, 2). edge(2, 3). edge(3, 1).
    win(X) :- move(X, Y), \\+ win(Y).   out(X) :- shift(a), X = 1.
    p(X) :- ( p(X) -> true ; X = 1 ).   q(X) :- q(X), !.   q(1).   r(L) :- findall(X, r(X), L).
    s(X) :- once(s(X)).   s(1).   t(X) :- call(( t(Y), !, X = Y )).   t(1).   v(X) :- G = ( v(Y), X = Y ; X = 2 ), call(G).
    reach(X, Y) :- edge(X, Y).   reach(X, Y) :- reach(X, Z), edge(Z, Y).
    far(X, Y) :- reach(X, Y), \\+ edge(X, Y).
    question(G, G, G) :- member(G, [win(a), win(c), win(d), p(_), q(_), r(_), s(_), t(_), v(_), far(1, _), far(2, 1), win(_)]).
    % The goal that throws works for early/1, so the catch/3 around the younger table must not see the error.
    early(X) :- early(Y), Y == 1, throw(error(ouch, _)), X = Y.   early(1).   early(X) :- catch(late(X), _, X = wrong).   late(5).
    % The goal of younger/1 that waits for older/1 goes with the evaluation that the error ends. The rows of older/1 come later.
    older(X) :- catch(younger(X), _, X = caught).   older(1).   younger(X) :- older(X).   younger(_) :- throw(error(oops, _)).
    question(early, X, early(X)).   question(late, X, late(X)).   question(older, X, older(X)).   question(younger, X, younger(X)).
    question(shift, R, reset(out(_), a, R)).   question(inside, B, reset(shift(B), B, _)).\n`;
  const error = (asked: string, needed: string) => [`incomplete_table(${asked},${needed})`];
  for (const how of two) assert.deepEqual([...run(program, how).rows].map(([goal, rows]) => [goal, rows]), [
    ['win(a)', error('win(a)', 'win(b)')], ['win(c)', ['win(c)']], ['win(d)', []], ['p(_A)', error('p(_A)', 'p(_B)')], ['q(_A)', error('q(_A)', 'q(_B)')], ['r(_A)', error('r(_A)', 'r(_B)')],
    ['s(_A)', error('s(_A)', 's(_B)')], ['t(_A)', error('t(_A)', 't(_B)')], ['v(_A)', ['v(2)']], ['far(1,_A)', ['far(1,3)', 'far(1,1)']], ['far(2,1)', ['far(2,1)']], ['win(_A)', error('win(b)', 'win(a)')], ['early', ['ouch']], ['late', ['5']], ['older', ['caught', '1']], ['younger', ['oops']], ['shift', ['permission_error(capture,goal,out(_A))']], ['inside', ['_A']]]);
});

test('tables that are forgotten while a call reads them; and what abolish_all_tables/0 leaves', () => {
  const program = `:- table n/1, m/1, up/2.
    n(X) :- member(X, [1, 2, 3, 4]).   m(X) :- member(X, [f(7), 6, f(5)]).       % m/1 gets the memory of n/1 if that is free
    up(X, Y) :- X < 5, Y is X + 1.   up(X, Y) :- up(X, Z), Z < 5, abolish_all_tables, Y is Z + 1.
    pair(X, Y) :- n(X), abolish_all_tables, findall(Z, m(Z), [_, _, _]), n(Y), Y >= X, ( X = 4 -> abolish_all_tables ; true ).   pair(1, Y) :- up(1, Y).\n`;
  for (const how of two) {
    const { answers, looks } = run(program, { ...how, goal: 'pair(X, Y)' });
    assert.deepEqual(answers.map(a => a.join('-')), ['1-1', '1-2', '1-3', '1-4', '2-2', '2-3', '2-4', '3-3', '3-4', '4-4', '1-2', '1-3', '1-4', '1-5']);
    for (const l of looks) assert(l.old <= 2 && l.tables.length <= 2, `${l.old} old tables`);
    assert.deepEqual([looks[9].old, looks[9].tables.length], [0, 0]);
  }
});

test('no plain frame of the library has an address: such a word would be taken for a term when the frame is copied', () => {
  // The places where addresses are made, and from there all arguments that get one. A name is a place: `$goal/2 1` is the second argument.
  const made = new Set(['$barrier/1 0', '$newest/1 0', '$side/1 0', '$in_findall/1 0', '$first/3 1', '$first/3 2', '$next/4 3', '$table/4 1', '$asked/3 1', '$behind/2 0', '$waiting/5 3', '$first_row/2 0', '$row_after/2 0']);
  // The calls that can run goals of the program, which can take the rest of what runs out of the stacks.
  const user = new Set(['$run/1', '$resume/1', '$enter/1']), clauses = library().map(({ head, body }) => ({ head, body, key: keyOf(head) }));
  const has = (t: Term, v: Term): boolean => t === v || args(t).some(x => has(x, v));
  const addresses = (c: typeof clauses[number]) => new Set([c.head, ...c.body].flatMap(g => args(g).filter((x, i) => x.type === 'var' && made.has(`${keyOf(g)} ${i}`))));
  for (let size = -1; size !== made.size + user.size;) {
    size = made.size + user.size;
    for (const c of clauses) {
      if (c.body.some(g => user.has(keyOf(g)))) user.add(c.key);
      const own = addresses(c);
      for (const g of [c.head, ...c.body.filter(isCall)]) args(g).forEach((x, i) => { if (own.has(x)) made.add(`${keyOf(g)} ${i}`); });
    }
  }
  assert(made.has('$or/3 2') && made.has('$row/3 2') && made.has('$read_clause/6 5') && user.has('forall/2'));
  const wrong: string[] = [], number = new Map<string, number>();
  for (const c of clauses) {
    const k = (number.get(c.key) ?? 0) + 1, own = addresses(c); let chunk = 0;
    number.set(c.key, k);
    c.body.forEach((g, i) => {
      if (!isCall(g)) return;
      const rest = c.body.slice(i + 1), name = `${c.key} ${k}.${++chunk}`, kept = [...own].filter(v => rest.some(x => has(x, v)));
      // A cut that is still to come refuses the frame anyway.
      if (user.has(keyOf(g)) && kept.length && !(name in SPECIAL) && !rest.some(x => keyOf(x) === '!/0')) wrong.push(`${name}: ${kept.map(v => writeq(v))}`);
    });
  }
  assert.deepEqual(wrong, []);
});

test('large questions, rows and waiting goals; a full store; and the heap of a long evaluation', () => {
  const program = `:- table keep/2, wait/2, deep/2, count/1, big/1, two/1, sum/2.
    list(0, []) :- !.   list(N, [N, f(_)|L]) :- M is N - 1, list(M, L).
    keep(L, L).
    wait(N, L) :- wait(N, K), K = [_|_], L = K.   wait(N, L) :- list(N, L).   wait(_, []).
    deep(N, X) :- walk(N, N, X).   deep(_, 0).   walk(0, N, X) :- !, deep(N, Y), Y < 3, X is Y + 1.   walk(M, N, X) :- K is M - 1, walk(K, N, X), true.
    count(0).   count(X) :- count(Y), Y < 20000, X is Y + 1.
    big(X) :- list(14000, X).   two([]).   two(X) :- list(14000, X).      % a row of 336 KB: 24 bytes for each N
    sum(R, X) :- list(19000, L), sum(R, Y), Y = [_|_], last(L, _), X = 1.   sum(second, []).   sum(_, X) :- list(25000, X).
    last([X], X) :- !.   last([_|L], X) :- last(L, X).
    size(G, X, N) :- findall(X, G, L), items(L, 0, N).   items([], N, N).   items([X|L], M, N) :- ( X = [_|_] -> items(X, M, K) ; K is M + 1 ), items(L, K, N).
    question(keep, N, ( list(3000, L), size(keep(L, X), X, N) )).
    question(wait, N, size(wait(3000, X), X, N)).
    question(deep, N, size(deep(2000, X), X, N)).
    % Beside a list of 36000 a heap of 1 MB has room for 160 KB. A goal with 456 KB and its row with 600 KB are too much together.
    question(big, N, big([N|_])).   question(again, N, ( list(36000, L), big([N|_]), last(L, _) )).
    question(two, N, two([N|_])).   question(second, N, ( list(36000, L), two([N|_]), last(L, _) )).
    question(copy, N, ( list(22000, L), keep(L, [N|_]), last(L, _) )).   % the evaluation has a copy of the question
    question(sum(R), X, sum(R, X)) :- member(R, [first, second]).       % whether the large row is the first one that the goal gets
    question(count, N, ( abolish_all_tables, size(count(X), X, N) )).
    question(full, N, size(count(X), X, N)).\n`;
  const want = [['keep', ['6000']], ['wait', ['6001']], ['deep', ['4']], ['big', ['14000']], ['again', ['resource_error(memory)']], ['two', ['14000']], ['second', ['resource_error(memory)']], ['copy', ['resource_error(memory)']], ['sum(first)', ['resource_error(memory)']], ['sum(second)', ['resource_error(memory)']], ['count', ['20001']]], sizes = { heapBytes: 1 << 20, storeBytes: 1 << 22, sideBytes: 1 << 20 };
  const { rows, compiled, engine } = run(program, { compile: { ...sizes, collect: true }, engine: 'native', goal: 'ask(K, L), K \\== full', every: 100 });
  assert.deepEqual([...rows], want);
  assert(engine.memory().getInt32(compiled.at.collections, true) >= 5, 'the heap has been collected');
  // Without room for the rows there is an error. The table goes, and the next question finds room again.
  const { answers, looks } = run(program, { compile: { ...sizes, storeBytes: 1 << 18, collect: true }, goal: 'member(K, [full, deep, full, deep]), ask(K, L)' });
  assert.deepEqual(answers.map(a => a[1]), ['resource_error(memory)', '[4]', 'resource_error(memory)', '[4]']);
  assert.equal(looks[1].used, looks[3].used);
});

test('the directive, what the interface tells about it, and programs without tables', () => {
  const path = (names: string) => prolog.open(`:- table ${names}.\np(X, Y) :- p(X, Z), e(Z, Y).\np(X, Y) :- e(X, Y).\ne(1, 2). e(2, 1). q. r(3).`);
  for (const names of ['p/2', 'p/2, q/0', '[p/2, r/1]', 'p(_, _)', 'p(_, _), r/1', '(p/2, q/0, r/1)']) assert.deepEqual(path(names).query('p(1, X), q, r(3)').all().map(String), ['X = 2', 'X = 1'], names);
  assert.deepEqual([...prolog.open(':- table(p/1).\np(1).\nq.').predicates.values()].map(p => [p.key, p.tabled]), [['p/1', true], ['q/0', false]]);
  assert.deepEqual(prolog.open(':- table p/1.').query('p(X)').all(), []);
  for (const [text, message] of [[':- table p(_, min).', /only Name\/Arity or a pattern/], [':- table p(X).\n:- dynamic p/1.', /cannot be dynamic and have tables/], [':- dynamic p/1.\n:- table p/1.', /cannot be dynamic and have tables/], [':- table 3.', /expected Name\/Arity/], [':- table append(_, X).\n:- table atom/1.', /is built in/], [':- table path/2 .\n:- table.', /expected Name\/Arity|a directive/]] as const)
    assert.throws(() => prolog.open(text).query('true').all(), message, text);
  const { at, names } = prolog.open('p(1).').compile('p(X)');
  assert.deepEqual([at.readers - at.store, names.functions.filter(n => /asked|table/.test(n))], [0, []]);
});
