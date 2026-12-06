// A global array indexed by a negative variable plus a constant (test/programs/neg-index.c, CTK-011 rung 5): the
// peephole that folds `x + c` into a load's or store's offset must not move a global's address into the offset when x
// may be negative, since wasm adds the offset without wrapping. The program, linked with the C library through a
// small shim for io.h's print functions, at -O0 and -O1 (and -O1 without the reassoc rules) on the interpreter, the
// RV32 emulator and the native engine; the expected output is clang's (neg-index.expected).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileProgram } from '../src/index.ts';
import type { CompileOptions } from '../src/index.ts';
import { fileResolver, libcSources } from '../src/resolve.ts';
import { runWasi } from '../src/wasi.ts';
import { runRv32Emu } from '../src/rv32emu.ts';
import { buildWasiHost, compileNative, runNative } from '../src/native.ts';

const dir = join(dirname(fileURLToPath(import.meta.url)), 'programs');
const file = join(dir, 'neg-index.c');
const shim = `#include <stdio.h>
void print_int(int v) { printf("%d", v); }
void print_u64(unsigned long long v) { printf("%llu", v); }`;
const want = readFileSync(join(dir, 'neg-index.expected'), 'utf8').replace(/\[exit 0\]\n$/, '');
const configs: [string, CompileOptions][] = [
  ['-O0', { opt: 0 }],
  ['-O1', {}],
  ['-O1 without reassoc', { passes: { reassoc: false } }],
];
const build = (o: CompileOptions) =>
  compileProgram(
    [
      { path: file, text: readFileSync(file, 'utf8') },
      { path: join(dir, 'neg-index-shim.c'), text: shim },
    ],
    { resolve: fileResolver([dir], { hosted: true }), libc: libcSources(), check: true, ...o },
  ).bytes;

for (const [tag, o] of configs) {
  test(`neg-index ${tag}: interp and rv32emu`, () => {
    const bytes = build(o);
    for (const r of [runWasi(bytes), runRv32Emu(bytes)]) {
      assert.equal(r.stderr, '');
      assert.equal(r.stdout, want);
      assert.equal(r.code, 0);
    }
  });
}

const hasCC = (() => {
  try {
    execFileSync(process.env['CC'] || 'cc', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();
test('neg-index: native', { skip: process.platform !== 'linux' || process.arch !== 'x64' || !hasCC ? 'needs x86-64 Linux and cc' : false }, () => {
  const host = buildWasiHost();
  const work = mkdtempSync(join(tmpdir(), 'ctk-c-negindex-'));
  try {
    for (const [tag, o] of configs) {
      const so = join(work, `${tag.replace(/\W+/g, '_')}.so`);
      compileNative(build(o), so);
      const r = runNative(host, so, ['neg-index']);
      assert.equal(r.stdout, want, tag);
      assert.equal(r.code, 0, tag);
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
