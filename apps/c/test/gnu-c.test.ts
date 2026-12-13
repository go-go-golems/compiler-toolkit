// What wasi-libc (musl) needs from the front end (CTK-018 L1): weak and alias definitions, constructors and
// __wasm_call_ctors, _Thread_local, the asm forms that need no assembler, variable length arrays, complex types, the
// classification builtins, `__need_*` in stddef.h, a braced string initializer, and a stray quote in a skipped group.
// Freestanding programs on mid's interpreter (the test host), the expected values worked out by hand or by gcc.

import { outputText } from '@go-go-golems/ctk-run/wasi';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compile, compileProgram } from '../src/index.ts';
import { hosted } from '../libc/library.ts';
import { fileResolver } from '../src/front/resolve.ts';
import { run } from '../src/run/test-host.ts';
import { runWasi } from '@go-go-golems/ctk-run/interp';

const c = (src: string) => compile(src, 't.c', { resolve: fileResolver([]), check: true });
const code = (src: string) => run(c(src).program).code;
/** a program that prints with the test host's print_int and print_double (one value each, no separator) */
const out = (src: string) =>
  run(c('void print_int(int); void print_double(double); void print_str(const char *);\n' + src.replace(/print_(int|double)\(([^;]*)\);/g, 'print_$1($2); print_str(" ");')).program).out;

test('alias: another name of a definition of the unit, a function or a variable (musl weak_alias)', () => {
  assert.equal(
    code(`static int impl(int x) { return x + 1; }
      extern __typeof(impl) pub __attribute__((__weak__, __alias__("impl")));
      int v = 40;
      extern int w __attribute__((alias("v")));
      int main(void) { w += 1; return pub(v); }`),
    42,
  );
  // the target must be defined in the unit; a tentative definition counts
  assert.equal(code(`char **env; extern char **environ __attribute__((weak, alias("env"))); int main(void) { return environ == 0 ? 3 : 4; }`), 3);
  assert.throws(() => c('extern int a; extern int b __attribute__((alias("a"))); int main(void) { return b; }'), /alias 'b' must point to a defined variable or function/);
});

test('weak: a strong definition in another unit replaces a weak one; an undefined weak function is null', () => {
  const r = compileProgram(
    [
      { path: 'a.c', text: 'int __attribute__((weak)) hook(void) { return 1; } int main(void) { return hook() * 10 + other(); } int other(void);' },
      { path: 'b.c', text: 'int hook(void) { return 4; } int other(void) { return 2; }' },
    ],
    { resolve: fileResolver([]) },
  );
  assert.equal(run(r.program).code, 42);
  // two weak definitions: the first is kept; a weak and no other: it is the definition
  const r2 = compileProgram(
    [
      { path: 'a.c', text: 'int __attribute__((weak)) hook(void) { return 5; } int main(void) { return hook(); }' },
      { path: 'b.c', text: 'int __attribute__((weak)) hook(void) { return 6; }' },
    ],
    { resolve: fileResolver([]) },
  );
  assert.equal(run(r2.program).code, 5);
  assert.equal(code('extern void f(void) __attribute__((weak)); extern int x __attribute__((weak)); int main(void) { return (f ? 1 : 2) + (&x ? 10 : 20); }'), 22);
});

test('constructors run in __wasm_call_ctors by priority, then in order', () => {
  assert.equal(
    code(`int x;
      extern void __wasm_call_ctors(void);
      __attribute__((constructor(200))) static void b(void) { x = x * 10 + 2; }
      __attribute__((constructor)) static void c(void) { x = x * 10 + 3; }
      __attribute__((constructor(100))) static void a(void) { x = x * 10 + 1; }
      int main(void) { __wasm_call_ctors(); return x; }`),
    123,
  );
});

test('_Thread_local and __thread are ordinary objects (one thread)', () => {
  assert.equal(code('_Thread_local int t = 3; static __thread int u; int main(void) { u = 4; return t * 10 + u; }'), 34);
});

test('asm: an empty template is a barrier; reading __stack_pointer is __builtin_frame_address(0); anything else is refused', () => {
  assert.equal(
    code(`int main(void) {
      int d = 7; char *sp, *fa = __builtin_frame_address(0);
      __asm__ __volatile__ ("" : : "r"(d) : "memory");
      __asm__(".globaltype __stack_pointer, i32\\n" "global.get __stack_pointer\\n" "local.set %0\\n" : "=r"(sp));
      return d + (sp == fa ? 10 : 0); }`),
    17,
  );
  assert.throws(() => c('int main(void) { __asm__("nop"); return 0; }'), /inline assembly is not supported/);
});

test('variable length arrays: on the stack, sizeof at run time, pointers to them, freed at the end of their block', () => {
  const src = `
    static void *find(const void *key, void *base, unsigned *nelp, unsigned width) {
      char (*p)[width] = base;          /* musl's lsearch */
      const char *k = key;
      for (unsigned i = 0; i < *nelp; i++) {
        unsigned j = 0;
        while (j < width && p[i][j] == k[j]) j++;
        if (j == width) return p[i];
      }
      for (unsigned j = 0; j < width; j++) p[*nelp][j] = k[j];
      return p[(*nelp)++];
    }
    static int sum(int n) { int a[n]; for (int i = 0; i < n; i++) a[i] = i * i; int s = 0; for (int i = 0; i < n; i++) s += a[i]; return s + (int)sizeof a; }
    int main(void) {
      char buf[5][3] = {"ab", "cd"};
      unsigned n = 2;
      char *r = find("xy", buf, &n, 3);
      int tot = 0;
      for (int k = 1; k < 3000; k++) { int b[k]; b[k - 1] = k; tot += b[k - 1] + sum(k % 7); if (k > 2000) continue; }
      int m = 3, k2 = 4, mat[m][k2];
      for (int i = 0; i < m; i++) for (int j = 0; j < k2; j++) mat[i][j] = i * 10 + j;
      int (*row)[k2] = mat;
      print_int((int)(r - buf[0])); print_int((int)n); print_int(tot); print_int(mat[2][3]);
      print_int((int)sizeof mat); print_int((int)sizeof(int[m])); print_int((int)(row[2] - row[0])); print_int((int)(&row[2] - &row[0]));
      return 0;
    }`;
  // gcc's output (the loop's arrays add up to 18 MB, the stack is 64 KB: each iteration must free its own)
  assert.equal(out(src).trim(), '6 3 4579422 23 48 12 8 2');
  assert.throws(() => c('int n = 3; int a[n];'), /variable length array declaration not allowed at file scope/);
});

test('variable length arrays: a jump out of their scope gives the stack back; a jump into one, and a VLA in a struct, are refused', () => {
  // each pass allocates 4 KB and the stack is 64 KB: a goto back before the declaration (also to a label in an inner
  // scope, torture's vla-dealloc-1), a break out of an inner block and a statement expression must each free theirs
  const src = `
    void *volatile p;
    int main(void) {
      int n = 0, hits = 0;
      if (0) { lab:; }
      int x[1000 + n % 2];
      x[0] = n; p = x; n++;
      if (n < 3000) goto lab;
      for (int i = 0; i < 3000; i++) { int y[1000]; y[i % 1000] = i; p = y; { int z[i % 3 + 1000]; z[0] = 1; p = z; if (i % 2) continue; } hits++; }
      for (int i = 0; i < 3000; i++) hits += ({ int w[1000 + i % 2]; w[0] = 1; p = w; w[0]; });
      again: { int v[1000]; v[0] = n; p = v; if (--n > 0) goto again; }
      print_int(hits); print_int(n);
      return 0;
    }`;
  assert.equal(out(src).trim(), '4500 0');
  assert.throws(() => c('int f(int n) { goto in; int a[n]; in: return a[0]; } int main(void) { return f(1); }'), /cannot jump from this goto statement to its label: it bypasses the declaration of a variable length array/);
  assert.throws(() => c('int f(int n, int k) { switch (k) { int a[n]; case 1: return a[0]; } return 0; } int main(void) { return f(1, 1); }'), /cannot jump from switch statement to this case label/);
  // GCC lays such a struct out at run time; clang refuses it (torture's 20041218-2 and three more)
  assert.throws(() => c('int f(int n) { struct s { char b[n]; }; return sizeof(struct s); } int main(void) { return f(3); }'), /fields must have a constant size: 'variable length array in structure' extension will never be supported/);
});

test('complex types: arithmetic, conversions, comparisons, GNU imaginary constants and ~, the parts builtins', () => {
  const src = `
    typedef double _Complex cd;
    static cd mk(double a, double b) { return ((union { cd z; double xy[2]; }){.xy = {a, b}}).z; }
    static void show(cd z) { print_double(__builtin_creal(z)); print_double(__builtin_cimag(z)); }
    cd __muldc3(double a, double b, double c, double d) { return __builtin_complex(a * c - b * d, a * d + b * c); }
    int main(void) {
      cd a = mk(1, 2), b = mk(3, -4), z = a;
      show(a + b); show(a - b); show(-a); show(~a); show(2.0 * a); show(a / 2.0); show(1.0 - a);
      show(a * 1.0i);          /* complex * complex: Annex G's helper */
      z *= 2; show(z);
      float _Complex f = a;
      long double _Complex l = f;
      print_int(a == a); print_int(a != b); print_int(a == 1.0); print_int((_Bool)a); print_int((_Bool)mk(0, 0));
      print_int((int)sizeof(cd)); print_int((int)sizeof f); print_int((int)(double)l);
      return 0;
    }`;
  // gcc's output
  assert.equal(out(src).trim(), '4 -2 -2 6 -1 -2 1 -2 2 4 0.5 1 0 -2 -2 1 2 4 1 1 0 1 0 16 8 1');
  // constant complex initializers at file scope, in an array (no brace elision into the parts); gcc's output
  const statics = `
    static double _Complex g = 2.0, h = 3.0 + 4.0i, k = 1.5fi;
    static float _Complex arr[2] = { 1.0f, 2.0fi };
    int main(void) {
      double _Complex l = 5.0;
      print_double(__builtin_creal(g)); print_double(__builtin_cimag(g)); print_double(__builtin_creal(h)); print_double(__builtin_cimag(h));
      print_double(__builtin_creal(k)); print_double(__builtin_cimag(k)); print_double(__builtin_cimagf(arr[1])); print_double(__builtin_crealf(arr[0]));
      print_double(__builtin_creal(l)); print_double(__builtin_cimag(l)); print_int(__builtin_classify_type(l));
      return 0;
    }`;
  assert.equal(out(statics).trim(), '2 0 3 4 0 1.5 2 1 5 0 9');
  assert.throws(() => c('_Complex int z;'), /complex integer type/);
  assert.throws(() => c('double _Complex z = { .__re = 1 };'), /designator into non-aggregate type/);
});

test('the classification and quiet comparison builtins, wasm min and max, FLT_ROUNDS', () => {
  const src = `
    int main(void) {
      double inf = __builtin_inf(), nan = __builtin_nan(""), sub = 1e-310, one = 1.0;
      float fs = 1e-40f;
      print_int(__builtin_isfinite(one) + 2 * __builtin_isfinite(inf) + 4 * __builtin_isfinite(nan));
      print_int(__builtin_isnormal(one) + 2 * __builtin_isnormal(sub) + 4 * __builtin_isnormal(0.0) + 8 * __builtin_isnormal(fs));
      #define C(x) __builtin_fpclassify(0, 1, 4, 3, 2, x)
      print_int(C(nan) * 10000 + C(inf) * 1000 + C(one) * 100 + C(sub) * 10 + C(0.0));
      print_int(__builtin_isgreater(2.0, 1.0) + 2 * __builtin_isless(nan, 1.0) + 4 * __builtin_islessgreater(1.0, 2.0) + 8 * __builtin_isunordered(nan, 1.0));
      print_double(__builtin_wasm_min_f64(-0.0, 0.0)); print_int(__builtin_wasm_max_f64(nan, 1.0) != __builtin_wasm_max_f64(nan, 1.0));
      print_int(__builtin_flt_rounds());
      return 0;
    }`;
  // gcc's output, with the wasm builtins written out as the Wasm spec defines min and max (NaN-propagating, -0 < +0)
  assert.equal(out(src).trim(), '1 1 1432 13 -0 1 1');
});

test("the typed overflow builtins (the library's __ctk_overflow)", () => {
  const r = compileProgram(
    [{ path: 'main.c', text: `#include <stdio.h>
      int main(void) {
        unsigned u; unsigned long ul; long long ll; int i;
        int a = __builtin_umul_overflow(0x10000u, 0x10000u, &u), b = __builtin_umull_overflow(3ul, 5ul, &ul);
        int c = __builtin_saddll_overflow(0x7fffffffffffffffll, 1ll, &ll), d = __builtin_ssub_overflow(-5, 7, &i);
        printf("%d %u %d %lu %d %lld %d %d\\n", a, u, b, ul, c, ll, d, i);
        return 0;
      }` }],
    { ...hosted([]) },
  );
  // gcc's output
  assert.equal(outputText(runWasi(r.program), 'latin1').stdout, '1 0 0 15 1 -9223372036854775808 0 -12\n');
});

test("headers: stddef.h's __need_* protocol, a braced string initializer, a stray quote in a skipped group", () => {
  assert.equal(
    code(`#define __need_wint_t
      #include <stddef.h>
      wint_t w = 5;
      #include <stddef.h>
      static const char x[17] = { "0123456789ABCDEF" };
      #if 0
      it's skipped
      #endif
      int main(void) { return (int)sizeof(size_t) + w + x[10] - 'A'; }`),
    9,
  );
  assert.throws(() => c("int x = 'a;"), /missing terminating ' character/);
});

test("GCC's __sync builtins are the plain operations (one thread), on integers of every size and on pointers", () => {
  const src = `
    int main(void) {
      int x = 5; short s = -3; long long ll = 1ll << 40; char *p = 0, *q = (char *)&x;
      print_int(__sync_val_compare_and_swap(&x, 5, 7)); print_int(x);
      print_int(__sync_val_compare_and_swap(&x, 5, 9)); print_int(x);
      print_int(__sync_bool_compare_and_swap(&x, 7, 1)); print_int(x);
      print_int(__sync_fetch_and_add(&x, 10)); print_int(__sync_add_and_fetch(&x, 10)); print_int(x);
      print_int(__sync_fetch_and_sub(&s, 2)); print_int(s); print_int(__sync_nand_and_fetch(&x, 6));
      print_int(__sync_lock_test_and_set(&x, 42)); print_int(x); __sync_lock_release(&x); print_int(x);
      print_int((int)(__sync_or_and_fetch(&ll, 1) >> 32)); print_int((int)__sync_fetch_and_xor_8(&ll, 3));
      print_int(__sync_val_compare_and_swap(&p, 0, q) == 0); print_int(p == q);
      __sync_synchronize();
      return 0;
    }`;
  // gcc's output
  assert.equal(out(src).trim(), '5 7 7 7 1 1 1 21 21 -3 -5 -5 -5 42 0 256 1 1 1');
});

test('a NaN folded at translation time has the sign C gives it, not the host machine\'s (0.0/0.0 is positive, as clang folds it)', () => {
  const src = `
    static const double sd = -__builtin_nan("");
    static const float sf = (0.0f/0.0f);
    int main(void) {
      double a = -__builtin_nan(""), b = 0.0 / 0.0, c = -(0.0 / 0.0), d = -(-__builtin_nan("")), e = 1.0 + (-__builtin_nan(""));
      float f = (float)(-__builtin_nan(""));
      print_int(__builtin_signbit(a) != 0); print_int(__builtin_signbit(b) != 0); print_int(__builtin_signbit(c) != 0);
      print_int(__builtin_signbit(d) != 0); print_int(__builtin_signbit(e) != 0); print_int(__builtin_signbit(f) != 0);
      print_int(__builtin_signbit(sf) != 0); print_int(__builtin_signbit(sd) != 0);
      return 0;
    }`;
  // clang's output (x86-64)
  assert.equal(out(src).trim(), '1 0 1 0 1 1 0 1');
});

test("?: with a null pointer constant has the other operand's type; with a complex operand, a complex type (musl's <tgmath.h>)", () => {
  // the expected values are gcc's
  assert.equal(
    out(`#define __type1(c,t) __typeof__(*(0?(t*)0:(void*)!(c)))
      #define __type2(c,t1,t2) __typeof__(*(0?(__type1(c,t1)*)0:(__type1(!(c),t2)*)0))
      int main(void) {
        print_int(sizeof *(0 ? (double *)0 : (void *)0));
        print_int(sizeof(__type2(1, double, char)));
        print_int(sizeof(__type2(0, double, char)));
        print_int(sizeof(1 ? 1.0f : (float _Complex)0));
        print_int(sizeof(1 ? 1.0 : (float _Complex)0));
        double _Complex z = 0 ? (double _Complex)2 : 3.5f;
        print_double(__builtin_creal(z));
        return 0;
      }`),
    '8 8 1 8 16 3.5 ',
  );
});

test('#include_next: the search goes on after the directory of the including header', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctk-c-include-next-'));
  try {
    for (const d of ['a', 'b']) mkdirSync(join(dir, d));
    writeFileSync(join(dir, 'a', 'x.h'), '#define A 1\n#if __has_include_next(<x.h>)\n#include_next <x.h>\n#endif\n');
    writeFileSync(join(dir, 'b', 'x.h'), '#define B 2\n');
    const r = compile('#include <x.h>\nint main(void) { return A + B; }', join(dir, 't.c'), { resolve: fileResolver([join(dir, 'a'), join(dir, 'b')]), check: true });
    assert.equal(run(r.program).code, 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
