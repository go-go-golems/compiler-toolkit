// The RV32 engine (src/run/rv32emu.ts): the C library's tests (test/libc/*.c, as libc.test.ts) compiled by ctk-c to mid,
// then by apps/wasm's RV32 backend, and run on packages/rv32's emulator with the interpreter's WASI host; the same expected
// output (the clang reference's, libc.test.ts) as on the interpreter. Also a trap and an exit code through the emulator.

import { outputText, TRAP_EXIT, memFS } from '@go-go-golems/ctk-run/wasi';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileProgram } from '../src/index.ts';
import { hosted as withLibc } from '../libc/library.ts';
import { fileResolver } from '../src/front/resolve.ts';
import { runRv32Emu } from '../src/run/rv32emu.ts';
import { formatRun, testArgs, testStdin } from './libc-format.ts';

const dir = join(dirname(fileURLToPath(import.meta.url)), 'libc');
const hosted = (path: string, text: string) => compileProgram([{ path, text }], { ...withLibc([]) }).program;

for (const p of readdirSync(dir).filter(f => f.endsWith('.c')).sort()) {
  const file = join(dir, p);
  test(`rv32emu: ${p}`, () => {
    const res = outputText(runRv32Emu(hosted(file, readFileSync(file, 'utf8')), { args: testArgs(file), stdin: testStdin(file), fs: memFS() }), 'latin1');
    assert.equal(formatRun(res.stdout, res.stderr, res.code), readFileSync(file.replace(/\.c$/, '.expected'), 'latin1'));
  });
}

test('rv32emu: a trap is exit 134 with the message on stderr; the cycle model counts', () => {
  const src = '#include <stdio.h>\nint z;\nint main(void) { printf("before\\n"); fflush(stdout); return 1 / z; }\n';
  const res = outputText(runRv32Emu(hosted('/trap.c', src), { model: true }), 'latin1');
  assert.equal(res.code, TRAP_EXIT);
  assert.equal(res.stdout, 'before\n');
  assert.equal(res.stderr, 'wasm trap: integer divide by zero\n');
  assert.ok(res.instret! > 0 && res.cycles! >= res.instret!);
});
