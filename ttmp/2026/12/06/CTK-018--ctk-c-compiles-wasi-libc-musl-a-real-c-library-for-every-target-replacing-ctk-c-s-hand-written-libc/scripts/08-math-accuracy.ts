// 08-math-accuracy.ts — the accuracy of ctk-c's math functions since CTK-018 (wasi-libc's, musl's): CTK-008's
// scripts/15-math-accuracy.c compiled by ctk-c with wasi-libc and run natively (apps/wasm's x86-64 backend); the same
// file compiled by gcc with -DREF reads the results and compares them, and glibc's, with x87 long double references.
// Prints the markdown table apps/c/README.md shows (largest and mean error in ulps, share correctly rounded).
// CTK-008's scripts/15 measured ctk-c's own library the same way; it used the API this ticket removed.
//
// The same file is also compiled by clang against the same wasi-libc (the clang reference, libc/reference.ts) and run
// on the same host: when the two print the same results, the table is musl's accuracy, and ctk-c compiled musl's math
// as clang does. The number of results that differ is printed last.
//
//   node --conditions=ctk-source --stack-size=4000 <this file>      (from anywhere; needs gcc and cc)

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileProgram } from '../../../../../../apps/c/src/index.ts';
import { hosted } from '../../../../../../apps/c/libc/library.ts';
import { clang, clangReference } from '../../../../../../apps/c/libc/reference.ts';
import { findRustLld } from '../../../../../../apps/c/realworld/build.ts';
import { buildWasiHost, compileNative, NATIVE_OUT, runNative } from '../../../../../../apps/c/src/native.ts';

const here = dirname(fileURLToPath(import.meta.url));
const ttmp = join(here, '../../../../..');
const ctk008 = readdirSync(join(ttmp, '2026/12/05')).find(d => d.startsWith('CTK-008--'));
if (!ctk008) throw new Error('CTK-008 ticket not found');
const src = join(ttmp, '2026/12/05', ctk008, 'scripts/15-math-accuracy.c');
const work = mkdtempSync(join(tmpdir(), 'ctk-math-'));
try {
  const program = compileProgram([{ path: src, text: readFileSync(src, 'utf8') }], hosted()).program;
  const host = buildWasiHost(NATIVE_OUT);
  const so = join(work, 'math.so');
  compileNative(program, so);
  const r = runNative(host, so, ['math'], { timeout: 600000 });
  if (r.code !== 0) throw new Error(`exit ${r.code}: ${r.stderr}`);
  const exe = join(work, 'ref');
  execFileSync(process.env['CC'] ?? 'gcc', ['-O1', '-DREF', '-o', exe, src, '-lm'], { stdio: 'pipe' });
  const ref = spawnSync(exe, [], { input: r.stdout, encoding: 'latin1', maxBuffer: 1 << 26 });
  if (ref.status !== 0) throw new Error(`reference: exit ${ref.status} ${ref.stderr}`);
  process.stdout.write(ref.stdout);
  // the clang reference's results
  const lib = await clangReference();
  const obj = join(work, 'c.o'),
    wasm = join(work, 'c.wasm'),
    cso = join(work, 'c.so');
  execFileSync(clang(), [...lib.cflags, '-std=gnu11', '-O1', '-fno-builtin', '-w', '-c', src, '-o', obj], { stdio: 'pipe' });
  execFileSync(findRustLld(), ['-flavor', 'wasm', '-z', 'stack-size=1048576', '-o', wasm, obj, ...lib.linkArgs], { stdio: 'pipe' });
  compileNative(new Uint8Array(readFileSync(wasm)), cso);
  const c = runNative(host, cso, ['math'], { timeout: 600000 });
  if (c.code !== 0) throw new Error(`clang reference: exit ${c.code}: ${c.stderr}`);
  const a = r.stdout.split('\n'),
    b = c.stdout.split('\n');
  const differ = a.filter((l, i) => l !== b[i]);
  process.stdout.write(`\nctk-c + wasi-libc and clang + wasi-libc: ${a.length === b.length ? `${a.length} lines, ${differ.length} differ` : `${a.length} and ${b.length} lines`}\n`);
  for (const l of differ.slice(0, 10)) process.stdout.write(`  ctk-c: ${l}\n`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
