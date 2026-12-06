// 06-bench-expected.ts — apps/c/test/bench.expected.json: clang's checksums (the bench's own build: --target=wasm32
// -O2 -nostdlib, rust-lld) on apps/wasm's interpreter for the benchmarks that are cheap there at a small n, so that
// apps/c's test suite checks ctk-c's benchmark modules against clang without clang.
//
//   node --conditions=ctk-source --stack-size=4000 <this file>

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile as compileWasm, instantiate } from '../../../../../../apps/wasm/src/index.ts';
import { findRustLld } from '../../../../../../apps/wasm/bench/build.ts';

const SMALL: Record<string, number> = { fib: 1, chacha20: 1, crc32: 1, sha256: 1, nbody: 1000, xorshift64: 10000 };
const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../../../..');
const work = mkdtempSync(join(tmpdir(), 'ctk-c-bexp-'));
const lld = findRustLld();
const out: Record<string, { n: number; checksum: string }> = {};
for (const [name, n] of Object.entries(SMALL)) {
  const file = join(repo, 'apps/wasm/bench/src', `${name}.c`);
  const obj = join(work, 'b.o'),
    wasm = join(work, 'b.wasm');
  execFileSync(process.env['CLANG'] ?? 'clang', ['--target=wasm32', '-O2', '-nostdlib', '-c', file, '-o', obj], { stdio: 'pipe' });
  execFileSync(lld, ['-flavor', 'wasm', '--no-entry', '--export=bench_run', '-o', wasm, obj], { stdio: 'pipe' });
  const r = instantiate(compileWasm(new Uint8Array(readFileSync(wasm)))).invoke('bench_run', [n]);
  out[name] = { n, checksum: String(r[0]) };
  console.log(`${name} ${n} ${out[name].checksum}`);
}
writeFileSync(join(repo, 'apps/c/test/bench.expected.json'), JSON.stringify(out, null, 2) + '\n');
rmSync(work, { recursive: true, force: true });
