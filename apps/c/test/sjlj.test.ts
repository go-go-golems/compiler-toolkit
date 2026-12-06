// setjmp and longjmp (test/sjlj/*.c): each program compiled by ctk-c with the C library and run on the four engines:
// the interpreter at -O1, at -O0, with every function in the basic-block scheme (--goto-all) and at -O0 with
// --goto-all; the RV32 emulator, x86-64 and wazero at -O1 and -O0, and with CTK_SJLJ_FULL=1 also with --goto-all (the
// whole C library in the basic-block scheme takes the RV32 and x86-64 backends 20-40 s per program); stdout, stderr and the exit code against NAME.expected, which is what clang makes of the program natively
// with glibc (the ticket CTK-011's scripts/21-sjlj-expected.ts; -O0 and -O1 agree), or, for the programs whose first
// line says `ctk-only`, ctk-c's own behaviour where C leaves it undefined, checked by hand. Then what ctk-c refuses,
// and what the may-unwind analysis does to a module.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CError, compileProgram } from '../src/index.ts';
import type { CompileOptions } from '../src/index.ts';
import { fileResolver, libcSources } from '../src/resolve.ts';
import { runWasi } from '../src/wasi.ts';
import { runRv32Emu } from '../src/rv32emu.ts';
import { buildWasiHost, compileNative, runNative } from '../src/native.ts';
import { runWazero, wazeroRun } from '../src/wazero.ts';
import { formatRun, testArgs, testStdin } from './libc-format.ts';
import { decode } from '@go-go-golems/ctk-wasm';

const dir = join(dirname(fileURLToPath(import.meta.url)), 'sjlj');
const programs = readdirSync(dir).filter(f => f.endsWith('.c')).sort();
const hosted = (path: string, text: string, o: CompileOptions = {}) =>
  compileProgram([{ path, text }], { resolve: fileResolver([], { hosted: true }), libc: libcSources(), ...o });

const configs: { tag: string; o: CompileOptions }[] = [
  { tag: '-O1', o: {} },
  { tag: '-O0', o: { opt: 0 } },
  { tag: '--goto-all', o: { gotoAll: true } },
  { tag: '-O0 --goto-all', o: { opt: 0, gotoAll: true } },
];
/** the configurations the RV32 emulator, x86-64 and wazero run */
const backendConfigs = configs.slice(0, process.env['CTK_SJLJ_FULL'] ? 3 : 2);
const expected = (file: string) => readFileSync(file.replace(/\.c$/, '.expected'), 'latin1');
// each program is compiled once per configuration (with the trees' and the module's checks) and run on every engine
const modules = new Map<string, Uint8Array>();
const compiled = (p: string, c: (typeof configs)[number]) => {
  const key = `${p} ${c.tag}`;
  if (!modules.has(key)) {
    const file = join(dir, p);
    modules.set(key, hosted(file, readFileSync(file, 'utf8'), { ...c.o, check: true }).bytes);
  }
  return modules.get(key)!;
};

for (const p of programs) {
  const file = join(dir, p);
  for (const c of configs)
    test(`interp: ${p} ${c.tag}`, () => {
      const res = runWasi(compiled(p, c), { args: testArgs(file), stdin: testStdin(file) });
      assert.equal(formatRun(res.stdout, res.stderr, res.code), expected(file));
    });
  for (const c of backendConfigs)
    test(`rv32emu: ${p} ${c.tag}`, () => {
      const res = runRv32Emu(compiled(p, c), { args: testArgs(file), stdin: testStdin(file) });
      assert.equal(formatRun(res.stdout, res.stderr, res.code), expected(file));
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
const nativeSkip = process.platform !== 'linux' || process.arch !== 'x64' || !hasCC ? 'needs x86-64 Linux and cc' : false;

test('native: the setjmp programs', { skip: nativeSkip }, async t => {
  const host = buildWasiHost();
  const work = mkdtempSync(join(tmpdir(), 'ctk-c-sjlj-native-'));
  try {
    for (const p of programs)
      for (const c of backendConfigs)
        await t.test(`${p} ${c.tag}`, () => {
          const file = join(dir, p);
          const so = join(work, p.replace(/\.c$/, '.so'));
          compileNative(compiled(p, c), so);
          const res = runNative(host, so, testArgs(file), { stdin: testStdin(file) });
          assert.equal(res.signal, null);
          assert.equal(formatRun(res.stdout, res.stderr, res.code), expected(file));
        });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

const wz = wazeroRun();
test('wazero: the setjmp programs', { skip: wz ? false : 'tools/wazero-run is not built (npm run build:wazero)' }, async t => {
  const work = mkdtempSync(join(tmpdir(), 'ctk-c-sjlj-wazero-'));
  try {
    for (const p of programs)
      for (const c of backendConfigs)
        await t.test(`${p} ${c.tag}`, () => {
          const file = join(dir, p);
          const wasm = join(work, p.replace(/\.c$/, '.wasm'));
          writeFileSync(wasm, compiled(p, c));
          const res = runWazero(wz!, wasm, testArgs(file), { stdin: testStdin(file) });
          assert.equal(formatRun(res.stdout, res.stderr, res.code), expected(file));
        });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

// ------------------------------------------------------------------ what is refused
const refuse = (body: string, msg: RegExp) => {
  // g is reached from main: ctk-c generates (and checks) only the functions a program reaches
  const src = `#include <setjmp.h>\nstatic jmp_buf b;\nint f(int x) { return x; }\nint g(void) {\n${body}\n}\nint main(void) { return g(); }\n`;
  assert.throws(() => hosted('/refused.c', src), (e: unknown) => e instanceof CError && msg.test(e.message));
};
test('setjmp where it is not evaluated first in its statement is refused', () => {
  refuse('return f(1) && setjmp(b);', /setjmp is not supported here/);
  refuse('return f(1) ? setjmp(b) : 0;', /setjmp is not supported here/);
  refuse('return (f(1), setjmp(b));', /setjmp is not supported here/);
  refuse('return ({ int x = setjmp(b); x; });', /setjmp is not supported here/);
  refuse('return setjmp(b) + setjmp(b);', /two setjmp calls in one statement/);
  refuse('int x = 0; return __builtin_setjmp(x);', /must be a jmp_buf/);
});
test('setjmp where it is evaluated first is accepted', () => {
  for (const body of ['return f(setjmp(b));', 'return setjmp(b) && f(1);', 'return setjmp(b) ? f(1) : f(2);', 'int a[2]; a[f(0)] = setjmp(b); return a[0];'])
    hosted('/ok.c', `#include <setjmp.h>\nstatic jmp_buf b;\nint f(int);\nint f(int x) { return x; }\nint g(void) {\n${body}\n}\nint main(void) { return g(); }\n`);
});

// ------------------------------------------------------------------ the cost
test('a program without longjmp or setjmp gets no globals and no tests', () => {
  const r = hosted('/plain.c', '#include <stdio.h>\nstatic int f(int x) { return x + 1; }\nint main(void) { printf("%d\\n", f(1)); return 0; }\n');
  assert.equal(r.out.sjlj, false);
  assert.equal(decode(r.bytes).globals.length, 2);
  const tests = r.funcs.flatMap(f => f.body).filter(i => i.op === 'global.get' && (i as { x: number }).x === 2);
  assert.equal(tests.length, 0);
});
test('only calls that may unwind test the flag', () => {
  const src = `#include <setjmp.h>
#include <stdio.h>
static jmp_buf b;
static int leaf(int x) { return x * 3; }
static void thrower(int x) { if (x) longjmp(b, x); }
static int middle(int x) { thrower(x); return leaf(x); }
static int (*fp)(int) = leaf;
int main(void) { if (setjmp(b)) return 0; printf("%d\\n", fp(2)); return middle(1); }
`;
  const r = hosted('/cost.c', src);
  assert.equal(r.out.sjlj, true);
  assert.equal(decode(r.bytes).globals.length, 7);
  const unwinding = (name: string) => {
    const f = r.out.funcs.find(g => g.name === name)!;
    const calls: number[] = [];
    const walk = (v: any) => {
      if ((v.kind === 'call' || v.kind === 'call_indirect') && typeof v.attrs.unwind === 'number') calls.push(v.kind === 'call' ? v.attrs.func : -1);
      v.args.forEach(walk);
    };
    walk(f.root);
    return calls.length;
  };
  // thrower calls longjmp; middle calls thrower (and leaf, which cannot unwind); main calls middle, printf and fp
  // (a call_indirect of type (i32)->i32, and no function of that type that may unwind has its address taken)
  assert.equal(unwinding('thrower'), 1);
  assert.equal(unwinding('middle'), 1);
  assert.equal(unwinding('main'), 1);
  assert.equal(unwinding('printf'), 0);
});
