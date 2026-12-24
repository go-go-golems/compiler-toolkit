// The heap was tested only where a predicate is called. Here the clauses of a deep recursion end one after the other, and each
// writes a term. Before the ticket the heap runs over into the environments. In the copy that 00-prototype.sh makes:
//   node --conditions=ctk-source --stack-size=4000 p7/11-returns.ts
import * as proto from '../apps/prolog/src/index.ts';
import * as base from '../apps/prolog-base/src/index.ts';
import { conjuncts } from '../apps/prolog/src/reader.ts';
const p = 'f(0, a) :- !. f(N, X) :- M is N - 1, f(M, Y), X = g(Y, N, N, N, N, N). ok(a, _) :- !. ok(g(Y, N, N, N, N, N), N) :- M is N - 1, ok(Y, M).';
console.log('f(N, X), ok(X, N) in a heap of 1 MB. The term needs 32 bytes for each step.\n\n| N | Before | Prototype |\n|---:|---|---|');
for (const n of [1000, 20000, 28000, 31000, 40000, 60000]) console.log(`| ${n} | ${([['before', base], ['prototype', proto]] as [string, any][]).map(([name, m]) => {
  const c = m.compile(m.readProgram(p).clauses, conjuncts(m.readGoal(`f(${n}, X), ok(X, ${n})`)) as any, { heapBytes: 1 << 20, envBytes: 1 << 21, choiceBytes: 1 << 20, ...name === 'before' ? { trailBytes: 1 << 20 } : {} });
  const e = m.engines.wasm(c.program, c.at.end);
  try { const r = e.start(); return r === 2 ? 'error ' + m.writeq(c.symbols.read(e.memory(), e.memory().getInt32(c.at.error, true))).replace(/_G\d+/, '_') : ['no', 'yes'][r]; } catch (x) { return (x as Error).message; }
}).join(' | ')} |`);
