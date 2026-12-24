// What clauses that change cost: a million changes in pieces, reversing 30 elements with stored clauses, and memory.
// node --conditions=ctk-source 32-speed.ts [engine]
import { engines, optimize, prolog } from '../../../../../../apps/prolog/src/index.ts';
import type { Options } from '../../../../../../apps/prolog/src/index.ts';

const engine = process.argv[2] ?? 'wasm';
const make = (program: string, goal: string, options: Options = {}) => { const c = prolog.open(program, { compile: options }).compile(goal); optimize(c); return { c, e: engines[engine](c.program, c.at.end) }; };
const time = (f: () => void) => { const t = performance.now(); f(); return performance.now() - t; };

// 1. Each answer is behind 100,000 steps of the loop.
const LOOP = `:- dynamic(c/1).  c(0).  s(1).  s(2).  :- dynamic(o/1).  o(1).  o(2).  o(3).
  step :- retract(c(M)), !, N is M + 1, assertz(c(N)).
  loop(0) :- !.  loop(N) :- step, M is N - 1, loop(M).
  part(1).  part(2).  part(3).  part(4).  part(5).  part(6).  part(7).  part(8).  part(9).  part(10).
  empty :- retract(o(X)), s(_), empty.  empty.
  fill(0) :- !.  fill(N) :- assertz(o(N)), M is N - 1, fill(M).`;
for (const [name, goal] of [['no call is open', 'part(_), loop(100000)'], ['a call of another predicate is open', 'o(_), part(_), loop(100000)'], ['a call of the same predicate is open', 'assertz(c(0)), c(_), part(_), loop(100000)']] as const) {
  const { e } = make(LOOP, goal), times = [time(() => e.start())];
  while (times.length < 10) times.push(time(() => e.redo()));
  console.log(`a change (retract/1 and assertz/1), ${name}: ns per step in ten pieces`.padEnd(100), times.map(t => (t * 10).toFixed(0)).join(' '));
  e.close();
}
// 2. A list of clauses that is emptied, while each retract/1 leaves a call open.
for (const n of [1000, 10000, 100000]) {
  const { e } = make(LOOP, `retractall(o(_)), fill(${n}), empty`);
  const t = Math.min(...[1, 2, 3].map(() => time(() => e.start())));
  console.log(`${n} clauses added and removed, one call open for each`.padEnd(100), `${(t * 1e6 / n).toFixed(0)} ns for each`);
  e.close();
}
// 3. Reversing 30 elements: 496 calls.
const NREV = `app([], L, L).  app([X|T], L, [X|R]) :- app(T, L, R).  nrev([], []).  nrev([X|T], R) :- nrev(T, S), app(S, [X], R).`;
const RANGE = ` range(N, N, [N]) :- !.  range(M, N, [M|T]) :- K is M + 1, range(K, N, T).  loop(0, _).  loop(N, L) :- N > 0, nrev(L, _), M is N - 1, loop(M, L).`;
const SOLVE = ` solve(true) :- !.  solve((A, B)) :- !, solve(A), solve(B).  solve(H) :- clause(H, B), solve(B).`;
for (const [name, program, goal, n] of [
  ['compiled', NREV + RANGE, 'range(1, 30, L), loop(20000, L)', 20000], ['stored', `:- dynamic(app/3).  :- dynamic(nrev/2).  ${NREV}${RANGE}`, 'range(1, 30, L), loop(2000, L), clause(app(_, _, _), _)', 2000],
  ['stored, by an interpreter with clause/2', `:- dynamic(app/3).  :- dynamic(nrev/2).  ${NREV}${RANGE}${SOLVE} loop1(0, _).  loop1(N, L) :- N > 0, solve(nrev(L, _)), M is N - 1, loop1(M, L).`, 'range(1, 30, L), loop1(2000, L)', 2000]] as const) {
  for (const index of name === 'compiled' ? [true] : [false, true]) {
    const { e } = make(program, goal, { index }), t = Math.min(...[1, 2, 3, 4, 5].map(() => time(() => e.start())));
    console.log(`reversing 30 elements, ${name}${index ? '' : ', without the kind of the first argument'}`.padEnd(100), `${(t * 1000 / n).toFixed(1)} µs`);
    e.close();
  }
}
