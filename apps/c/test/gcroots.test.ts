// -fgc-roots (CTK-024): roots for a conservative GC that scans the shadow stack. test/gcroots/list.c has such a
// collector (every allocation collects, a freed block is poisoned and reused first) and keeps its objects only in
// local variables across calls. Built with -fgc-roots=gc_collect it prints "roots kept" on every engine; built without
// it, the values live across the calls are in Wasm locals (registers) the scan cannot see, and it prints "roots missed":
// the test fails without the pass, which is what makes it a test of the pass.

import { outputText } from '@go-go-golems/ctk-run/wasi';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { compileProgram } from '../src/index.ts';
import type { CompileOptions, Lowered } from '../src/index.ts';
import { hosted } from '../libc/library.ts';
import { nativeModule, referenceModule } from '../realworld/run.ts';
import type { ProgramSpec, Project } from '../realworld/manifest.ts';
import { runWasi } from '@go-go-golems/ctk-run/interp';
import { runRv32Emu } from '../src/run/rv32emu.ts';
import { buildWasiHost, compileNative, runNative } from '@go-go-golems/ctk-run/native';

const file = join(dirname(fileURLToPath(import.meta.url)), 'gcroots', 'list.c');
const text = readFileSync(file, 'utf8');
const build = (o: CompileOptions): Lowered => compileProgram([{ path: file, text }], { ...hosted([]), check: true, ...o }).program;
const KEPT = 'build_and_walk 780040\ntwo_lists 435\ndead freed 4 (sink 10)\nroots kept\n';

const programs = new Map<string, Lowered>();
const prog = (name: 'without' | 'collector' | 'every call'): Lowered => {
  if (!programs.has(name)) programs.set(name, build(name === 'without' ? {} : { gcRoots: name === 'collector' ? ['gc_collect'] : true }));
  return programs.get(name)!;
};

/** the volatile stores the pass made (i32.store or i64.store into a frame slot) */
const stores = (p: Lowered): number =>
  p.ir.fns.flatMap(f => f.values()).filter(v => (v.kind === 'i32.store' || v.kind === 'i64.store') && v.attrs.volatile && v.args[0].kind === 'stack.slot').length;

test('interp: roots kept with -fgc-roots=gc_collect, missed without', () => {
  assert.equal(outputText(runWasi(prog('collector'), { args: ['list'] }), 'latin1').stdout, KEPT);
  assert.equal(outputText(runWasi(prog('every call'), { args: ['list'] }), 'latin1').stdout, KEPT);
  assert.match(outputText(runWasi(prog('without'), { args: ['list'] }), 'latin1').stdout, /roots missed/);
});

test('rv32emu: roots kept with -fgc-roots=gc_collect', () => {
  assert.equal(outputText(runRv32Emu(prog('collector'), { args: ['list'] }), 'latin1').stdout, KEPT);
});

const hasCC = (() => {
  try {
    execFileSync(process.env['CC'] || 'cc', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();
test('native: roots kept with -fgc-roots=gc_collect, missed without', { skip: process.platform !== 'linux' || process.arch !== 'x64' || !hasCC ? 'needs x86-64 Linux and cc' : false }, () => {
  const host = buildWasiHost();
  const work = mkdtempSync(join(tmpdir(), 'ctk-c-gcroots-'));
  try {
    const run = (name: 'without' | 'collector') => {
      const so = join(work, `${name}.so`);
      compileNative(prog(name), so);
      const r = outputText(runNative(host, so, ['list']), 'latin1');
      assert.equal(r.signal, null);
      return r.stdout;
    };
    assert.equal(run('collector'), KEPT);
    assert.match(run('without'), /roots missed/);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("a program's reference module follows its manifest's -fgc-roots, in every runner", { skip: process.platform !== 'linux' || !hasCC ? 'needs Linux and cc' : false }, () => {
  // tools/bench compiled clang's MicroPython without the manifest's -fgc-roots=gc_collect, so its collector freed
  // live objects (gc_free's assertion, then a trap); the ladder and the benchmarks now both compile through referenceModule
  const host = buildWasiHost();
  const work = mkdtempSync(join(tmpdir(), 'ctk-c-ref-manifest-'));
  try {
    const input = prog('without');
    const stack = Number(input.ir.meta.stackPointer);
    const module = { ...input.module, exports: [...input.module.exports, { name: '__stack_pointer', kind: 'global' as const, index: stack }] };
    const bytes = join(work, 'ref.wasm');
    writeFileSync(bytes, wasmBinary({ ...input, module }));
    const run = (flags: string[]) => {
      const p = { m: { name: 'list', flags } } as unknown as Project;
      const so = join(work, `ref${flags.length}.so`);
      assert.equal(referenceModule(p, { name: 'list', sources: [] } as unknown as ProgramSpec, bytes, so), null);
      return outputText(runNative(host, so, ['list']), 'latin1').stdout;
    };
    assert.equal(run(['-fgc-roots=gc_collect']), KEPT);
    assert.match(run([]), /roots missed/);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test('only calls that may reach a collector store their live values', () => {
  // the program's own volatile locals are volatile stores into slots too
  const base = stores(prog('without'));
  const some = stores(prog('collector')) - base;
  const all = stores(prog('every call')) - base;
  assert.ok(some > 0, 'the calls into gc_alloc store their live values');
  // printf, memset and the collector's own helpers cannot reach gc_collect: fewer stores than before every call
  assert.ok(some < all, `${some} stores with -fgc-roots=gc_collect, ${all} with every call`);
});

test('native reference compilation keeps roots in Wasm locals', { skip: process.platform !== 'linux' || !hasCC ? 'needs Linux and cc' : false }, () => {
  const host = buildWasiHost();
  const work = mkdtempSync(join(tmpdir(), 'ctk-c-ref-gcroots-'));
  try {
    const input = prog('without');
    const stack = Number(input.ir.meta.stackPointer);
    const module = { ...input.module, exports: [...input.module.exports, { name: '__stack_pointer', kind: 'global' as const, index: stack }] };
    const bytes = join(work, 'ref.wasm');
    const so = join(work, 'ref.so');
    writeFileSync(bytes, wasmBinary({ ...input, module }));
    assert.equal(nativeModule(bytes, so, ['gc_collect']), null);
    const run = outputText(runNative(host, so, ['list']), 'latin1');
    assert.equal(run.code, 0, run.stderr);
    assert.equal(run.stdout, KEPT);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test('a function whose only frame is an inlined callee\'s gets a frame of its own', () => {
  // inlined-frame.c: build() checks the IR (verifySSA) after the pass
  const f = join(dirname(file), 'inlined-frame.c');
  const p = compileProgram([{ path: f, text: readFileSync(f, 'utf8') }], { ...hosted([]), check: true, gcRoots: ['gc_collect'] }).program;
  assert.equal(outputText(runWasi(p, { args: ['x'] }), 'latin1').stdout, '122\n');
});

test('a named collector small enough to inline keeps its calls (PR #22 review)', () => {
  // with WRAPPED_COLLECTOR, gc_collect is a one-line wrapper around a noinline scan; optimized, the inliner would
  // remove it, and the pass would find no call to gc_collect: every root missed
  const p = build({ gcRoots: ['gc_collect'], defines: { WRAPPED_COLLECTOR: '1' } });
  assert.equal(outputText(runWasi(p, { args: ['list'] }), 'latin1').stdout, KEPT);
});
