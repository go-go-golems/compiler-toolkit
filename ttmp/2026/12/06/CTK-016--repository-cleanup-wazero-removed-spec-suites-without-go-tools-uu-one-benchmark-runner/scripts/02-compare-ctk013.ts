// 02-compare-ctk013.ts — CTK-016: the proof that tools/bench reproduces an existing table. CTK-013's "Time relative
// to native clang -O2" table on uu (various/timing/uu-median.md: per cell the smallest median of 3 run.ts runs, from
// apps/wasm/bench/results/2026-12-06-ctk013-uu-{1,2,3}.json) against a tools/bench run of the same builds on uu (the
// median over its rounds). CTK-013's engines map to tools/bench's builds: native → clang, native-novec → clang-novec,
// v2 → ours, v2-checked → ours-checked, v2-simd → ours+simd, v2-checked-simd → ours-checked+simd, ctkc-v2 → ctkc.
// Prints, per benchmark and build, both ratios to clang and their difference; then the geometric means.
//   node ttmp/2026/12/06/CTK-016--*/scripts/02-compare-ctk013.ts NEW.json [OLD-1.json OLD-2.json OLD-3.json]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const [newFile, ...old0] = process.argv.slice(2);
if (!newFile) throw new Error('usage: 02-compare-ctk013.ts NEW.json [OLD.json…]');
const old = old0.length ? old0 : [1, 2, 3].map(i => join('apps/wasm/bench/results', `2026-12-06-ctk013-uu-${i}.json`));
const MAP: Record<string, string> = { 'clang-novec': 'native-novec', ours: 'v2', 'ours-checked': 'v2-checked', 'ours+simd': 'v2-simd', 'ours-checked+simd': 'v2-checked-simd', ctkc: 'ctkc-v2' };
type Old = { benchmarks: { name: string; engines: Record<string, { median_ns: number }> }[] };
type New = { cells: { workload: string; build: string; engine: string; median: number | null; noisy: boolean }[] };
const runs = old.map(f => JSON.parse(readFileSync(f, 'utf8')) as Old);
const now = JSON.parse(readFileSync(newFile, 'utf8')) as New;
const oldBest = (b: string, e: string) => Math.min(...runs.map(r => r.benchmarks.find(x => x.name === b)?.engines[e]?.median_ns ?? Infinity));
const cell = (b: string, build: string) => now.cells.find(c => c.workload === `kernel/${b}` && c.build === build && c.engine === 'host');
const names = runs[0]!.benchmarks.map(b => b.name);
const gm = (xs: number[]) => Math.exp(xs.reduce((s, x) => s + Math.log(x), 0) / xs.length);
const builds = Object.keys(MAP);
const L = [`| benchmark | ${builds.map(b => `${b}: CTK-013 / now`).join(' | ')} |`, `|---|${builds.map(() => '---:').join('|')}|`];
const acc: Record<string, { o: number[]; n: number[]; d: number[] }> = Object.fromEntries(builds.map(b => [b, { o: [], n: [], d: [] }]));
for (const b of names) {
  const row = builds.map(build => {
    const o = oldBest(b, MAP[build]!) / oldBest(b, 'native');
    const c = cell(b, build), base = cell(b, 'clang');
    if (!c?.median || !base?.median) return `${o.toFixed(2)} / –`;
    const n = c.median / base.median;
    acc[build]!.o.push(o); acc[build]!.n.push(n); acc[build]!.d.push(Math.abs(n / o - 1));
    return `${o.toFixed(2)} / ${n.toFixed(2)}${c.noisy || base.noisy ? '~' : ''}`;
  });
  L.push(`| ${b} | ${row.join(' | ')} |`);
}
L.push(`| **geometric mean** | ${builds.map(b => `**${gm(acc[b]!.o).toFixed(3)} / ${gm(acc[b]!.n).toFixed(3)}**`).join(' | ')} |`);
L.push('', `| build | geomean CTK-013 | geomean now | now / CTK-013 | median per-benchmark difference | largest |`, '|---|---:|---:|---:|---:|---:|');
for (const b of builds) {
  const d = [...acc[b]!.d].sort((x, y) => x - y);
  L.push(`| ${b} | ${gm(acc[b]!.o).toFixed(3)} | ${gm(acc[b]!.n).toFixed(3)} | ${(gm(acc[b]!.n) / gm(acc[b]!.o)).toFixed(3)} | ${(100 * d[d.length >> 1]!).toFixed(1)} % | ${(100 * d[d.length - 1]!).toFixed(1)} % |`);
}
console.log(L.join('\n'));
