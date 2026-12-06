// 06-combine-runs.ts — combine benchmark result files of identical code as CTK-006's scripts/12-combine-runs.ts does
// (for each benchmark and engine the smallest median over the runs: a slower median means interference, never faster
// code), for every engine the files have (gcc and the +simd columns included): the times relative to native and to
// wazero's compiler, and their geometric means. A +simd engine is compared with native (clang -O2, which vectorizes)
// and with wazero-compiler+simd. Run from anywhere:
//   node 06-combine-runs.ts A.json B.json …
import { readFileSync } from 'node:fs';

type Run = { benchmarks: { name: string; engines: Record<string, { median_ns: number }> }[] };
const runs: Run[] = process.argv.slice(2).map(f => JSON.parse(readFileSync(f, 'utf8')));
if (runs.length === 0) throw new Error('usage: 06-combine-runs.ts RESULT.json …');
const engines = Object.keys(runs[0].benchmarks[0].engines).filter(e => e !== 'native' && e !== 'wazero-interpreter' && runs.every(r => r.benchmarks.every(b => b.engines[e])));
const best = (name: string, e: string) => Math.min(...runs.map(r => r.benchmarks.find(x => x.name === name)!.engines[e].median_ns));
const gm = (xs: number[]) => Math.exp(xs.reduce((a, x) => a + Math.log(x), 0) / xs.length);
const names = runs[0].benchmarks.map(b => b.name);
for (const [title, base] of [
  ['native (clang -O2)', (_e: string) => 'native'],
  ["wazero's compiler (a +simd engine: wazero-compiler+simd)", (e: string) => (e.endsWith('+simd') && engines.includes('wazero-compiler+simd') ? 'wazero-compiler+simd' : 'wazero-compiler')],
] as const) {
  const cols = engines.filter(e => base(e) !== e);
  console.log(`\nTime relative to ${title}, ${runs.length} run(s), smallest median per cell; lower is faster\n`);
  console.log(`| benchmark | ${cols.join(' | ')} |`);
  console.log(`|---|${cols.map(() => '---:').join('|')}|`);
  const q: Record<string, number[]> = Object.fromEntries(cols.map(e => [e, []]));
  for (const n of names) {
    const cells = cols.map(e => {
      const r = best(n, e) / best(n, base(e));
      q[e].push(r);
      return r.toFixed(2);
    });
    console.log(`| ${n} | ${cells.join(' | ')} |`);
  }
  console.log(`| **geometric mean** | ${cols.map(e => `**${gm(q[e]).toFixed(2)}**`).join(' | ')} |`);
}
