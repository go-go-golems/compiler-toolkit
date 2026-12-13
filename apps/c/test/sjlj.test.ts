// setjmp and longjmp (test/sjlj/*.c): each program compiled by ctk-c to mid with the C library (its SSA checked) and run
// on the three engines: mid's interpreter, the RV32 emulator and natively; stdout, stderr and the exit code against
// NAME.expected, which is what clang makes of the program natively
// with glibc (the ticket CTK-011's scripts/21-sjlj-expected.ts; -O0 and -O1 agree), or, for the programs whose first
// line says `ctk-only`, ctk-c's own behaviour where C leaves it undefined, checked by hand (with wasi-libc, abort traps:
// lost.c and unset.c end with the host's trap line, CTK-018). Then what ctk-c refuses,
// and what the may-unwind analysis does to a module.

import { outputText } from '@go-go-golems/ctk-run/wasi';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CError, compileProgram } from '../src/index.ts';
import { hosted as withLibc } from '../libc/library.ts';
import type { CompileOptions, Lowered } from '../src/index.ts';
import { fileResolver } from '../src/front/resolve.ts';
import { runWasi } from '@go-go-golems/ctk-run/interp';
import { runRv32Emu } from '../src/run/rv32emu.ts';
import { buildWasiHost, compileNative, runNative } from '@go-go-golems/ctk-run/native';
import { formatRun, testArgs, testStdin } from './libc-format.ts';
import { G_JTOK } from '../src/lower/layout.ts';

const dir = join(dirname(fileURLToPath(import.meta.url)), 'sjlj');
const programs = readdirSync(dir).filter(f => f.endsWith('.c')).sort();
const hosted = (path: string, text: string, o: CompileOptions = {}) =>
  compileProgram([{ path, text }], { ...withLibc([]), ...o });

const expected = (file: string) => readFileSync(file.replace(/\.c$/, '.expected'), 'latin1');
// each program is compiled once (with the SSA check) and run on every engine
const modules = new Map<string, Lowered>();
const compiled = (p: string) => {
  if (!modules.has(p)) {
    const file = join(dir, p);
    modules.set(p, hosted(file, readFileSync(file, 'utf8'), { check: true }).program);
  }
  return modules.get(p)!;
};

for (const p of programs) {
  const file = join(dir, p);
  test(`interp: ${p}`, () => {
    const res = outputText(runWasi(compiled(p), { args: testArgs(file), stdin: testStdin(file) }), 'latin1');
    assert.equal(formatRun(res.stdout, res.stderr, res.code), expected(file));
  });
  test(`rv32emu: ${p}`, () => {
    const res = outputText(runRv32Emu(compiled(p), { args: testArgs(file), stdin: testStdin(file) }), 'latin1');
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
      await t.test(p, () => {
        const file = join(dir, p);
        const so = join(work, p.replace(/\.c$/, '.so'));
        compileNative(compiled(p), so);
        const res = outputText(runNative(host, so, testArgs(file), { stdin: testStdin(file) }), 'latin1');
        assert.equal(res.signal, null);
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
  refuse('return (f(1), f(2) && setjmp(b));', /setjmp is not supported here/);
  refuse('return ({ int x = setjmp(b); x; });', /setjmp is not supported here/);
  refuse('return setjmp(b) + setjmp(b);', /two setjmp calls in one statement/);
  refuse('int x = 0; return __builtin_setjmp(x);', /must be a jmp_buf/);
});
test('setjmp where it is evaluated first is accepted', () => {
  for (const body of ['return f(setjmp(b));', 'return setjmp(b) && f(1);', 'return setjmp(b) ? f(1) : f(2);', 'int a[2]; a[f(0)] = setjmp(b); return a[0];', 'return (f(1), setjmp(b)) == 0;', 'return (f(1), (f(2), setjmp(b)));'])
    hosted('/ok.c', `#include <setjmp.h>\nstatic jmp_buf b;\nint f(int);\nint f(int x) { return x; }\nint g(void) {\n${body}\n}\nint main(void) { return g(); }\n`);
});

// ------------------------------------------------------------------ the cost
test('a program without longjmp or setjmp gets no globals and no tests', () => {
  const r = hosted('/plain.c', '#include <stdio.h>\nstatic int f(int x) { return x + 1; }\nint main(void) { printf("%d\\n", f(1)); return 0; }\n');
  assert.equal(r.program.module.globals.length, 2);
  const tests = r.program.ir.fns.flatMap(f => f.values('global.get')).filter(v => v.attrs.global === G_JTOK);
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
  // the lowering's output (-O0): the optimizer inlines thrower and leaf into middle
  const r = hosted('/cost.c', src, { optimize: false });
  assert.equal(r.program.module.globals.length, 7);
  // the calls followed by a test of $jtok: a branch on it to the pad
  const unwinding = (name: string) =>
    r.program.ir.fn(name).values('br').filter(t => t.own[0].kind === 'global.get' && t.own[0].attrs.global === G_JTOK).length;
  // thrower calls longjmp; middle calls thrower (and leaf, which cannot unwind); main calls middle, printf and fp
  // (a call_indirect of type (i32)->i32, and no function of that type that may unwind has its address taken)
  assert.equal(unwinding('thrower'), 1);
  assert.equal(unwinding('middle'), 1);
  assert.equal(unwinding('main'), 1);
  assert.equal(unwinding('printf'), 0);
});
