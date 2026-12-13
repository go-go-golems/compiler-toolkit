// The C library's tests (test/libc/*.c): each a hosted program, compiled by ctk-c with wasi-libc, run as a WASI command
// on apps/wasm's interpreter (its runWasi) with the arguments in NAME.args, stdin from NAME.stdin and an empty in-memory
// file system; stdout, stderr and the exit code are compared with NAME.expected, which is what the same program does
// when clang compiles it against the same wasi-libc built by clang (libc/reference.ts), run natively in an empty
// directory (written by CTK-018's scripts/07-libc-expected-wasi.ts, which also lists the lines where ctk-c differs on
// purpose). No clang and no gcc are needed here.

import { outputText, memFS } from '@go-go-golems/ctk-run/wasi';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileProgram } from '../src/index.ts';
import { hosted } from '../libc/library.ts';
import { fileResolver } from '../src/front/resolve.ts';
import { runWasi } from '@go-go-golems/ctk-run/interp';
import { formatRun, testArgs, testStdin } from './libc-format.ts';

const dir = join(dirname(fileURLToPath(import.meta.url)), 'libc');
const programs = readdirSync(dir).filter(f => f.endsWith('.c')).sort();

for (const p of programs) {
  const file = join(dir, p);
  const expFile = file.replace(/\.c$/, '.expected');
  test(p, () => {
    assert.ok(existsSync(expFile), `${p} has no .expected file`);
    const r = compileProgram([{ path: file, text: readFileSync(file, 'utf8') }], { ...hosted([]) });
    const res = outputText(runWasi(r.program, { args: testArgs(file), stdin: testStdin(file), fs: memFS() }), 'latin1');
    assert.equal(formatRun(res.stdout, res.stderr, res.code), readFileSync(expFile, 'latin1'));
  });
}
