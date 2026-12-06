// 12-combine-runs.ts — combine benchmark result files of identical code: for each benchmark and engine, the smallest
// median over the runs (a slower median means interference, never faster code), then the geometric means of the
// ratios to native. Run from the repository root:
//   node ttmp/2026/12/05/CTK-006--*/scripts/12-combine-runs.ts apps/wasm/bench/results/A.json apps/wasm/bench/results/B.json …
import { readFileSync } from 'node:fs';

type Run = { benchmarks: { name: string; engines: Record<string, { median_ns: number }> }[] };
const runs: Run[] = process.argv.slice(2).map(f => JSON.parse(readFileSync(f, 'utf8')));
if (runs.length === 0) throw new Error('usage: 12-combine-runs.ts RESULT.json …');
const engines = ['native-novec', 'wazero-compiler', 'ours', 'ours-checked'];
const logs: Record<string, number[]> = Object.fromEntries(engines.map(e => [e, []]));
console.log(`| benchmark | ${engines.join(' | ')} | runs per cell |`);
console.log(`|---|${engines.map(() => '---:').join('|')}|---:|`);
for (const b of runs[0].benchmarks) {
  const best = (e: string) => Math.min(...runs.map(r => r.benchmarks.find(x => x.name === b.name)!.engines[e]?.median_ns ?? Infinity));
  const nat = best('native');
  const cells = engines.map(e => { const q = best(e) / nat; logs[e].push(Math.log(q)); return q.toFixed(2); });
  console.log(`| ${b.name} | ${cells.join(' | ')} | ${runs.length} |`);
}
const gm = (xs: number[]) => Math.exp(xs.reduce((a, x) => a + x, 0) / xs.length);
console.log(`| **geometric mean** | ${engines.map(e => `**${gm(logs[e]).toFixed(2)}**`).join(' | ')} | |`);
console.log(`\nours / native-novec ${(gm(logs.ours) / gm(logs['native-novec'])).toFixed(2)}, ours / wazero ${(gm(logs.ours) / gm(logs['wazero-compiler'])).toFixed(2)}, ours-checked / ours ${(gm(logs['ours-checked']) / gm(logs.ours)).toFixed(2)}`);
