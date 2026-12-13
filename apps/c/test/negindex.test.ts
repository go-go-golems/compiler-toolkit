// A global array indexed by a negative variable plus a constant (test/programs/neg-index.c, CTK-011 rung 5): no fold of
// `x + c` into a load's or store's offset may move a global's address into the offset when x may be negative, since a
// load adds its offset without wrapping. The program, linked with the C library through a small shim for io.h's print
// functions, on the interpreter, the RV32 emulator and the native engine; the expected output is clang's
// (neg-index.expected).

import { outputText } from '@go-go-golems/ctk-run/wasi';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileProgram } from '../src/index.ts';
import { hosted } from '../libc/library.ts';
import { fileResolver } from '../src/front/resolve.ts';
import { runWasi } from '@go-go-golems/ctk-run/interp';
import { runRv32Emu } from '../src/run/rv32emu.ts';
import { buildWasiHost, compileNative, runNative } from '@go-go-golems/ctk-run/native';

const dir = join(dirname(fileURLToPath(import.meta.url)), 'programs');
const file = join(dir, 'neg-index.c');
const shim = `#include <stdio.h>
void print_int(int v) { printf("%d", v); }
void print_u64(unsigned long long v) { printf("%llu", v); }`;
const want = readFileSync(join(dir, 'neg-index.expected'), 'utf8').replace(/\[exit 0\]\n$/, '');
const build = () =>
  compileProgram(
    [
      { path: file, text: readFileSync(file, 'utf8') },
      { path: join(dir, 'neg-index-shim.c'), text: shim },
    ],
    { ...hosted([dir]), check: true },
  ).program;

test('neg-index: interp and rv32emu', () => {
  const prog = build();
  for (const r of [outputText(runWasi(prog), 'latin1'), outputText(runRv32Emu(prog), 'latin1')]) {
    assert.equal(r.stderr, '');
    assert.equal(r.stdout, want);
    assert.equal(r.code, 0);
  }
});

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
    const so = join(work, 'neg-index.so');
    compileNative(build(), so);
    const r = outputText(runNative(host, so, ['neg-index']), 'latin1');
    assert.equal(r.stdout, want);
    assert.equal(r.code, 0);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
