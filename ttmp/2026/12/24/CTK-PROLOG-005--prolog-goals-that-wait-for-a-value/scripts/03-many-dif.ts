// A bad case for dif/2: two lists of N variables, all equal in pairs at the end, bound one after the other from the front or from the
// back. Is the work quadratic?
//   node --conditions=ctk-source --stack-size=4000 03-many-dif.ts
import { engines, optimize, prolog } from '../../../../../../apps/prolog/src/index.ts';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const P = `same([], []).  same([X|L], [X|M]) :- same(L, M).
  all([], _).  all([X|L], X) :- all(L, X).
  put([], []).  put([1|L], [1|M]) :- put(L, M).`;
const CASES: Record<string, (n: number) => string> = {
  'each pair becomes 1, from the front': n => `length(L, ${n}), length(M, ${n}), dif([x|L], [x|M]), \\+ put(L, M)`,
  'each pair becomes equal, from the front': n => `length(L, ${n}), length(M, ${n}), dif([x|L], [x|M]), \\+ same(L, M)`,
  'each pair becomes 1, from the back': n => `length(L, ${n}), length(M, ${n}), dif([x|L], [x|M]), reverse(L, A), reverse(M, B), \\+ put(A, B)`,
  'all of the second list are one variable, and the others become equal to it': n => `length(L, ${n}), length(M, ${n}), all(M, T), dif([x|L], [x|M]), \\+ same(L, M)`,
  'no dif/2, from the front': n => `length(L, ${n}), length(M, ${n}), \\+ \\+ put(L, M)`,
};
const make = (name: string, n: number) => { const c = prolog.open(P).compile(CASES[name](n)); optimize(c); return engines.wasm(c.program, c.at.end); };
if (process.argv[2] === 'run') { const e = make(process.argv[3], +process.argv[4]); if (e.start() !== 1) throw Error('no answer'); e.bench(+process.argv[5]); process.exit(); }
const instructions = (name: string, n: number, rounds: number) => {
  const r = spawnSync('perf', ['stat', '-x', ',', '-e', 'instructions:u', process.execPath, '--conditions=ctk-source', '--stack-size=4000', '--no-liftoff', '--single-threaded', fileURLToPath(import.meta.url), 'run', name, String(n), String(rounds)], { encoding: 'utf8' }), x = Number(r.stderr.split('\n').find(l => l.includes('instructions'))?.split(',')[0]);
  if (r.status || !x) throw Error(r.stderr);
  return x;
};
const SIZES = [500, 1000, 2000], ROUNDS = 10;
console.log(`Millions of instructions for one run, WebAssembly.\n\n| | ${SIZES.map(n => `N = ${n}`).join(' | ')} |\n|---|${'---:|'.repeat(SIZES.length)}`);
for (const name of Object.keys(CASES)) console.log(`| ${name} | ${SIZES.map(n => ((instructions(name, n, 3 * ROUNDS) - instructions(name, n, ROUNDS)) / 2 / ROUNDS / 1e6).toFixed(2)).join(' | ')} |`);
