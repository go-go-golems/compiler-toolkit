// 15-math-accuracy.ts — measure the accuracy of ctk-c's math library (apps/c/libc/src/math.c): 15-math-accuracy.c
// compiled by ctk-c with its library and run natively (apps/wasm's x86-64 backend; --interp for the interpreter)
// prints its results; the same file compiled by gcc with -DREF reads them and compares them, and glibc's, with
// x87 long double references. Prints a markdown table (largest and mean error in ulps, share correctly rounded).
//
//   node --conditions=ctk-source --stack-size=4000 <this file> [--interp]

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileProgram } from '../../../../../../apps/c/src/index.ts';
import { fileResolver, libcSources } from '../../../../../../apps/c/src/resolve.ts';
import { buildWasiHost, compileNative, NATIVE_OUT, runNative } from '../../../../../../apps/c/src/native.ts';
import { runWasi } from '../../../../../../apps/c/src/wasi.ts';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '15-math-accuracy.c');
const work = mkdtempSync(join(tmpdir(), 'ctk-math-'));
const bytes = compileProgram([{ path: src, text: readFileSync(src, 'utf8') }], { resolve: fileResolver([], { hosted: true }), libc: libcSources() }).bytes;
let ours: string;
if (process.argv.includes('--interp')) {
  const r = runWasi(bytes, { args: ['math'] });
  if (r.code !== 0) throw new Error(`exit ${r.code}: ${r.stderr}`);
  ours = r.stdout;
} else {
  const host = buildWasiHost(NATIVE_OUT);
  const so = join(work, 'math.so');
  compileNative(bytes, so);
  const r = runNative(host, so, ['math'], { timeout: 600000 });
  if (r.code !== 0) throw new Error(`exit ${r.code}: ${r.stderr}`);
  ours = r.stdout;
}
const exe = join(work, 'ref');
execFileSync(process.env['CC'] ?? 'gcc', ['-O1', '-DREF', '-o', exe, src, '-lm'], { stdio: 'pipe' });
const r = spawnSync(exe, [], { input: ours, encoding: 'latin1', maxBuffer: 1 << 26 });
if (r.status !== 0) throw new Error(`reference: exit ${r.status} ${r.stderr}`);
process.stdout.write(r.stdout);
rmSync(work, { recursive: true, force: true });
