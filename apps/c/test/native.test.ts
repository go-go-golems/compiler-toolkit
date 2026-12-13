// The C library's test programs (test/libc/*.c) on the native engine: ctk-c's module compiled by apps/wasm's x86-64
// backend, linked with its runtime, run by ctk-run's native WASI host; the same expectations as on the interpreter
// (libc.test.ts), so the two engines must agree with the clang reference and with each other. Needs x86-64 Linux and
// `cc`.

import { outputText } from '@go-go-golems/ctk-run/wasi';
import { compile as compileWasm } from '@go-go-golems/ctk-wasm';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { compileProgram } from '../src/index.ts';
import { hosted } from '../libc/library.ts';
import { fileResolver } from '../src/front/resolve.ts';
import { buildWasiHost, compileNative, runNative } from '@go-go-golems/ctk-run/native';
import { formatRun, testArgs, testStdin } from './libc-format.ts';

const hasCC = (() => {
  try {
    execFileSync(process.env['CC'] || 'cc', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();
const skip = process.platform !== 'linux' || process.arch !== 'x64' || !hasCC ? 'needs x86-64 Linux and cc' : false;

const dir = join(dirname(fileURLToPath(import.meta.url)), 'libc');
const programs = readdirSync(dir).filter(f => f.endsWith('.c')).sort();

test('the libc programs on the native engine', { skip }, async t => {
  const host = buildWasiHost();
  const work = mkdtempSync(join(tmpdir(), 'ctk-c-native-'));
  try {
    for (const p of programs)
      await t.test(p, () => {
        const file = join(dir, p);
        const r = compileProgram([{ path: file, text: readFileSync(file, 'utf8') }], { ...hosted([]) });
        const so = join(work, p.replace(/\.c$/, '.so'));
        compileNative(r.program, so);
        const root = mkdtempSync(join(work, 'root-'));
        const res = outputText(runNative(host, so, testArgs(file), { stdin: testStdin(file), dir: root }), 'latin1');
        assert.equal(res.signal, null);
        assert.equal(formatRun(res.stdout, res.stderr, res.code), readFileSync(file.replace(/\.c$/, '.expected'), 'latin1'));
      });
    await t.test('a trap exits with 134 and says so on stderr', () => {
      const r = compileProgram([{ path: 'trap.c', text: 'int main(void) { volatile int z = 0; return 1 / z; }' }], { ...hosted([]) });
      const so = join(work, 'trap.so');
      compileNative(r.program, so);
      const res = outputText(runNative(host, so, ['trap']), 'latin1');
      assert.deepEqual([res.code, res.stdout, res.stderr], [134, '', 'wasm trap: integer divide by zero\n']);
    });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

// A resumable decoder (resumable/resumable.c), as liblzma's lzma_decode is written: a switch on the saved state jumps to
// case labels inside nested loops, 24 variables live throughout. Through the structurizer (mid to Wasm, the gate's
// realworld-rt path) the allocator was left with edge reloads it could not color: each one's store waited for a later
// reload of its own slot (a chain of slot-to-slot edge stores), so `relieve` could not move it, and allocation failed
// ("no register left for a value that cannot be spilled"). Now such a reload moves down to its store (CTK-023,
// packages/backend/src/common/regalloc.ts).
test('a resumable decoder through the structurizer allocates, and prints what gcc and clang print', { skip }, () => {
  const host = buildWasiHost();
  const work = mkdtempSync(join(tmpdir(), 'ctk-c-resumable-'));
  try {
    const file = join(dirname(fileURLToPath(import.meta.url)), 'resumable', 'resumable.c');
    const r = compileProgram([{ path: file, text: readFileSync(file, 'utf8') }], { ...hosted([]) });
    const so = join(work, 'resumable.so');
    compileNative(compileWasm(wasmBinary(r.program), undefined, { importsThrow: false }), so);
    const res = outputText(runNative(host, so, ['resumable']), 'latin1');
    assert.deepEqual([res.code, res.stdout], [0, '3943376666\n']);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
