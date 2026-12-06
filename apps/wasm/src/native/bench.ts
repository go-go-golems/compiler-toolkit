// native/bench.ts — `npm run bench:build`: compile, for this machine's target (x86-64 or AArch64), the benchmark modules (bench/out/<name>.wasm and the SIMD
// modules <name>.simd.wasm, built by bench/build.ts) with our compiler into shared objects that keep the benchmark
// driver's contract (bench/README.md, "Plugging in a compiler"): a SysV `bench_run` and a `bench_init` that
// instantiates the module.
//
//   bench/out/ours/<name>.so            the default build (guard-region bounds checks)
//   bench/out/ours-checked/<name>.so    with an explicit bounds check before every access
//   bench/out/ours*/<name>.simd.so      the same two builds of the SIMD module
//
// Then: node apps/wasm/bench/run.ts --simd --extra ours=apps/wasm/bench/out/ours --extra ours-checked=apps/wasm/bench/out/ours-checked
//
//   options: --only a,b   some benchmarks (each with its SIMD module);  --stats   per-function allocation statistics;
//            --no-vectorize   without the loop vectorizer (opt/vectorize.ts), for comparisons

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRuntime, compileToSo } from './build.ts';
import { UnsupportedError } from '../module.ts';

const argv = process.argv.slice(2);
const only = argv.includes('--only') ? argv[argv.indexOf('--only') + 1].split(',') : null;
const stats = argv.includes('--stats');
const vectorize = !argv.includes('--no-vectorize');
const out = join(dirname(fileURLToPath(import.meta.url)), '../../bench/out');
const names = readdirSync(out)
  .filter(f => f.endsWith('.wasm'))
  .map(f => f.slice(0, -5))
  .filter(n => !only || only.includes(n.replace(/\.simd$/, '')))
  .sort();
if (!names.length) {
  console.error(`no modules in ${out}: run node apps/wasm/bench/build.ts first`);
  process.exit(1);
}
for (const [variant, checked] of [
  ['ours', false],
  ['ours-checked', true],
] as const) {
  const dir = buildRuntime(join(out, variant));
  for (const name of names) {
    const t0 = performance.now();
    let c;
    try {
      c = compileToSo(new Uint8Array(readFileSync(join(out, `${name}.wasm`))), join(dir, `${name}.so`), dir, {
        checked,
        cExports: true,
        initSymbol: 'bench_init',
        name,
        vectorize,
      });
    } catch (e) {
      if (!(e instanceof UnsupportedError)) throw e;
      console.log(`${variant}/${name}.so: skipped, ${e.message}`);
      continue;
    }
    const ms = (performance.now() - t0).toFixed(0);
    const spilled = c.stats.reduce((n, s) => n + s.alloc.spilled, 0);
    console.log(`${variant}/${name}.so: ${c.stats.length} functions, ${spilled} spilled values, ${ms} ms`);
    if (stats)
      for (const s of c.stats)
        console.log(`  ${s.name}: ${s.values} values, ${s.alloc.rounds} rounds, ${s.alloc.spilled} spilled, ${s.alloc.coalesced}/${s.alloc.moves} moves coalesced`);
  }
}
