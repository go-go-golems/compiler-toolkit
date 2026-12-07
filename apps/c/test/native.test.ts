// The C library's test programs (test/libc/*.c) on the native engine: ctk-c's module compiled by apps/wasm's x86-64
// backend, linked with its runtime, run by native/wasi-host.c; the same expectations as on the interpreter
// (libc.test.ts), so the two engines must agree with glibc and with each other. Needs x86-64 Linux and `cc`.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileProgram } from '../src/index.ts';
import { fileResolver, libcSources } from '../src/resolve.ts';
import { buildWasiHost, compileNative, runNative } from '../src/native.ts';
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
        const r = compileProgram([{ path: file, text: readFileSync(file, 'utf8') }], { resolve: fileResolver([], { hosted: true }), libc: libcSources() });
        const so = join(work, p.replace(/\.c$/, '.so'));
        compileNative(r.program, so);
        const root = mkdtempSync(join(work, 'root-'));
        const res = runNative(host, so, testArgs(file), { stdin: testStdin(file), dir: root });
        assert.equal(res.signal, null);
        assert.equal(formatRun(res.stdout, res.stderr, res.code), readFileSync(file.replace(/\.c$/, '.expected'), 'latin1'));
      });
    await t.test('a trap exits with 134 and says so on stderr', () => {
      const r = compileProgram([{ path: 'trap.c', text: 'int main(void) { volatile int z = 0; return 1 / z; }' }], { resolve: fileResolver([], { hosted: true }), libc: libcSources() });
      const so = join(work, 'trap.so');
      compileNative(r.program, so);
      const res = runNative(host, so, ['trap']);
      assert.deepEqual([res.code, res.stdout, res.stderr], [134, '', 'wasm trap: integer divide by zero\n']);
    });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
