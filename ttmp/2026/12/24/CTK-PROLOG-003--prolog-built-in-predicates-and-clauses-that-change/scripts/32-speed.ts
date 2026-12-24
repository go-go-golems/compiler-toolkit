// What clauses that change cost: a million changes in ten pieces, clauses that wait for calls, and reversing 30 elements with stored
// clauses. And the seven programs, which change nothing. On uu: gate/80-clauses-speed.ts.
//   node --conditions=ctk-source --stack-size=4000 32-speed.ts [wasm|native]
import { engines, optimize, prolog } from '../../../../../../apps/prolog/src/index.ts';
import { PROGRAMS } from '../../../../../../apps/prolog/bench/programs.mjs';

const only = process.argv[2], row = (...cells: (string | number)[]) => console.log(`| ${cells.join(' | ')} |`);
const make = (engine: string, program: string, goal: string) => { const c = prolog.open(program).compile(goal); optimize(c); return engines[engine](c.program, c.at.end); };
const time = (f: () => void) => { const t = performance.now(); f(); return performance.now() - t; }, best = (n: number, f: () => void) => Math.min(...Array.from({ length: n }, () => time(f)));

const LOOP = `:- dynamic(c/1).  c(0).  s(1).  s(2).  :- dynamic(o/1).  o(1).  o(2).  o(3).
  step :- retract(c(M)), !, N is M + 1, assertz(c(N)).
  loop(0) :- !.  loop(N) :- step, M is N - 1, loop(M).
  part(1).  part(2).  part(3).  part(4).  part(5).  part(6).  part(7).  part(8).  part(9).  part(10).
  empty :- retract(o(X)), s(_), empty.  empty.
  fill(0) :- !.  fill(N) :- assertz(o(N)), M is N - 1, fill(M).`;
const RANGE = ` range(N, N, [N]) :- !.  range(M, N, [M|T]) :- K is M + 1, range(K, N, T).  loop(0, _).  loop(N, L) :- N > 0, `;
const NREV = `app([], L, L).  app([X|T], L, [X|R]) :- app(T, L, R).  nrev([], []).  nrev([X|T], R) :- nrev(T, S), app(S, [X], R).`;
// The kind of the first argument says nothing here: it is always a variable.
const SECOND = `app(_, [], L, L).  app(U, [X|T], L, [X|R]) :- app(U, T, L, R).  nrev(_, [], []).  nrev(U, [X|T], R) :- nrev(U, T, S), app(U, S, [X], R).`;
const SOLVE = ` solve(true) :- !.  solve((A, B)) :- !, solve(A), solve(B).  solve(H) :- clause(H, B), solve(B).`;
const REST = ` M is N - 1, loop(M, L).`, USED = 'range(1, 30, L), loop(2000, L), findall(B, clause(nrev([], []), B), _)';

for (const engine of only ? [only] : ['native', 'wasm']) {
  console.log(`\n## ${engine}\n`);
  row('ns for one change (`retract/1` and `assertz/1`), a million in ten pieces', ...Array.from({ length: 10 }, (_, i) => i + 1));
  row('---', ...Array(10).fill('---:'));
  for (const [name, goal] of [['no call is open', 'part(_), loop(100000)'], ['a call of another predicate is open', 'o(_), part(_), loop(100000)'], ['a call of the same predicate is open', 'assertz(c(0)), c(_), part(_), loop(100000)']]) {
    const e = make(engine, LOOP, goal), times = [time(() => e.start())];
    while (times.length < 10) times.push(time(() => e.redo()));
    row(name, ...times.map(t => (t * 10).toFixed(0)));
    e.close();
  }
  console.log();
  row('N clauses are added and removed, and each `retract/1` stays open', 'ns for each clause'); row('---', '---:');
  for (const n of [1000, 10000, 100000]) { const e = make(engine, LOOP, `retractall(o(_)), fill(${n}), empty`); row(n, (best(5, () => e.start()) * 1e6 / n).toFixed(0)); e.close(); }
  console.log();
  row('Reversing 30 elements, 496 calls', 'µs'); row('---', '---:');
  for (const [name, program, goal, n] of [
    ['compiled', NREV + RANGE + 'nrev(L, _),' + REST, 'range(1, 30, L), loop(20000, L)', 20000],
    ['stored clauses', `:- dynamic((app/3, nrev/2)).  ${NREV}${RANGE}nrev(L, _),${REST}`, USED, 2000],
    ['stored clauses, the list is the second argument', `:- dynamic((app/4, nrev/3)).  ${SECOND}${RANGE}nrev(u, L, _),${REST}`, USED.replace('nrev([], [])', 'nrev(u, [], [])'), 2000],
    ['stored clauses, run by a small interpreter with `clause/2`', `:- dynamic((app/3, nrev/2)).  ${NREV}${RANGE}solve(nrev(L, _)),${REST}${SOLVE}`, USED, 2000]] as const) {
    const e = make(engine, program, goal);
    if (e.start() !== 1) throw Error(name);
    row(name, (best(8, () => e.start()) * 1000 / n).toFixed(1));
    e.close();
  }
  console.log();
  row('Program', 'µs for one run'); row('---', '---:');
  for (const [name, { p, q, all }] of Object.entries(PROGRAMS) as [string, { p: string; q: string; all?: boolean }][]) {
    const e = make(engine, p, all ? q.replace(/\.\s*$/, '') + ', fail' : q);
    let n = 1;
    while (time(() => e.bench(n)) < 20) n *= 2;
    row(name, (best(12, () => e.bench(n)) / n * 1000).toPrecision(3));
    e.close();
  }
}
