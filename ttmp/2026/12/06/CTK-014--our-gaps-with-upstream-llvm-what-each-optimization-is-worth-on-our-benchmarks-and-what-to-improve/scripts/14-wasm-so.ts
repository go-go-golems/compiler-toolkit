// 14-wasm-so.ts — CTK-014's bridge to the repository's compilers, for the knockout drivers (13-ko-kernels.py):
//   so LIST.tsv          each line "IN.wasm<TAB>OUT.so": apps/wasm's x86-64 backend (the default build: guard-region
//                        bounds checks), with the benchmark driver's contract (cExports, bench_init); the runtime
//                        (libctkwasm.so) is built next to each OUT.so
//   ctkc SRC.c OUT.wasm  ctk-c's module of one benchmark source (apps/wasm/bench/src), all of ctk-c's passes on
//   node --conditions=ctk-source --stack-size=4000 14-wasm-so.ts …
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../../../..');
const [cmd, ...args] = process.argv.slice(2);

if (cmd === 'so') {
  const { buildRuntime, compileToSo } = await import(join(repo, 'apps/wasm/src/native/build.ts'));
  const lines = readFileSync(args[0]!, 'utf8').split('\n').filter(Boolean);
  const built = new Set<string>();
  let failed = 0;
  for (const line of lines) {
    const [wasm, so] = line.split('\t') as [string, string];
    const dir = dirname(so);
    mkdirSync(dir, { recursive: true });
    if (!built.has(dir)) {
      buildRuntime(dir);
      built.add(dir);
    }
    try {
      compileToSo(new Uint8Array(readFileSync(wasm)), so, dir, { cExports: true, initSymbol: 'bench_init', name: so });
    } catch (e) {
      failed++;
      console.error(`FAILED ${wasm}: ${String((e as Error).message).split('\n')[0]}`);
    }
  }
  process.exitCode = failed ? 1 : 0;
} else if (cmd === 'ctkc') {
  const { compile } = await import(join(repo, 'apps/c/src/index.ts'));
  const { fileResolver } = await import(join(repo, 'apps/c/src/resolve.ts'));
  const [src, out] = args as [string, string];
  writeFileSync(out, compile(readFileSync(src, 'utf8'), src, { resolve: fileResolver([]) }).bytes);
} else {
  console.error('usage: 14-wasm-so.ts so LIST.tsv | ctkc SRC.c OUT.wasm');
  process.exitCode = 2;
}
