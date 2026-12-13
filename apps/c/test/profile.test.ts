// -fprofile (CTK-028; mid's instrument/profile.ts) end to end: a C program compiled with each mode prints what it prints
// without it, on the interpreter, natively (x86-64, the WASI host's --profile-out), on V8 (the Wasm output, through
// WebAssembly's JS API, as a browser runs it) and on the RV32 emulator; its counts are exact (known calls and loop trips); the timed mode's
// times are there and consistent (self <= inclusive). The interpreter and the native engine read the same counts.

import { outputText, jsImports, memFS, WasiExit, wasiHost } from '@go-go-golems/ctk-run/wasi';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readProfile } from '@go-go-golems/ctk-mid';
import type { Profile, ProfileMode } from '@go-go-golems/ctk-mid';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { compileProgram } from '../src/index.ts';
import { hosted } from '../libc/library.ts';
import { runWasi } from '@go-go-golems/ctk-run/interp';
import { runRv32Emu } from '../src/run/rv32emu.ts';
import { profileClockNs, profileOf } from '@go-go-golems/ctk-run/profile';
import { buildWasiHost, compileNative } from '@go-go-golems/ctk-run/native';

const hasCC = (() => {
  try {
    execFileSync(process.env['CC'] || 'cc', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();
const noNative = process.platform !== 'linux' || process.arch !== 'x64' || !hasCC ? 'needs x86-64 Linux and cc' : false;

// leaf: 1000 calls (noinline); the loop in main: 1000 trips; fib(15): 1973 calls of fib before tail-call elimination
const SRC = `#include <stdio.h>
__attribute__((noinline)) int leaf(int x) { return x * 3 + 1; }
__attribute__((noinline)) int twice(int x) { return leaf(x) + leaf(x + 1); }
int fib(int n) { return n < 2 ? n : fib(n - 1) + fib(n - 2); }
int main(int argc, char **argv) {
  long s = 0;
  for (int i = 0; i < 500; i++) s += twice(i);
  printf("%ld %d %d\\n", s, fib(15), argc);
  return 3;
}
`;
const compile = (profile?: ProfileMode) => compileProgram([{ path: '/p.c', text: SRC }], { ...hosted([]), profile }).program;
const calls = (p: Profile) => Object.fromEntries(p.functions.map(f => [f.name, f.calls]));

/** the program on V8: its Wasm, the WASI host, the profile clock; the profile read from its memory */
async function runV8(prog: ReturnType<typeof compile>): Promise<{ code: number; out: string; profile?: Profile }> {
  let out = '';
  const host = wasiHost({ args: ['p'], env: [], fs: memFS({}), write: (_fd, b) => (out += new TextDecoder().decode(b)) });
  const { instance } = await WA.instantiate(wasmBinary(prog), { wasi_snapshot_preview1: jsImports(host), ctk_profile: { clock: profileClockNs } });
  const mem = instance.exports.memory as { buffer: ArrayBuffer };
  host.bindBytes(() => new Uint8Array(mem.buffer));
  let code = 0;
  try {
    (instance.exports._start as () => void)();
  } catch (e) {
    if (!(e instanceof WasiExit)) throw e;
    code = e.code;
  }
  return { code, out, ...(prog.profile ? { profile: profileOf(prog.profile, new Uint8Array(mem.buffer)) } : {}) };
}

/** Node's WebAssembly (this package's type-checking lib has no WebAssembly namespace) */
const WA = (globalThis as unknown as { WebAssembly: { instantiate(b: Uint8Array, imports: object): Promise<{ instance: { exports: Record<string, unknown> } }> } }).WebAssembly;

const PLAIN = '751000 610 1\n';

for (const mode of ['calls', 'blocks', 'time'] as ProfileMode[])
  test(`-fprofile=${mode}: the same output, exact counts, on the interpreter and V8`, async () => {
    const prog = compile(mode);
    assert.ok(prog.profile && prog.profile.mode === mode);
    const r = outputText(runWasi(prog, { args: ['p'], profile: prog.profile }), 'latin1');
    assert.deepEqual([r.code, r.stdout], [3, PLAIN]);
    const c = calls(r.profile!);
    assert.equal(c.leaf, 1000);
    assert.equal(c.twice, 500);
    assert.ok(c.fib! >= 1 && c.fib! <= 1973, `fib: ${c.fib}`);
    const v8 = await runV8(prog);
    assert.deepEqual([v8.code, v8.out], [3, PLAIN]);
    assert.deepEqual(calls(v8.profile!), c);
    // and RV32 (the emulator: the same code the P4 runs)
    const rv = outputText(runRv32Emu(prog, { args: ['p'], profile: prog.profile }), 'latin1');
    assert.deepEqual([rv.code, rv.stdout], [3, PLAIN]);
    assert.deepEqual(calls(rv.profile!), c);
    if (mode !== 'calls') {
      // main's loop (inlined into _start): a block that ran 500 times, with a line of main's
      assert.ok(r.profile!.blocks.some(b => b.count === 500 && b.lines.some(l => /^\/p\.c:7$/.test(l))), 'the loop of line 7 ran 500 times');
      assert.deepEqual(v8.profile!.blocks.map(b => [b.fn, b.block, b.count]), r.profile!.blocks.map(b => [b.fn, b.block, b.count]));
      assert.ok(r.profile!.lines.some(l => l.file === '/p.c' && l.line === 2 && l.count === 1000));
    }
    if (mode === 'time')
      for (const p of [r.profile!, v8.profile!])
        for (const f of p.functions) {
          assert.ok(f.inclNs! >= 0 && f.selfNs! <= f.inclNs! + 1, `${f.name}: self ${f.selfNs} incl ${f.inclNs}`);
          if (f.name === 'leaf') assert.ok(f.inclNs! > 0);
        }
  });

test('without -fprofile the program has no counters, and its Wasm no clock import', async () => {
  const prog = compile();
  assert.equal(prog.profile, undefined);
  assert.ok(!prog.module.imports.some(i => i.module === 'ctk_profile'));
  assert.deepEqual(await runV8(prog).then(r => [r.code, r.out]), [3, PLAIN]);
  assert.ok(compile('time').module.imports.some(i => i.module === 'ctk_profile' && i.name === 'clock'));
  assert.ok(!compile('blocks').module.imports.some(i => i.module === 'ctk_profile'));
});

test('-fprofile natively: the host writes the counters, the same counts as the interpreter', { skip: noNative }, () => {
  const host = buildWasiHost();
  const work = mkdtempSync(join(tmpdir(), 'ctk-c-profile-'));
  try {
    for (const mode of ['calls', 'blocks', 'time'] as ProfileMode[]) {
      const prog = compile(mode);
      const layout = prog.profile!;
      const ref = outputText(runWasi(prog, { args: ['p'], profile: layout }), 'latin1').profile!;
      const so = join(work, `p-${mode}.so`);
      compileNative(prog, so);
      const bin = join(work, `p-${mode}.bin`);
      const r = spawnSync(host, ['--profile-out', bin, String(layout.base), String(layout.bytes), so, 'p'], { encoding: 'latin1' });
      assert.deepEqual([r.status, r.stdout, r.stderr], [3, PLAIN, '']);
      assert.ok(existsSync(bin));
      const p = readProfile(layout, new Uint8Array(readFileSync(bin)));
      assert.deepEqual(calls(p), calls(ref));
      assert.deepEqual(p.blocks.map(b => [b.fn, b.block, b.count]), ref.blocks.map(b => [b.fn, b.block, b.count]));
      if (mode === 'time') assert.ok(p.functions.find(f => f.name === 'leaf')!.inclNs! > 0);
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test('-nostdlib -fprofile: the freestanding run gets the clock and writes the profile (PR #24 review)', () => {
  // before: with time the module failed to instantiate (the test host resolved only "env"); with calls and blocks it ran
  // but returned before the profile was read
  const work = mkdtempSync(join(tmpdir(), 'ctk-c-prof-free-'));
  try {
    const src = join(work, 'free.c');
    writeFileSync(src, 'void print_int(int);\n__attribute__((noinline)) int sq(int x) { return x * x; }\nint main(void) { int s = 0; for (int i = 0; i < 100; i++) s += sq(i); print_int(s); return 0; }\n');
    const cli = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'cli.ts');
    for (const mode of ['calls', 'blocks', 'time']) {
      const out = join(work, `${mode}.json`);
      const r = spawnSync(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', cli, '-nostdlib', `-fprofile=${mode}`, `-fprofile-out`, out, '--run', src], { encoding: 'utf8' });
      assert.equal(r.status, 0, `${mode}: ${r.stderr}`);
      assert.equal(r.stdout, '328350', mode);
      const prof = JSON.parse(readFileSync(out, 'utf8')) as Profile;
      assert.equal(calls(prof)['sq'], 100, `${mode}: sq's calls`);
      if (mode === 'time') assert.ok(prof.functions.some(f => (f.inclNs ?? 0) > 0), 'time: inclusive times');
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
