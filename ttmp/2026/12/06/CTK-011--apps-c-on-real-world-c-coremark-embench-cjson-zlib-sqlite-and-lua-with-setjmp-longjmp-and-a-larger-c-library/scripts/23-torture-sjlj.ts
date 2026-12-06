// 23-torture-sjlj.ts — CTK-011 P2: GCC's torture tests that use setjmp/longjmp or GCC's __builtin_setjmp/
// __builtin_longjmp, compiled by ctk-c with its C library and run on the interpreter, x86-64 and the RV32 emulator
// at -O1, -O0 and --goto-all. They all require the effective target `indirect_jumps`, which CTK-008's
// 13-gcc-torture.ts holds false for ctk-c (so its count of 1,455 does not include them); here they are run by name. A
// test passes when it exits with 0. The corpus is untrusted input: read and compiled, run only on our engines.
//
//   node --conditions=ctk-source --stack-size=4000 <this file> [--engines interp,native,rv32emu (wazero: also accepted; CTK-011 stopped work on it)] [--jobs 4]

import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CError, compileProgram } from '../../../../../../apps/c/src/index.ts';
import type { CompileOptions } from '../../../../../../apps/c/src/index.ts';
import { decodeSource } from '../../../../../../apps/c/src/pp.ts';
import { fileResolver, libcSources } from '../../../../../../apps/c/src/resolve.ts';
import { runEngine } from '../../../05/CTK-008--apps-c-a-c-compiler-on-the-toolkit-c-to-webassembly-run-by-our-wasm-compiler-x86-64-rv32-and-by-outside-engines/scripts/11-corpus.ts';
import type { Compiled, Engine } from '../../../05/CTK-008--apps-c-a-c-compiler-on-the-toolkit-c-to-webassembly-run-by-our-wasm-compiler-x86-64-rv32-and-by-outside-engines/scripts/11-corpus.ts';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../../../..');
const third = process.env['CTK_THIRD_PARTY'] ?? resolve(repo, '../_third_party');
const dir = join(third, 'gcc-torture/gcc/testsuite/gcc.c-torture/execute');
const argv = process.argv.slice(2);
const opt = (k: string, d: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1]! : d);
const engines = opt('--engines', 'interp,native,rv32emu').split(',') as Engine[];
const jobs = Math.min(4, Number(opt('--jobs', '4')));
/** every execute test that mentions setjmp or longjmp outside a comment (pr41239.c only in a comment) */
const TESTS = ['20210505-1.c', 'built-in-setjmp.c', 'pr56982.c', 'pr60003.c', 'pr64242.c', 'pr84521.c'];
const CONFIGS: Record<string, CompileOptions> = { O1: {}, O0: { opt: 0 }, goto: { gotoAll: true } };
const work = mkdtempSync(join(tmpdir(), 'ctk-torture-sjlj-'));
const resolveInc = fileResolver([], { hosted: true });
const libc = libcSources();
const rows: Record<string, Record<string, string>> = {};
for (const [cfg, o] of Object.entries(CONFIGS)) {
  const mods: Compiled[] = TESTS.map(t => {
    const file = join(dir, t);
    try {
      const r = compileProgram([{ path: file, text: decodeSource(readFileSync(file)) }], { resolve: resolveInc, libc, ...o });
      const wasm = join(work, `${cfg}-${t}.wasm`);
      writeFileSync(wasm, r.bytes);
      return { name: t, wasm, error: null };
    } catch (e) {
      const msg = e instanceof CError ? e.message.replace(dir + '/', '') : `internal: ${(e as Error).message}`;
      return { name: t, wasm: null, error: msg.split('\n')[0]! };
    }
  });
  for (const e of engines) {
    const runs = await runEngine(e, mods, n => [n], { jobs, timeout: { interp: 60000, native: 30000, wazero: 30000, rv32emu: 120000 }, work });
    TESTS.forEach((t, i) => {
      const r = runs[i];
      (rows[t] ??= {})[`${e} ${cfg}`] = mods[i]!.error
        ? `compile error: ${mods[i]!.error}`
        : !r ? 'no run' : r.timedOut ? 'timeout' : r.code === 0 ? 'pass' : `exit ${r.code} ${r.stderr.split('\n')[0]}`;
    });
  }
}
const cols = Object.keys(CONFIGS).flatMap(c => engines.map(e => `${e} ${c}`));
console.log(`| test | ${cols.join(' | ')} |`);
console.log(`|---|${cols.map(() => '---').join('|')}|`);
for (const t of TESTS) console.log(`| ${t} | ${cols.map(k => rows[t]![k]).join(' | ')} |`);
console.log(`${TESTS.filter(t => cols.every(k => rows[t]![k] === 'pass')).length}/${TESTS.length} pass everywhere`);
