// 08-ctkc-modules.ts — CTK-013: ctk-c's modules of the 13 benchmarks, at the benchmarks' own sizes (as CTK-008's
// scripts/05-bench-native.ts compiles them: bench_run exported, freestanding), and their shared objects compiled by
// this branch's x86-64 backend, for timing them as `--extra` engines of apps/wasm/bench/run.ts.
//   wasm: node --conditions=ctk-source 08-ctkc-modules.ts wasm C_TREE OUT
//         C_TREE is a tree of ctk-c's branch (`git archive ctk-008/c apps/c apps/wasm/src apps/wasm/package.json
//         packages/toolkit packages/rv32`, with node_modules/@go-go-golems/{compiler-toolkit,ctk-wasm,rv32} linked to
//         its packages): OUT/NAME.wasm from apps/wasm/bench/src/NAME.c of this branch
//   so:   node --conditions=ctk-source 08-ctkc-modules.ts so OUT DIR [--checked] [--no-vectorize]
//         DIR/NAME.so from OUT/NAME.wasm (the benchmark driver's contract: bench_run, bench_init)
//   CTK_REPO=DIR: the repository whose compiler (and benchmarks) to use, when the script is not inside it (in the
//   bench VM, 11-pve-vec-runs.sh); default: the repository this script is in.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [mode, a, b, ...rest] = process.argv.slice(2);
const repo = resolve(process.env.CTK_REPO ?? join(import.meta.dirname, '../../../../../..'));
const { buildRuntime, compileToSo } = await import(pathToFileURL(join(repo, 'apps/wasm/src/native/build.ts')).href);
const { benchmarks } = await import(pathToFileURL(join(repo, 'apps/wasm/bench/benchmarks.ts')).href);
if (mode === 'wasm') {
  const tree = resolve(a);
  const { compile } = await import(pathToFileURL(join(tree, 'apps/c/src/index.ts')).href);
  const { fileResolver } = await import(pathToFileURL(join(tree, 'apps/c/src/resolve.ts')).href);
  mkdirSync(b, { recursive: true });
  for (const bm of benchmarks) {
    const file = join(repo, 'apps/wasm/bench/src', `${bm.name}.c`);
    const bytes = compile(readFileSync(file, 'utf8'), file, { resolve: fileResolver([]) }).bytes as Uint8Array;
    writeFileSync(join(b, `${bm.name}.wasm`), bytes);
    console.log(`${bm.name}.wasm: ${bytes.length} bytes`);
  }
} else if (mode === 'so') {
  const checked = rest.includes('--checked');
  const vectorize = !rest.includes('--no-vectorize');
  const lib = buildRuntime(b);
  for (const f of readdirSync(a).filter(f => f.endsWith('.wasm')).sort()) {
    const name = f.slice(0, -5);
    const c = compileToSo(new Uint8Array(readFileSync(join(a, f))), join(lib, `${name}.so`), lib, {
      checked,
      vectorize,
      cExports: true,
      initSymbol: 'bench_init',
      name: `${name}-ctkc`,
    });
    console.log(`${name}.so: ${c.stats.length} functions`);
  }
} else {
  console.error('usage: 08-ctkc-modules.ts wasm C_TREE OUT | so OUT DIR [--checked] [--no-vectorize]');
  process.exit(2);
}
