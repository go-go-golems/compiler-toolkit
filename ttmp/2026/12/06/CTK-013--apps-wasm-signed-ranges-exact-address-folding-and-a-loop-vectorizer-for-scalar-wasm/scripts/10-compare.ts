// 10-compare.ts — CTK-013: the comparisons of 09-timing.sh's runs. For every benchmark and engine the smallest median
// over the runs (a slower median means interference, never faster code), then per benchmark the time of one engine
// over another for the pairs this ticket asks about (V1 against the base, V2 against V1, in each build and kind of
// module; ctk-c's modules through the three compilers; V2 on the scalar modules against V1 on clang's SIMD modules),
// with geometric means. Markdown to stdout. Run from the repository root:
//   node ttmp/2026/12/06/CTK-013--*/scripts/10-compare.ts apps/wasm/bench/results/A.json …
import { readFileSync } from 'node:fs';

type Run = { benchmarks: { name: string; engines: Record<string, { median_ns: number; checksum?: string }> }[] };
const files = process.argv.slice(2);
if (!files.length) throw new Error('usage: 10-compare.ts RESULT.json …');
const runs: Run[] = files.map(f => JSON.parse(readFileSync(f, 'utf8')));
const names = runs[0].benchmarks.map(b => b.name);
const best = (b: string, e: string) =>
  Math.min(...runs.map(r => r.benchmarks.find(x => x.name === b)?.engines[e]?.median_ns ?? Infinity));
const has = (e: string) => names.some(b => Number.isFinite(best(b, e)));
const gm = (xs: number[]) => Math.exp(xs.reduce((a, x) => a + Math.log(x), 0) / xs.length);

const pairs: [string, string][] = [
  ['v1', 'base'],
  ['v1-checked', 'base-checked'],
  ['v1+simd', 'base+simd'],
  ['v1-checked+simd', 'base-checked+simd'],
  ['v2', 'v1'],
  ['v2-checked', 'v1-checked'],
  ['v2+simd', 'v1+simd'],
  ['v2-checked+simd', 'v1-checked+simd'],
  ['v2', 'v1+simd'],
  ['v2', 'native-novec'],
  ['ctkc-v1', 'ctkc-base'],
  ['ctkc-v2', 'ctkc-v1'],
  ['ctkc-v2', 'v2'],
].filter(([a, b]) => has(a) && has(b)) as [string, string][];

console.log(`Time of one engine over another, the smallest median of ${runs.length} run(s) per cell (below 1: the first is faster).\n`);
console.log(`| benchmark | ${pairs.map(([a, b]) => `${a} / ${b}`).join(' | ')} |`);
console.log(`|---|${pairs.map(() => '---:').join('|')}|`);
const cols = pairs.map(([a, b]) => names.map(n => best(n, a) / best(n, b)));
names.forEach((n, i) => console.log(`| ${n} | ${cols.map(c => c[i].toFixed(3)).join(' | ')} |`));
console.log(`| **geometric mean** | ${cols.map(c => `**${gm(c).toFixed(3)}**`).join(' | ')} |`);

const engines = [...new Set(runs.flatMap(r => r.benchmarks.flatMap(b => Object.keys(b.engines))))].filter(e => e !== 'native');
console.log(`\nTime relative to native clang -O2 (lower is faster).\n`);
console.log(`| benchmark | ${engines.join(' | ')} |`);
console.log(`|---|${engines.map(() => '---:').join('|')}|`);
const rel = engines.map(e => names.map(n => best(n, e) / best(n, 'native')));
names.forEach((n, i) => console.log(`| ${n} | ${rel.map(c => c[i].toFixed(2)).join(' | ')} |`));
console.log(`| **geometric mean** | ${rel.map(c => `**${gm(c).toFixed(3)}**`).join(' | ')} |`);

// checksums: every engine of a benchmark at the full n (not the interpreter's smaller n_interp) in every run must agree
const atN = (r: Run, n: string) =>
  Object.entries(r.benchmarks.find(x => x.name === n)?.engines ?? {}).filter(([e]) => e !== 'wazero-interpreter').map(([, t]) => t.checksum);
const bad = names.filter(n => new Set(runs.flatMap(r => atN(r, n))).size > 1);
console.log(`\nChecksums: ${bad.length ? `DISAGREE in ${bad.join(', ')}` : 'every engine agrees in every run'}.`);
