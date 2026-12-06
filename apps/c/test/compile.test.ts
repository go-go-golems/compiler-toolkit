// The compiler's pieces: the encoder round-trips through apps/wasm's decoder, errors carry positions, provenance
// leads from instructions back to C lines, and the folding pass computes with wasm's semantics.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile, CError, decodeSource } from '../src/index.ts';
import { fileResolver } from '../src/resolve.ts';
import { run } from '../src/host.ts';
import { decode, validate } from '@go-go-golems/ctk-wasm';

const dir = join(dirname(fileURLToPath(import.meta.url)), 'programs');
const c = (src: string, opts = {}) => compile(src, 't.c', { resolve: fileResolver([]), ...opts });
const strip = (x: unknown): unknown =>
  JSON.parse(JSON.stringify(x, (k, v) => (k === 'at' || k === 'customs' ? undefined : typeof v === 'bigint' ? `${v}n` : v instanceof Map ? [...v] : v instanceof Uint8Array ? [...v] : v)));

test('the encoder round-trips through the decoder (every test program)', () => {
  for (const p of readdirSync(dir).filter(f => f.endsWith('.c'))) {
    const file = join(dir, p);
    const r = compile(readFileSync(file, 'utf8'), file, { resolve: fileResolver([]) });
    const back = decode(r.bytes);
    validate(back);
    assert.deepEqual(strip(back), strip(r.module), p);
  }
});

test('int main(void) { return 42; }', () => {
  assert.equal(run(c('int main(void) { return 42; }').bytes).code, 42);
});

test('errors have file:line:col', () => {
  const bad: [string, RegExp][] = [
    ['int main(void) {\n  return x;\n}', /^t\.c:2:10: error: use of undeclared identifier 'x'/],
    ['int main(void) {\n  int a[n];\n}', /^t\.c:2:9: error: /],
    ['int f(a) int b; { return a; }', /^t\.c:1:\d+: error: parameter named 'b' is missing/],
    ['_Complex double z;', /^t\.c:1:1: error: .*_Complex/],
    ['struct s; int main(void) { struct s v; return 0; }', /^t\.c:1:\d+: error: .*incomplete/],
    ['int main(void) { const int c = 1; c = 2; return c; }', /^t\.c:1:37: error: cannot assign to variable 'c' with const-qualified type/],
    ['typedef const int CI; int f(CI x) { x++; return x; }', /^t\.c:1:\d+: error: cannot assign to variable 'x'/],
    ['int main(void) { int *const p = 0; p = 0; return 0; }', /^t\.c:1:\d+: error: cannot assign to variable 'p'/],
    ['int main(void) { switch (1) { case 1: case 1: break; } return 0; }', /^t\.c:1:39: error: duplicate case value '1'/],
    ['int main(void) { break; }', /^t\.c:1:18: error: 'break' statement not in loop or switch statement/],
    ['#define F(x) x\nint main(void) { return F(1, 2); }', /^t\.c:2:25: error: macro 'F' requires 1 argument, but 2 given/],
    ['int main(void) { return sizeof(int[-1]); }', /^t\.c:1:\d+: error: .*negative size/],
    ['int main(void) { goto nowhere; }', /^t\.c:1:18: error: use of undeclared label 'nowhere'/],
    ['int main(void) { __builtin_nonexistent(1); return 0; }', /^t\.c:1:18: error: use of unknown builtin '__builtin_nonexistent'/],
  ];
  for (const [src, re] of bad)
    assert.throws(
      () => c(src),
      (e: unknown) => e instanceof CError && re.test(e.message),
      src,
    );
});

test("old-style definitions (C11 6.9.1) and C89's implicit int", () => {
  // undeclared parameters are int; a float parameter arrives as a double and a char one as an int
  const r = c(
    'f(a, b) { return a + b; }\n' +
      'static int g(c, x, p) char c; float x; char *p; { return c + (int)(x * 10) + p[0]; }\n' +
      'main() { static n; register i; for (i = 0; i < 3; i++) n += f(i, 10); return n + g(300, 2.5, "A"); }',
  );
  assert.equal(run(r.bytes).code, 33 + 44 + 25 + 65);
  assert.ok(r.warnings.some(w => /t\.c:1:1: warning: type specifier missing, defaults to 'int'/.test(w)), r.warnings.join('\n'));
});

test('GCC extensions: [[…]] attributes, implicit int after attributes, mode, __builtin_classify_type', () => {
  const r = c(`
    typedef int HI __attribute__((mode(HI)));
    typedef unsigned UQI __attribute__((__mode__(__QI__)));
    typedef enum { A, B } E;
    struct S { E __attribute__((mode(byte))) a, b; };
    [[gnu::noipa]] static int twice(int x) { return 2 * x; }
    __attribute__((noinline)) three(void) { return 3; }
    int main(void) {
      UQI u = 255; u++;
      HI h = 32767; h++;
      struct S s; double d; int *p;
      return sizeof(HI) == 2 && sizeof(UQI) == 1 && u == 0 && h == -32768 && sizeof(struct S) == 2
        && __builtin_classify_type(1) == 1 && __builtin_classify_type(d) == 8 && __builtin_classify_type(p) == 5
        && __builtin_classify_type(s) == 12 && __builtin_classify_type(A) == 1 + 0 * twice(1)
        ? twice(three()) : 99;
    }`);
  assert.equal(run(r.bytes).code, 6);
  assert.throws(() => c('typedef float F __attribute__((mode(SF)));'), /mode\(SF\)\)\) is not supported/);
  assert.throws(() => c('int a; extern int b __attribute__((alias("a")));'), /__attribute__\(\(alias\)\) is not supported/);
});

test("'return;' in a non-void function returns 0 (C89), and the module is valid", () => {
  const r = c('int f(int x) { if (x) return; return 5; }\nint main(void) { return f(1) * 10 + f(0); }');
  assert.equal(run(r.bytes).code, 5);
});

test('source bytes that are not UTF-8 stand for themselves in string literals (as in GCC)', () => {
  // "a", a raw 0xff byte, "b" and a valid UTF-8 "é" (two bytes): six bytes with the terminating null
  const src = new Uint8Array([...new TextEncoder().encode('const char s[] = "a'), 0xff, ...new TextEncoder().encode('b\u00e9";\nint main(void) { return sizeof s * 1000 + (unsigned char)s[1]; }')]);
  assert.equal(run(compile(decodeSource(src), 't.c', { resolve: fileResolver([]) }).bytes).code, 6 * 1000 + 0xff);
});

test('const objects: pointers to const may change, the objects themselves may not', () => {
  for (const src of [
    'int main(void) { const int *p = 0; p = 0; return 0; }',
    'int main(void) { const char *s = "a"; s++; return *s; }',
    'int f(const int a[]) { a++; return 0; }',
    'typedef const int CI; int main(void) { CI *p = 0; p = 0; return 0; }',
  ])
    c(src);
});

test('provenance: instructions trace back to their C line', () => {
  const r = c('int main(void) {\n  int x = 6;\n  return x * 7;\n}', { opt: 0 });
  const f = r.funcs.find(f => f.name === 'main')!;
  const mul = f.body.findIndex(i => i.op === 'i32.mul');
  assert.ok(mul >= 0);
  assert.match(f.locs[mul]!.where, /^t\.c:3:/);
  assert.equal(f.locs[mul]!.text, 'return x * 7;');
});

test('folding uses wasm semantics (wrapping, i64, floats) and leaves traps alone', () => {
  const r = c(`int main(void) {
    int a = 2147483647 + 0 * 1; unsigned long long b = 0xffffffffffffffffull * 3ull;
    double d = 1.0 / 3.0;
    return (a + 1 < 0) + (b == 0xfffffffffffffffdull) + (d > 0.33);
  }`);
  assert.equal(run(r.bytes).code, 3);
  const trap = c('int z(void) { return 0; } int main(void) { return 1 / z(); }');
  assert.throws(() => run(trap.bytes));
});

test('little-endian byte loads and stores become word accesses, unless the stored value reads memory', () => {
  const ops = (src: string) => c(src).module.codes.flatMap(f => f.body.map(i => i.op));
  const le = `#include <stdint.h>
    static inline uint32_t ld(const uint8_t *p) { return p[0] | p[1] << 8 | (uint32_t)p[2] << 16 | (uint32_t)p[3] << 24; }
    static inline void st(uint8_t *p, uint32_t v) { p[0] = v; p[1] = v >> 8; p[2] = v >> 16; p[3] = v >> 24; }
    uint8_t buf[8];
    int main(void) { st(buf + 1, 0x11223344u); return ld(buf + 1) == 0x11223344u && buf[1] == 0x44 && buf[4] == 0x11; }`;
  const o = ops(le);
  assert.equal(o.filter(x => x === 'i32.load8_u').length, 2, 'the word load is combined (two byte loads remain: buf[1], buf[4])');
  assert.ok(!o.includes('i32.store8'), 'the word store is combined');
  assert.ok(o.includes('i32.store') && o.includes('i32.load'));
  assert.equal(run(c(le).bytes).code, 1);
  // the value is re-read after each byte store: combining would change the result
  const alias = `#include <stdint.h>
    uint32_t w = 0x01020304u;
    int main(void) { uint8_t *p = (uint8_t *)&w; p[0] = w; p[1] = w >> 8; p[2] = w >> 16; p[3] = w >> 24; return w == 0x01020304u; }`;
  assert.ok(ops(alias).includes('i32.store8'));
  assert.equal(run(c(alias).bytes).code, 1);
});
