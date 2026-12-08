// 26-rv32-backend-failures.ts — CTK-008 C3: the two GCC torture tests that compile with ctk-c, pass on the interpreter
// and natively, and make apps/wasm's RV32 backend throw (compileRv32Image), with every ctk-c pass configuration,
// -O0 included, so they are backend bugs, not ctk-c's. Prints, per test and configuration, the outcome on rv32emu;
// exits 1 while any of them still throws (a regression test for whoever fixes the backend).
//
//   20021120-1  regalloc.ts assignColors: "foo: no register left for a value that cannot be spilled (%3520)"
//   pr55875     opt/checks.ts versionOne: "Cannot read properties of undefined (reading 'erase')"
//
//   node --conditions=ctk-source --stack-size=4000 <this file> [--dir GCC_TORTURE_EXECUTE_DIR]

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileProgram, decodeSource } from '../../../../../../apps/c/src/index.ts';
import { fileResolver, libcSources } from '../../../../../../apps/c/src/resolve.ts';
import { runRv32Emu } from '../../../../../../apps/c/src/rv32emu.ts';
import { runWasi } from '../../../../../../apps/c/src/wasi.ts';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../..');
const i = process.argv.indexOf('--dir');
const dir = i > 0 ? process.argv[i + 1] : join(repo, '../_third_party/gcc-torture/gcc/testsuite/gcc.c-torture/execute');
const configs: [string, Record<string, unknown>][] = [
  ['-O1', { opt: 1 }],
  ['-O1, no C3 pass', { opt: 1, passes: { cse: false, loads: false, reassoc: false, licm: false, tre: false } }],
  ['-O0', { opt: 0 }],
];
const resolveInc = fileResolver([], { hosted: true });
const libc = libcSources();
let failing = 0;
for (const t of ['20021120-1', 'pr55875']) {
  const file = join(dir, `${t}.c`);
  for (const [label, o] of configs) {
    const r = compileProgram([{ path: file, text: decodeSource(readFileSync(file)) }], { resolve: resolveInc, libc, ...o });
    const interp = runWasi(r.bytes, {}).code;
    let rv: string;
    try {
      rv = `exit ${runRv32Emu(r.bytes, {}).code}`;
    } catch (e) {
      rv = `throws: ${String((e as Error).message).split('\n')[0]}`;
      failing++;
    }
    console.log(`${t.padEnd(11)} ${label.padEnd(16)} interp exit ${interp}; rv32emu ${rv}`);
  }
}
process.exit(failing ? 1 : 0);
