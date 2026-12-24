// How deep a term may be nested before a function of the machine that calls itself fills the host's stack, and what happens
// then: $unify (all arguments but the last), $eval and $body. In the copy that 00-prototype.sh makes:
//   node --conditions=ctk-source --stack-size=4000 p7/09-depth.ts
import { answers, compile, engines, optimize, readGoal, readProgram, Uncaught, writeq } from '../apps/prolog/src/index.ts';
import { conjuncts } from '../apps/prolog/src/reader.ts';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const LEFT = 'left(0, a) :- !. left(N, f(T, g)) :- M is N - 1, left(M, T). right(0, a) :- !. right(N, f(g, T)) :- M is N - 1, right(M, T). sum(0, 1) :- !. sum(N, T + 1) :- M is N - 1, sum(M, T). last(0, 1) :- !. last(N, 1 + T) :- M is N - 1, last(M, T). ors(0, true) :- !. ors(N, (T , true)) :- M is N - 1, ors(M, T). ands(0, true) :- !. ands(N, (true , T)) :- M is N - 1, ands(M, T). ';
const CASES: [string, string][] = [
  ['$unify, first argument', 'left(N, T), left(N, U), T = U'], ['$unify, last argument', 'right(N, T), right(N, U), T = U'],
  ['$eval, left operand', 'sum(N, T), X is T, X > 0'], ['$eval, right operand', 'last(N, T), X is T, X > 0'],
  ['$body, left of a comma', 'ors(N, T), call(T)'], ['$body, right of a comma', 'ands(N, T), call(T)'],
  ['$copy, first argument', 'left(N, T), findall(T, true, [_])'], ['the collector, first argument', 'left(N, T), left(1000000, _), T = f(_, _)'],
];
const [engine, which, depth] = process.argv.slice(2);
if (depth) {
  const c = compile(readProgram(`${LEFT} t(N) :- ${CASES[+which][1]}.`).clauses, conjuncts(readGoal(`t(${depth})`)) as any, { sideBytes: 64 << 20 });
  optimize(c);
  const e = engines[engine](c.program, c.at.end);
  try { console.log(answers(c, e, 1).length ? 'yes' : 'no'); } catch (x) { console.log(x instanceof Uncaught ? 'error ' + writeq(x.term) : (x as Error).message); }
} else {
  const run = (engine: string, which: number, depth: number) => { const r = spawnSync(process.execPath, ['--conditions=ctk-source', fileURLToPath(import.meta.url), engine, String(which), String(depth)], { encoding: 'utf8' }); return r.signal ? `the process ends with ${r.signal}` : r.stdout.trim() || r.stderr.split('\n').find(l => /Error/.test(l)) || `exit ${r.status}`; };
  console.log('| Function | Engine | Works for a depth of | Does not for | What happens then |\n|---|---|---:|---:|---|');
  for (const [i, [name]] of CASES.entries()) for (const engine of ['wasm', 'native']) {
    let good = 0, bad = 0, why = '';
    for (const n of [1000, 3000, 10000, 30000, 100000, 300000, 1000000]) { const got = run(engine, i, n); if (got === 'yes') good = n; else { bad = n; why = got; break; } }
    console.log(`| ${name} | ${engine} | ${good} | ${bad || '-'} | ${why || '-'} |`);
  }
}
