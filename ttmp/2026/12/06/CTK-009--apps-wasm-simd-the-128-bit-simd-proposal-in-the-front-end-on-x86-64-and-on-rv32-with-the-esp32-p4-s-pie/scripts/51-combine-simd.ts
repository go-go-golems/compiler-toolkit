// 51-combine-simd.ts — combine benchmark result files of identical code (50-simd-timing.sh's three runs) over every
// engine they hold, not only the four of CTK-006's 12-combine-runs.ts: for each benchmark and engine the smallest
// median over the runs (a slower median means interference, never faster code), the ratios to native, their
// geometric means, and the pairwise ratios this ticket asks about (SIMD against scalar, ours against wazero on the
// same modules, ctk-c against clang as the front end of our x86-64 backend). Writes Markdown to stdout and, with
// --csv FILE, one row per benchmark and engine. Run from the repository root:
//   node ttmp/2026/12/06/CTK-009--*/scripts/51-combine-simd.ts [--csv FILE] apps/wasm/bench/results/A.json …
import { readFileSync, writeFileSync } from 'node:fs';

type Run = { benchmarks: { name: string; engines: Record<string, { median_ns: number }> }[] };
const args = process.argv.slice(2);
const ci = args.indexOf('--csv');
const csv = ci >= 0 ? args.splice(ci, 2)[1] : undefined;
const runs: Run[] = args.map(f => JSON.parse(readFileSync(f, 'utf8')));
if (runs.length === 0) throw new Error('usage: 51-combine-simd.ts [--csv FILE] RESULT.json …');
const engines = [...new Set(runs.flatMap(r => r.benchmarks.flatMap(b => Object.keys(b.engines))))].filter(e => e !== 'native' && e !== 'wazero-interpreter');
const best = (b: string, e: string) => Math.min(...runs.map(r => r.benchmarks.find(x => x.name === b)?.engines[e]?.median_ns ?? Infinity));
const names = runs[0].benchmarks.map(b => b.name);
const ratio: Record<string, number[]> = Object.fromEntries(engines.map(e => [e, names.map(b => best(b, e) / best(b, 'native'))]));
const gm = (xs: number[]) => Math.exp(xs.reduce((a, x) => a + Math.log(x), 0) / xs.length);
console.log(`Time relative to native clang -O2, the smallest median of ${runs.length} runs per cell (lower is faster).\n`);
console.log(`| benchmark | ${engines.join(' | ')} |`);
console.log(`|---|${engines.map(() => '---:').join('|')}|`);
names.forEach((b, i) => console.log(`| ${b} | ${engines.map(e => ratio[e][i].toFixed(2)).join(' | ')} |`));
console.log(`| **geometric mean** | ${engines.map(e => `**${gm(ratio[e]).toFixed(3)}**`).join(' | ')} |`);
const pair = (a: string, b: string) => engines.includes(a) && engines.includes(b) ? `${a} / ${b}: ${(gm(ratio[a]) / gm(ratio[b])).toFixed(3)}` : '';
console.log('\n' + [
  pair('ours', 'native-novec'), pair('ours', 'wazero-compiler'), pair('ours-checked', 'ours'),
  pair('ours+simd', 'ours'), pair('ours+simd', 'wazero-compiler+simd'), pair('ours-checked+simd', 'ours-checked'),
  pair('wazero-compiler+simd', 'wazero-compiler'), pair('ctkc', 'ours'),
].filter(Boolean).join('\n'));
if (csv) {
  const rows = ['benchmark,engine,median_ns,native_ns,ratio'];
  names.forEach((b, i) => { for (const e of ['native', ...engines]) rows.push(`${b},${e},${best(b, e)},${best(b, 'native')},${e === 'native' ? 1 : ratio[e][i].toFixed(4)}`); });
  writeFileSync(csv, rows.join('\n') + '\n');
}
