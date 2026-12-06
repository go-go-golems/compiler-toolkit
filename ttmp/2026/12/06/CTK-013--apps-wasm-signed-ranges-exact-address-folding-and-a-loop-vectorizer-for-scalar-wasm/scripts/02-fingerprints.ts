// 02-fingerprints.ts — CTK-013: what the compiler makes of the 13 benchmarks, as files and hashes, so that two versions
// of the compiler can be compared (`diff -r BEFORE AFTER`, or `diff BEFORE/sums.txt AFTER/sums.txt`).
//   x86-64: apps/wasm/bench/out/NAME.wasm and NAME.simd.wasm, the default and the checked build (compileWasm, as
//           native/bench.ts compiles them): OUT/x64/NAME[.simd][.checked].s
//   RV32:   every NAME.wasm of RV32_DIR/scalar and RV32_DIR/simd (CTK-009 scripts/05-rv32-images.ts build RV32_DIR: the
//           P4-sized modules), compileRv32Image: OUT/rv32/{scalar,simd}/NAME.img and a per-function size listing
//           OUT/rv32/{scalar,simd}/NAME.funcs
// OUT/sums.txt has one line per file: sha256 and path. Run from the repository root:
//   node --conditions=ctk-source --stack-size=4000 ttmp/.../scripts/02-fingerprints.ts OUT [--rv32 RV32_DIR] [--no-x64]
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compileWasm } from '../../../../../../apps/wasm/src/backend/compile.ts';
import { compileRv32Image } from '../../../../../../apps/wasm/src/backend/rv32/compile.ts';

const argv = process.argv.slice(2);
const out = resolve(argv[0] ?? '');
const opt = (k: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : undefined);
const rv32Dir = opt('--rv32');
const sums: string[] = [];
const put = (rel: string, data: string | Uint8Array) => {
  const f = join(out, rel);
  mkdirSync(join(f, '..'), { recursive: true });
  writeFileSync(f, data);
  sums.push(`${createHash('sha256').update(data).digest('hex')}  ${rel}`);
};
if (!argv.includes('--no-x64')) {
  const bench = resolve('apps/wasm/bench/out');
  for (const f of readdirSync(bench).filter(x => x.endsWith('.wasm')).sort()) {
    const bytes = new Uint8Array(readFileSync(join(bench, f)));
    const name = f.slice(0, -5);
    for (const checked of [false, true]) {
      const c = compileWasm(bytes, { checked, cExports: true, initSymbol: 'bench_init', name });
      put(`x64/${name}${checked ? '.checked' : ''}.s`, c.asm);
    }
  }
}
if (rv32Dir)
  for (const kind of ['scalar', 'simd']) {
    const dir = join(resolve(rv32Dir), kind);
    for (const f of readdirSync(dir).filter(x => x.endsWith('.wasm')).sort()) {
      const c = compileRv32Image(new Uint8Array(readFileSync(join(dir, f))));
      const name = f.slice(0, -5);
      put(`rv32/${kind}/${name}.img`, c.image);
      put(`rv32/${kind}/${name}.funcs`, c.stats.map(s => JSON.stringify(s)).join('\n') + '\n');
    }
  }
writeFileSync(join(out, 'sums.txt'), sums.join('\n') + '\n');
console.log(`${sums.length} files in ${out}`);
