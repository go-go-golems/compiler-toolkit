// A C library as a static archive (src/link/archive.ts): the index of a unit, the members a program takes (undefined
// symbols, transitively; the first definer; weak references take nothing; the start file with main), and a program
// linked with such a library, its `main` called by WASI's names (link.ts wasiMain). The library here is a few inline
// members; libc/library.ts makes wasi-libc one.

import { outputText } from '@go-go-golems/ctk-run/wasi';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, compileProgram, parse, preprocess, selectMembers, unitSymbols } from '../src/index.ts';
import type { Library, MemberIndex } from '../src/index.ts';
import type { TUnit } from '../src/sema/tast.ts';
import { fileResolver } from '../src/front/resolve.ts';
import { runWasi } from '@go-go-golems/ctk-run/interp';

const unit = (text: string, path = 'm.c'): TUnit => analyze(parse(preprocess(text, path, { resolve: fileResolver([]) }).tokens), { hosted: true });

/** a library of inline members (the start file is the last one when `start` is given) */
function library(members: Record<string, string>, start?: string): Library {
  const names = Object.keys(members);
  const units = names.map(n => unit(members[n], n));
  const index: MemberIndex[] = units.map((u, i) => ({ name: names[i], ...unitSymbols(u) }));
  return { index, member: i => ({ unit: units[i], files: new Map() }), start: start ? [names.indexOf(start)] : [], defines: {}, wasiMain: true };
}

test("a unit's index: its external definitions (weak or not), what it uses and does not define", () => {
  const s = unitSymbols(
    unit(`extern int used, unused; int __attribute__((weak)) wk(void) { return used; }
      static int helper(void) { return 0; }
      extern void maybe(void) __attribute__((weak));
      void __imported(void) __attribute__((import_module("env"), import_name("x")));
      int f(void) { if (maybe) maybe(); __imported(); return helper() + g(); }
      int g(void);
      int table[2] = { 1, 2 }; int *p = &table[1]; extern int other; int *q = &other;
      extern int a2 __attribute__((alias("table")));`),
  );
  assert.deepEqual(new Map(s.defs), new Map([['wk', true], ['f', false], ['table', false], ['p', false], ['q', false], ['a2', false]]));
  // `maybe` is a weak reference and `__imported` the host's: neither takes a member; `unused` is never used
  assert.deepEqual(s.refs.sort(), ['g', 'other', 'used']);
});

test('the members a program takes: its undefined symbols, transitively, from the first member that defines each', () => {
  const lib = library({
    'a.c': 'int a(void) { return b(); } int b(void);',
    'b.c': 'int b(void) { return 2; }',
    'b2.c': 'int b(void) { return 3; } int c(void) { return 4; }',
    'w.c': 'int w(void) { return 5; }',
    'unused.c': 'int z(void) { return 6; }',
  });
  const prog = unit('int a(void); extern int w(void) __attribute__((weak)); int main(void) { return a() + (w ? w() : 0); }');
  assert.deepEqual(selectMembers(lib, [prog], null).map(i => lib.index[i].name), ['a.c', 'b.c']);
  // a program's own definition takes nothing
  const own = unit('int a(void); int b(void) { return 9; } int main(void) { return a(); }');
  assert.deepEqual(selectMembers(lib, [own], null).map(i => lib.index[i].name), ['a.c']);
});

test("a program linked with an archive: the start file calls main by WASI's names; members it does not use stay out", () => {
  const lib = library(
    {
      'puts.c': `#include <stddef.h>
        typedef struct { const void *buf; size_t len; } iov;
        int fd_write(int, const iov *, size_t, size_t *) __attribute__((import_module("wasi_snapshot_preview1"), import_name("fd_write")));
        int say(const char *s) { size_t n = 0, w; while (s[n]) n++; iov v = { s, n }; return fd_write(1, &v, 1, &w); }`,
      'args.c': `int __main_argc_argv(int, char **) __attribute__((weak));
        int __attribute__((weak)) __main_void(void) { static char *argv[] = { "prog", 0 }; return __main_argc_argv(1, argv); }`,
      'never.c': 'int never(void) { return *(volatile int *)0x7fffffff; }',
      'crt1.c': `extern int __main_void(void); extern void __wasm_call_ctors(void);
        void proc_exit(int) __attribute__((import_module("wasi_snapshot_preview1"), import_name("proc_exit")));
        __attribute__((export_name("_start"))) void _start(void) { __wasm_call_ctors(); int r = __main_void(); if (r) proc_exit(r); }`,
    },
    'crt1.c',
  );
  const build = (src: string) => compileProgram([{ path: 'p.c', text: src }], { resolve: fileResolver([]), libc: lib, check: true });
  // main(void) is __main_void itself; args.c's weak one is not taken
  const r1 = build('int say(const char *); int main(void) { say("void\\n"); return 3; }');
  assert.deepEqual(outputText(runWasi(r1.program), 'latin1'), { code: 3, stdout: 'void\n', stderr: '' });
  assert.ok(!r1.program.ir.fns.some(f => f.name === '__main_void' || f.name === 'never'));
  // main(argc, argv) is __main_argc_argv, which args.c's __main_void calls
  const r2 = build('int say(const char *); __attribute__((constructor)) static void hi(void) { say("ctor "); } int main(int argc, char **argv) { say(argv[0]); return argc + 6; }');
  assert.deepEqual(outputText(runWasi(r2.program), 'latin1'), { code: 7, stdout: 'ctor prog', stderr: '' });
});
