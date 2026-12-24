// What the seven programs pay as WebAssembly, in instructions of V8's optimized code. The time of 05-cost.ts wasm changes by 30%
// when other programs run. Each version runs in a process of its own with n and with 3n rounds, three times each. The difference
// of the least counts is divided by 2n, so that starting and compiling do not count. The last column says how far the three counts
// lie apart, in percent of the result. In the copy that 00-prototype.sh makes:
//   node --conditions=ctk-source --stack-size=4000 p7/14-cost-wasm.ts [program,…]
import * as base from '../apps/prolog-base/src/index.ts';
import * as proto from '../apps/prolog/src/index.ts';
import { PROGRAMS } from '../apps/prolog/bench/programs.mjs';
import { load } from '../apps/prolog/test/reference.ts';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const VERSIONS: Record<string, [any, object]> = { before: [base, {}], 'no collector': [proto, { collect: false }], collector: [proto, {}] };
const ROUNDS: Record<string, number> = { nrev: 80000, tak: 250, qsort: 40000, queens: 400, deriv: 160000, zebra: 250, primes: 24000 };
const [only, version, rounds] = process.argv.slice(2);
if (version) {
  const { p, q, all } = (PROGRAMS as any)[only], { clauses, goals } = load(p, all ? q.replace(/\.$/, ', fail.') : q), [m, o] = VERSIONS[version];
  const c = m.compile(clauses.map(({ head, body }) => ({ head, body })), goals, o); m.optimize(c);
  const e = m.engines.wasm(c.program, c.at.end);
  for (let i = +rounds; i > 0; i--) e.start();
} else {
  const count = (name: string, v: string, n: number) => {
    const r = spawnSync('perf', ['stat', '-x', ',', '-e', 'instructions:u', process.execPath, '--conditions=ctk-source', '--stack-size=4000', '--no-liftoff', '--single-threaded', fileURLToPath(import.meta.url), name, v, String(n)], { encoding: 'utf8' });
    const value = Number(r.stderr.split('\n').find(l => l.includes('instructions'))?.split(',')[0]);
    if (r.status || !value) throw Error(r.stderr);
    return value;
  };
  console.log('| Program | Before | No collector | Collector | Greatest spread, % |\n|---|---:|---:|---:|---:|');
  for (const name of only ? only.split(',') : Object.keys(ROUNDS)) {
    const n = ROUNDS[name];
    const made = Object.keys(VERSIONS).map(v => {
      const [one, three] = [n, 3 * n].map(k => [1, 2, 3].map(() => count(name, v, k))), least = Math.min(...three) - Math.min(...one);
      return { per: least / (2 * n), spread: Math.max(...[one, three].map(xs => Math.max(...xs) - Math.min(...xs))) / least * 100 };
    });
    console.log(`| ${name} | ${made.map(m => m.per.toFixed(0)).join(' | ')} | ${Math.max(...made.map(m => m.spread)).toFixed(2)} |`);
  }
}
