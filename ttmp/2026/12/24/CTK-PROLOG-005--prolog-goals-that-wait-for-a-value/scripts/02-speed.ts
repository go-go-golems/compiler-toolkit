// What goals that wait cost.
//   node --conditions=ctk-source --stack-size=4000 02-speed.ts count [wasm|native]    instructions, with perf: they do not depend on other work
//   node --conditions=ctk-source --stack-size=4000 02-speed.ts time [wasm|native]     for uu: gate/85-waiting-speed.ts
// 1. The seven programs as they are, and in a run in which goals could wait, but none does. 2. Eight queens: the tests behind the
// places, and the same tests in front of them with freeze/2. 3. A list whose elements are made when somebody asks for them.
import { engines, optimize, prolog } from '../../../../../../apps/prolog/src/index.ts';
import { PROGRAMS } from '../../../../../../apps/prolog/bench/programs.mjs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const QUEENS = `safe([]).  safe([Q|Qs]) :- apart(Qs, Q, 1), safe(Qs).
  apart([], _, _).  apart([R|Rs], Q, D) :- test(Q, R, D), E is D + 1, apart(Rs, Q, E).
  place([], []).  place([Q|Qs], Ns) :- select(Q, Ns, Rest), place(Qs, Rest).
  select(X, [X|T], T).  select(X, [H|T], [H|R]) :- select(X, T, R).`;                  // logic/textbook/lib/11.js, chapter 11
const Qs = '[A,B,C,D,E,F,G,H]', Ns = '[1,2,3,4,5,6,7,8]', N = 10000;
const LIST = `take(0, _) :- !.  take(N, [_|L]) :- M is N - 1, take(M, L).  nat(N, [N|L]) :- M is N + 1, more(M, L).`;
interface Case { p: string; q: string }
const CASES: Record<string, Case> = {
  'queens, the tests are last': { p: `${QUEENS}  test(Q, R, D) :- Q =\\= R + D, Q =\\= R - D.`, q: `Qs = ${Qs}, place(Qs, ${Ns}), safe(Qs), fail` },
  'queens, the tests wait': { p: `${QUEENS}  test(Q, R, D) :- freeze(Q, freeze(R, ( Q =\\= R + D, Q =\\= R - D ))).`, q: `Qs = ${Qs}, safe(Qs), place(Qs, ${Ns}), fail` },
  [`${N} elements, made and then read`]: { p: `${LIST}  more(N, []) :- N > ${N}, !.  more(N, L) :- nat(N, L).`, q: `nat(0, L), take(${N}, L)` },
  [`${N} elements, each made when it is read`]: { p: `${LIST}  more(N, L) :- freeze(L, nat(N, L)).`, q: `nat(0, L), take(${N}, L)` },
};
const goal = (name: string) => { const { q, all } = (PROGRAMS as any)[name]; return q.replace(/\.\s*$/, '') + (all ? ', fail' : ''); };
for (const [name, { p }] of Object.entries(PROGRAMS) as [string, { p: string }][]) {
  CASES[name] = { p, q: goal(name) };
  CASES[name + ' +'] = { p: `${p}\n'can wait' :- freeze(_, true).`, q: `( \\+ \\+ 'can wait', fail ; true ), ${goal(name)}` };
}
const make = (engine: string, name: string) => { const { p, q } = CASES[name], c = prolog.open(p).compile(q); optimize(c); return engines[engine](c.program, c.at.end); };
const row = (...cells: (string | number)[]) => console.log(`| ${cells.join(' | ')} |`);

const [what = 'count', only, name, n] = process.argv.slice(2);
if (what === 'rounds') { make(only, name).bench(+n); process.exit(); }
function measure(engine: string, name: string): number {
  if (what === 'time') {
    const e = make(engine, name), time = (n: number) => { const t = performance.now(); e.bench(n); return performance.now() - t; };
    let n = 1;
    while (time(n) < 20) n *= 2;
    const best = Math.min(...Array.from({ length: 16 }, () => time(n))) / n * 1000;
    e.close();
    return best;
  }
  const run = (n: number) => {
    const r = spawnSync('perf', ['stat', '-x', ',', '-e', 'instructions:u', process.execPath, '--conditions=ctk-source', '--stack-size=4000', '--no-liftoff', '--single-threaded', fileURLToPath(import.meta.url), 'rounds', engine, name, String(n)], { encoding: 'utf8' });
    const x = Number(r.stderr.split('\n').find(l => l.includes('instructions'))?.split(',')[0]);
    if (r.status || !x) throw Error(r.stderr);
    return x;
  };
  const rounds = /queens/.test(name) ? 20 : /elements/.test(name) ? 400 : ({ nrev: 40000, tak: 200, qsort: 20000, deriv: 80000, zebra: 200, primes: 10000 } as Record<string, number>)[name.replace(' +', '')];
  return (run(3 * rounds) - run(rounds)) / (2 * rounds);
}
const unit = what === 'time' ? 'µs' : 'instructions', show = (x: number) => what === 'time' ? x.toPrecision(3) : x.toFixed(0);
for (const engine of only ? [only] : ['native', 'wasm']) {
  console.log(`\n## ${engine}, ${unit} for one run\n`);
  row('Program', 'no goal can wait', 'goals can wait, and none does', 'ratio'); row('---', '---:', '---:', '---:');
  for (const name of Object.keys(PROGRAMS)) { const [a, b] = [name, name + ' +'].map(x => measure(engine, x)); row(name, show(a), show(b), (b / a).toFixed(2)); }
  console.log();
  row('Program', unit); row('---', '---:');
  for (const name of Object.keys(CASES).slice(0, 4)) row(name, show(measure(engine, name)));
}
