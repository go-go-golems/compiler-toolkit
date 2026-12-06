// 10-compare.ts — CTK-013: the comparisons of 09-timing.sh's runs. For every benchmark and engine the smallest median
// over the runs (a slower median means interference, never faster code), then per benchmark the time of one engine
// over another for the pairs this ticket asks about (V1 against the base, V2 against V1, in each build and kind of
// module; ctk-c's modules through the three compilers; V2 on the scalar modules against V1 on clang's SIMD modules),
// with geometric means. Markdown to stdout. Run from the repository root:
//   node ttmp/2026/12/06/CTK-013--*/scripts/10-compare.ts [base:]RESULT.json …
// A file given as base:FILE is a run of the base compiler with CTK-009's engine names (ours, ours-checked, +simd): its
// engines are renamed base, base-checked, …. Each cell is the smallest median over the files that have the engine; the
// native engine's smallest median of the base files and of the others is printed side by side, to see drift between
// sessions (it is the same clang -O2 build of the same sources).
// --stat min: each run's fastest call (min_ns) instead of its median, for runs disturbed by other work on the machine
// (uu under throughput load, diary Step 12): interference only ever adds time.
// --exclude a,b: leave benchmarks out of every table and mean (one whose identical builds differ by more than the
// effect measured, as binary_trees on uu).
import { readFileSync } from 'node:fs';

type Run = { benchmarks: { name: string; engines: Record<string, { median_ns: number; min_ns?: number; checksum?: string }> }[] };
const argv = process.argv.slice(2);
const si = argv.indexOf('--stat');
const stat = si >= 0 ? argv.splice(si, 2)[1] : 'median';
if (stat !== 'median' && stat !== 'min') throw new Error('--stat median|min');
const xi = argv.indexOf('--exclude');
const exclude = xi >= 0 ? argv.splice(xi, 2)[1].split(',') : [];
const files = argv;
if (!files.length) throw new Error('usage: 10-compare.ts [base:]RESULT.json …');
const isBase = files.map(f => f.startsWith('base:'));
const runs: Run[] = files.map(f => {
  const r: Run = JSON.parse(readFileSync(f.replace(/^base:/, ''), 'utf8'));
  // 13-uu-vec-runs.sh times the SIMD modules as extras named NAME-simd (run.ts --simd would add wazero): NAME+simd here
  for (const b of r.benchmarks)
    b.engines = Object.fromEntries(Object.entries(b.engines).map(([e, t]) => [e.replace(/-simd$/, '+simd'), t]));
  if (!f.startsWith('base:')) return r;
  for (const b of r.benchmarks)
    b.engines = Object.fromEntries(Object.entries(b.engines).map(([e, t]) => [e.replace(/^ours/, 'base'), t]));
  return r;
});
const names = runs[0].benchmarks.map(b => b.name).filter(n => !exclude.includes(n));
if (exclude.length) console.log(`Left out: ${exclude.join(', ')}.\n`);
const pick = (t: { median_ns: number; min_ns?: number } | undefined) => (t ? (stat === 'min' ? t.min_ns ?? t.median_ns : t.median_ns) : Infinity);
const best = (b: string, e: string) => Math.min(...runs.map(r => pick(r.benchmarks.find(x => x.name === b)?.engines[e])));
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
  ['v2-jcc', 'v2'],
  ['v2-jcc+simd', 'v2+simd'],
].filter(([a, b]) => has(a) && has(b)) as [string, string][];

console.log(`Time of one engine over another, the smallest ${stat === 'min' ? 'fastest call' : 'median'} of ${runs.length} run(s) per cell (below 1: the first is faster).\n`);
console.log(`| benchmark | ${pairs.map(([a, b]) => `${a} / ${b}`).join(' | ')} |`);
console.log(`|---|${pairs.map(() => '---:').join('|')}|`);
const cols = pairs.map(([a, b]) => names.map(n => best(n, a) / best(n, b)));
names.forEach((n, i) => console.log(`| ${n} | ${cols.map(c => c[i].toFixed(3)).join(' | ')} |`));
console.log(`| **geometric mean** | ${cols.map(c => `**${gm(c).toFixed(3)}**`).join(' | ')} |`);

// no wazero engines: the user ended that comparison (2026-12-06); run.ts still times wazero-compiler+simd with --simd
const engines = [...new Set(runs.flatMap(r => r.benchmarks.flatMap(b => Object.keys(b.engines))))].filter(e => e !== 'native' && !e.startsWith('wazero'));
console.log(`\nTime relative to native clang -O2 (lower is faster).\n`);
console.log(`| benchmark | ${engines.join(' | ')} |`);
console.log(`|---|${engines.map(() => '---:').join('|')}|`);
const rel = engines.map(e => names.map(n => best(n, e) / best(n, 'native')));
names.forEach((n, i) => console.log(`| ${n} | ${rel.map(c => c[i].toFixed(2)).join(' | ')} |`));
console.log(`| **geometric mean** | ${rel.map(c => `**${gm(c).toFixed(3)}**`).join(' | ')} |`);

if (isBase.some(Boolean) && !isBase.every(Boolean)) {
  const nat = (which: boolean) => (b: string) =>
    Math.min(...runs.filter((_, i) => isBase[i] === which).map(r => pick(r.benchmarks.find(x => x.name === b)?.engines.native)));
  const nb = nat(true), no = nat(false);
  console.log(`\nnative (clang -O2) in the base runs and in the others, ms, and their ratio (drift between the sessions).\n`);
  console.log('| benchmark | base runs | these runs | ratio |\n|---|---:|---:|---:|');
  names.forEach(n => console.log(`| ${n} | ${(nb(n) / 1e6).toFixed(2)} | ${(no(n) / 1e6).toFixed(2)} | ${(no(n) / nb(n)).toFixed(3)} |`));
  console.log(`| **geometric mean** | | | **${gm(names.map(n => no(n) / nb(n))).toFixed(3)}** |`);
}

// checksums: every engine of a benchmark at the full n (not the interpreter's smaller n_interp) in every run must agree
const atN = (r: Run, n: string) =>
  Object.entries(r.benchmarks.find(x => x.name === n)?.engines ?? {}).filter(([e]) => e !== 'wazero-interpreter').map(([, t]) => t.checksum);
const bad = names.filter(n => new Set(runs.flatMap(r => atN(r, n))).size > 1);
console.log(`\nChecksums: ${bad.length ? `DISAGREE in ${bad.join(', ')}` : 'every engine agrees in every run'}.`);
