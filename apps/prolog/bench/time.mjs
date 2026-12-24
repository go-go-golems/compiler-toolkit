// Microseconds for one run of each program: the best of three to five samples, each at least 0.3 s long.
// npm run -s speed -w apps/prolog -- nrev,queens
import { createRequire } from 'node:module';
import { compile, engines, optimize } from '../src/index.ts';
import { PROGRAMS } from './programs.mjs';

createRequire(import.meta.url)('@go-go-golems/ctk-logic-textbook/engines')(9);
const SWIPL = process.env.SWIPL ? (await import(process.env.SWIPL)).default : null;
const best = (run, samples = 5, floor = 300) => {               // run(n) -> does n repetitions
  let n = 1, t = 0;
  for (;;) { const s = performance.now(); run(n); t = performance.now() - s; if (t > floor) break; n = Math.max(n + 1, Math.ceil(n * Math.min(20, 1.3 * floor / Math.max(t, 0.05)))); }
  let b = t / n;
  for (let i = 1; i < samples; i++) { const s = performance.now(); run(n); b = Math.min(b, (performance.now() - s) / n); }
  return b * 1000;
};
const only = process.argv[2]?.split(',');
const rows = [];
for (const [name, { p, q, all }] of Object.entries(PROGRAMS)) {
  if (only && !only.includes(name)) continue;
  const query = all ? q.replace(/\.$/, ', fail.') : q;
  const row = { name };
  const r0 = Index.load(p, query, { limit: 1e9 }); r0.machine.next(); row.calls = r0.machine.calls;
  row.book = best((n) => { for (let i = 0; i < n; i++) { const m = Index.load(p, query, { limit: 1e9 }).machine; m.next(); } }, 3);
  const setup = best((n) => { for (let i = 0; i < n; i++) Index.load(p, query, { limit: 1e9 }); }, 3);
  row.book -= setup;
  const clauses = r0.clauses.map(c => ({ head: c.head, body: c.body }));
  const variants = { 'wasm plain': ['wasm', {}, false], 'wasm': ['wasm', {}, true], 'wasm, H global': ['wasm', { heapTop: 'global' }, true], 'wasm, no index': ['wasm', { index: false }, true], 'wasm, no shallow': ['wasm', { shallow: false }, true], 'native plain': ['native', {}, false], 'native': ['native', {}, true], 'native, H global': ['native', { heapTop: 'global' }, true] };
  for (const [v, [engine, options, opt]] of Object.entries(variants)) {
    const c = compile(clauses, r0.goals, options);
    if (opt) optimize(c);
    const e = engines[engine](c.program, c.at.end);
    e.bench(1);
    row[v] = best((n) => e.bench(n));
    e.close();
  }
  if (SWIPL) {
    const swi = await SWIPL({ arguments: ['-q', '-O'], print() {}, printErr() {} });
    swi.FS.writeFile('/p.pl', ':- set_prolog_flag(optimise, true).\n' + p + `\nbench(N) :- between(1, N, _), \\+ \\+ goal, fail.\nbench(_).\ngoal :- ${query.replace(/\.$/, '')}, !.\ngoal.\n`);
    const ok = swi.prolog.query("load_files('/p.pl', [silent(true)])").once();
    row.swi = best((n) => { const a = swi.prolog.query(`bench(${n})`).once(); if (a.error || !a.success) throw Error('swi: ' + a.message); }, 3);
  }
  rows.push(row);
  console.log(name.padEnd(8), Object.entries(row).slice(1).map(([k, v]) => `${k} ${k === 'calls' ? v : v < 10 ? v.toFixed(2) : v.toFixed(0)}`).join(' | '));
}
console.log(JSON.stringify(rows));
