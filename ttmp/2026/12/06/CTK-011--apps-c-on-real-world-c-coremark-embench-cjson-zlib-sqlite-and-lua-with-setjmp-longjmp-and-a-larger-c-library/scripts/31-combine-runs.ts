// 31-combine-runs.ts — combine several timed runs of apps/wasm's bench/run.ts (JSON results): per benchmark and engine
// the median time over the runs, then each engine's time relative to native, and the geometric mean over the
// benchmarks. wazero engines are left out (not timed since 2026-12-06). Prints a Markdown table, and with --csv FILE
// writes benchmark,engine,ratio rows.
//   node 31-combine-runs.ts RUN.json… [--csv OUT.csv] [--label TEXT]
import { readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const opt = (k: string) => { const i = args.indexOf(k); return i < 0 ? undefined : args.splice(i, 2)[1]; };
const csv = opt('--csv'), label = opt('--label') ?? '';
const runs = args.map((f) => JSON.parse(readFileSync(f, 'utf8')) as { benchmarks: { name: string; engines: Record<string, { median_ns: number }> }[] });
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const n = s.length; return n % 2 ? s[(n - 1) / 2]! : (s[n / 2 - 1]! + s[n / 2]!) / 2; };
const names = runs[0]!.benchmarks.map((b) => b.name);
const engines = Object.keys(runs[0]!.benchmarks[0]!.engines).filter((e) => !e.startsWith('wazero') && e !== 'native');
const ratios: Record<string, Record<string, number>> = {};
for (const name of names) {
  const t = (e: string) => median(runs.map((r) => r.benchmarks.find((b) => b.name === name)?.engines[e]?.median_ns).filter((x): x is number => x !== undefined));
  const nat = t('native');
  ratios[name] = Object.fromEntries(engines.map((e) => [e, t(e) / nat]));
}
const geo = (e: string) => Math.exp(names.reduce((s, n) => s + Math.log(ratios[n]![e]!), 0) / names.length);
console.log(`${label}${label ? ': ' : ''}${runs.length} run(s), median per benchmark, time relative to native (lower is faster)\n`);
console.log(`| benchmark | ${engines.join(' | ')} |\n|---|${engines.map(() => '---:').join('|')}|`);
for (const n of names) console.log(`| ${n} | ${engines.map((e) => ratios[n]![e]!.toFixed(2)).join(' | ')} |`);
console.log(`| **geometric mean** | ${engines.map((e) => `**${geo(e).toFixed(3)}**`).join(' | ')} |`);
if (csv) writeFileSync(csv, ['benchmark,engine,ratio', ...names.flatMap((n) => engines.map((e) => `${n},${e},${ratios[n]![e]!.toFixed(4)}`))].join('\n') + '\n');
