// What a program may define, and an engine after an uncaught error.
import { answers, engines, Uncaught } from '../apps/prolog/src/index.ts';
import { build, solve } from './solve.ts';
for (const [p, q] of [['once(X) :- X = 1.', 'once(X)'], ['call(X, Y) :- X = Y.', 'true'], ['(a , b) :- a.', 'true'], ['X = Y :- true.', 'true'], ["'$goal'(X, Y) :- X = Y.", 'true'], ["p :- '$cut'(1).", 'p'], ["p(X) :- X = '$cut'(1).", 'p(X)'], ['append([], L, L).', 'append(X, a, a)'], ['findall(X, G, L) :- L = own(X, G).', 'findall(a, b, L)'], ['p.', 'p, 1'], ['p :- q, 1.', 'p'], [':- dynamic(q/1).\np(X) :- q(X).\np(0).', 'p(X)'], [':- dynamic(q/1).\np(G) :- G = q(_), call(G).\np(0).', 'p(X)']]) {
  let r; try { r = solve(p, q); } catch (e) { r = 'refused: ' + (e as Error).message; }
  console.log(`${p.replace(/\n/g, ' ')} ?- ${q}`.padEnd(66), r);
}
for (const engine of ['mid', 'wasm', 'native']) {
  const c = build('p(1). p(2).', 'p(X), ( X > 1 -> throw(X) ; true )', { opt: true }), e = engines[engine](c.program, c.at.end);
  console.log(engine, 'start, redo, redo, redo, start:', e.start(), e.redo(), e.redo(), e.redo(), e.start());
  try { answers(c, e); } catch (x) { console.log(engine, 'term', (x as Uncaught).term, 'answers before it', (x as Uncaught).found.length); }
  e.close();
}
