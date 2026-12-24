// How many cells may a program write before its first collection, and at least between two? Time of a program that makes garbage
// all the time, with little and with much that has to stay. In the copy that 00-prototype.sh makes:
//   node --conditions=ctk-source --stack-size=4000 p7/12-first.ts
import { compile, engines, optimize, readGoal, readProgram } from '../apps/prolog/src/index.ts';
import { conjuncts } from '../apps/prolog/src/reader.ts';
const p = 'build(0, []) :- !. build(N, [N|T]) :- M is N - 1, build(M, T). trash(0, _) :- !. trash(N, L) :- build(100, _), M is N - 1, trash(M, L). t(N, K) :- build(K, L), trash(N, L).';
console.log('20,000 lists of 100 numbers, made and given up: 32 MB of garbage\n\n| Cells of the option `first` | Lists only: collections | ms | A list of 100,000 elements stays: collections | ms |\n|---:|---:|---:|---:|---:|');
for (const first of [1024, 4096, 16384, 65536, 262144, 1048576]) console.log(`| ${first} | ${[0, 100000].map(k => {
  const c = compile(readProgram(p).clauses, conjuncts(readGoal(`t(20000, ${k})`)) as any, { first }); optimize(c);
  const e = engines.wasm(c.program, c.at.end), ms: number[] = [];
  for (let i = 0; i < 9; i++) { const t = performance.now(); if (e.start() !== 1) throw Error('no answer'); ms.push(performance.now() - t); }
  return `${e.memory().getInt32(c.at.collections, true)} | ${ms.sort((a, b) => a - b)[4].toFixed(1)}`;
}).join(' | ')} |`);
