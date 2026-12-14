// The compiler's pieces: every test program lowers to SSA that tk.std.verifySSA accepts, errors carry positions,
// provenance leads from mid's values back to C lines, goto is a jump (no dispatch), and a dense switch is a jump table.

import { test } from 'node:test';
import { tk } from '@go-go-golems/compiler-toolkit';
import { mid } from '@go-go-golems/ctk-mid';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile, CError, decodeSource } from '../src/index.ts';
import { fileResolver } from '../src/front/resolve.ts';
import { run } from '../src/run/test-host.ts';

const dir = join(dirname(fileURLToPath(import.meta.url)), 'programs');
const c = (src: string, opts = {}) => compile(src, 't.c', { resolve: fileResolver([]), ...opts });

test('every test program lowers to valid SSA (tk.std.verifySSA)', () => {
  for (const p of readdirSync(dir).filter(f => f.endsWith('.c'))) {
    const file = join(dir, p);
    compile(readFileSync(file, 'utf8'), file, { resolve: fileResolver([]), check: true });
  }
});

test('the compiler runs without node: no `process` global (PR #16 review)', () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'process')!;
  Object.defineProperty(globalThis, 'process', { value: undefined, configurable: true, writable: true });
  let r: ReturnType<typeof c>;
  try {
    r = c('int main(void) { return 7; }');
  } finally {
    Object.defineProperty(globalThis, 'process', saved);
  }
  assert.equal(run(r.program).code, 7);
});

test('int main(void) { return 42; }', () => {
  assert.equal(run(c('int main(void) { return 42; }').program).code, 42);
});

test('errors have file:line:col', () => {
  const bad: [string, RegExp][] = [
    ['int main(void) {\n  return x;\n}', /^t\.c:2:10: error: use of undeclared identifier 'x'/],
    ['int main(void) {\n  int a[n];\n}', /^t\.c:2:9: error: /],
    ['int f(a) int b; { return a; }', /^t\.c:1:\d+: error: parameter named 'b' is missing/],
    ['_Complex int z;', /^t\.c:1:1: error: .*complex integer type/],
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
    // a name of Object.prototype is not a library builtin (sema's table is a plain object; CTK-011 rung 8)
    ['int main(void) { return __builtin_toString(1); }', /^t\.c:1:25: error: use of unknown builtin '__builtin_toString'/],
    ['typedef int __attribute__((mode(constructor))) T;', /^t\.c:1:\d+: error: __attribute__\(\(mode\(constructor\)\)\) is not supported/],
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
  assert.equal(run(r.program).code, 33 + 44 + 25 + 65);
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
  assert.equal(run(r.program).code, 6);
  assert.throws(() => c('typedef float F __attribute__((mode(SF)));'), /mode\(SF\)\)\) is not supported/);
});

test("packed bit-fields across a boundary of their type sit in an unaligned unit, wider than the type where needed (as GCC); only a field over more than 8 bytes is refused", () => {
  // b at bits 28..39: a 4-byte unit at byte 1 (bits 8..39) holds it; a 1-byte field across a byte: a unit at byte 0 can't
  const r1 = c(`struct __attribute__((packed)) S { unsigned a : 28; unsigned b : 12; } s;
    int main(void) { s.a = 0xabcdef1; s.b = 0x9a5; s.b += 1; s.a ^= 1;
      return sizeof(struct S) == 5 && s.a == 0xabcdef0 && s.b == 0x9a6 ? 7 : 99; }`);
  assert.equal(run(r1.program).code, 7);
  const r0 = c(`struct __attribute__((packed)) T { unsigned char a : 4; unsigned char b : 6; } t;
    int main(void) { t.a = 0xf; t.b = 0x2a; t.b += 0x11; return sizeof(struct T) == 2 && t.a == 0xf && t.b == 0x3b ? 7 : 99; }`);
  assert.equal(run(r0.program).code, 7);
  // an unsigned (4-byte) 16-bit field at bit 4 spans bytes 0..2; the 4-byte unit that would end at its last byte starts
  // before the struct, so it starts at byte 0; as an unsigned short (2-byte unit) it cannot fit at any byte and is refused
  const r2 = c(`struct __attribute__((packed)) U { unsigned char x : 4; unsigned y : 16; unsigned char z : 4; } u = { 5, 0xbeef, 3 };
    int main(void) { u.y ^= 0x0101;
      return sizeof(struct U) == 3 && u.x == 5 && u.y == 0xbfee && u.z == 3 ? 7 : 99; }`);
  assert.equal(run(r2.program).code, 7);
  // wider units than the type, as GCC: an unsigned short over 3 bytes (a 4-byte unit), an unsigned over 5 (8 bytes)
  const r3 = c(`struct __attribute__((packed)) V { unsigned char x : 4; unsigned short y : 16; unsigned w : 30; unsigned q : 30; } v = { 1, 0xfedc, 0x2aaaaaaa, 7 };
    int main(void) { v.y += 0x11; v.w ^= 0x3fffffff; v.q = v.q * 3 + v.y;
      return sizeof(struct V) == 10 && v.x == 1 && v.y == 0xfeed && v.w == 0x15555555 && v.q == 0xfeed + 21 ? 7 : 99; }`);
  assert.equal(run(r3.program).code, 7);
  assert.throws(() => c(`struct __attribute__((packed)) X { unsigned long long a : 4, b : 62; } x;`), /bit-field 'b' spans more than 8 bytes in a packed struct: not supported/);
  // c in byte 0, a in bits 8..27 and b in bits 28..31 of the same 4-byte unit, which also holds c
  const r = c(`struct __attribute__((packed)) P { char c; unsigned a : 20; unsigned b : 4; } p;
    int main(void) { p.c = 1; p.a = 0xabcde; p.b = 0xd;
      return sizeof(struct P) == 4 && p.a == 0xabcde && p.b == 0xd && p.c == 1 ? 7 : 99; }`);
  assert.equal(run(r.program).code, 7);
});

test('#pragma pack: pack(N), push and pop, pack(), _Pragma; layouts as GCC and clang give them', () => {
  // Csmith seed 30131: a union of a #pragma pack(1) struct and an int32 read the int through an unpacked layout
  const r = c(`#include <stddef.h>
    #pragma pack(push)
    #pragma pack(1)
    struct A { short a; long long b; };
    struct Ab { char c; unsigned x : 3; unsigned y : 7; };
    #pragma pack(2)
    struct B { char a; int b; };
    struct C { char a; long long b; };
    #pragma pack(pop)
    struct D { char a; int b; };
    _Pragma("pack(push, 4)")
    struct E { char a; long long b; };
    _Pragma("pack(pop)")
    #pragma pack(1)
    #pragma pack()
    struct F { char a; long long b; };
    union U { struct A s; int i; } u = { { -1, 0x712194F5E97931CALL } };
    int main(void) {
      return sizeof(struct A) == 10 && offsetof(struct A, b) == 2 && sizeof(struct Ab) == 3
        && sizeof(struct B) == 6 && offsetof(struct B, b) == 2 && sizeof(struct C) == 10 && offsetof(struct C, b) == 2
        && sizeof(struct D) == 8 && offsetof(struct D, b) == 4 && sizeof(struct E) == 12 && offsetof(struct E, b) == 4
        && sizeof(struct F) == 16 && offsetof(struct F, b) == 8 && (unsigned)u.i == 0x31caffffu;
    }`);
  assert.equal(run(r.program).code, 1);
});

test("'return;' in a non-void function returns 0 (C89), and the module is valid", () => {
  const r = c('int f(int x) { if (x) return; return 5; }\nint main(void) { return f(1) * 10 + f(0); }');
  assert.equal(run(r.program).code, 5);
});

test('source bytes that are not UTF-8 stand for themselves in string literals (as in GCC)', () => {
  // "a", a raw 0xff byte, "b" and a valid UTF-8 "é" (two bytes): six bytes with the terminating null
  const src = new Uint8Array([...new TextEncoder().encode('const char s[] = "a'), 0xff, ...new TextEncoder().encode('b\u00e9";\nint main(void) { return sizeof s * 1000 + (unsigned char)s[1]; }')]);
  assert.equal(run(compile(decodeSource(src), 't.c', { resolve: fileResolver([]) }).program).code, 6 * 1000 + 0xff);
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

test('noinline and noipa reach the optimizer: their calls are not inlined; a plain small function is', () => {
  const r = c(`
    __attribute__((noinline)) static int three(void) { return 3; }
    [[gnu::noipa]] static int twice(int x) { return 2 * x; }
    static int four(void) { return 4; }
    int main(void) { return three() + twice(5) + four(); }`);
  assert.equal(run(r.program).code, 17);
  const ir = r.program.ir;
  const called = ir.fn('main').values('call').map((v: any) => ir.meta.fnNames[v.attrs.func]);
  assert.deepEqual([...called].sort(), ['three', 'twice']);
});

test("whole program: doomgeneric's cmap_to_fb settles its settings once (non-escaping globals, speculative LICM, unswitching)", () => {
  // the loop of doomgeneric's i_video.c, reduced; with ESCAPE, s_Fb's address is in static data, so the loop's stores
  // through `out` may write it and its loads stay
  const src = (escape: boolean) => `
    typedef unsigned char uint8_t; typedef unsigned short uint16_t; typedef unsigned int uint32_t;
    struct color { uint8_t b, g, r, a; };
    struct bf { uint32_t offset, length; };
    struct fbinfo { uint32_t xres, yres, bits_per_pixel; struct bf red, green, blue; };
    static struct fbinfo s_Fb;
    ${escape ? 'struct fbinfo *fbp = &s_Fb;' : ''}
    int fb_scaling = 1;
    struct color colors[256];
    int errors;
    __attribute__((noinline)) void err(int x) { errors += x; }
    __attribute__((noinline)) void cmap_to_fb(uint8_t *out, uint8_t *in, int in_pixels) {
      for (int i = 0; i < in_pixels; i++) {
        struct color c = colors[*in];
        if (s_Fb.bits_per_pixel == 16) {
          uint16_t p = ((c.r & 0xF8) << 8) | ((c.g & 0xFC) << 3) | (c.b >> 3);
          for (int k = 0; k < fb_scaling; k++) { *(uint16_t *)out = p; out += 2; }
        } else if (s_Fb.bits_per_pixel == 32) {
          uint32_t pix = (c.r << s_Fb.red.offset) | (c.g << s_Fb.green.offset) | (c.b << s_Fb.blue.offset);
          for (int k = 0; k < fb_scaling; k++) { *(uint32_t *)out = pix; out += 4; }
        } else err(s_Fb.bits_per_pixel);
        in++;
      }
    }
    uint8_t inb[64], outb[64 * 4 * 4];
    int main(void) {
      uint32_t h = 0;
      ${escape ? 'fbp->xres = 320;' : ''}
      for (int bpp = 8; bpp <= 32; bpp += 8) {
        s_Fb.bits_per_pixel = bpp == 24 ? 16 : bpp; s_Fb.red.offset = 16; s_Fb.green.offset = 8; fb_scaling = bpp / 8;
        for (int i = 0; i < 256; i++) { colors[i].r = i; colors[i].g = i ^ 0x55; colors[i].b = 255 - i; }
        for (int i = 0; i < 64; i++) inb[i] = i * 7;
        cmap_to_fb(outb, inb, 64);
        for (int i = 0; i < 64 * 4 * 4; i++) h = h * 31 + outb[i];
      }
      return (h ^ errors) & 0x7f;
    }`;
  for (const escape of [false, true]) {
    const r = c(src(escape));
    const o = c(src(escape), { optimize: false });
    assert.equal(run(r.program).code, run(o.program).code, 'the same exit code as unoptimized');
    const f = r.program.ir.fn('cmap_to_fb') as any;
    const loops = tk.std.loops(f).all as any[];
    const body = new Set(loops.flatMap(L => L.body));
    const root = (p: any): any => (p.kind === 'ptr.add' ? root(p.args[0]) : p);
    const settings = (f.values() as any[]).filter(v => /load/.test(v.kind) && body.has(v.block) && root(v.args[0]).kind === 'global.addr' && root(v.args[0]).attrs.sym.startsWith('s_Fb')).length;
    if (escape) assert.ok(settings > 0, 'with s_Fb in static data, its loads stay in the loop');
    else {
      assert.equal(settings, 0, "no load of s_Fb's fields in a loop");
      assert.ok(loops.filter(L => L.depth === 1).length >= 3, 'the pixel loop unswitched on the format');
    }
  }
});

test('always_inline reaches the optimizer: a callee too large to inline otherwise is copied into its callers', () => {
  // the same body twice, one marked (spelled both ways, on a declaration and on the definition): the plain one is too
  // large for the inliner's size limit and stays a call
  const body = `{
      for (int k = 0; k < n; k++) {
        x ^= x << 13; x ^= x >> 17; x ^= x << 5; x += (unsigned)k * 2654435761u;
        x = (x << 7) | (x >> 25); x *= 0x9e3779b1u; x ^= x >> 15; x += 0x7f4a7c15u ^ (unsigned)k;
        x ^= x << 11; x = (x >> 3) | (x << 29); x *= 0x85ebca6bu; x ^= x >> 13;
      }
      return x;
    }`;
  const r = c(`
    #if !__has_attribute(always_inline) || !__has_attribute(__always_inline__)
    #error always_inline
    #endif
    static unsigned forced(unsigned x, int n) __attribute__((__always_inline__));
    static inline __attribute__((always_inline)) unsigned forced(unsigned x, int n) ${body}
    static unsigned plain(unsigned x, int n) ${body}
    int main(void) { return (int)((forced(1, 3) ^ plain(1, 3) ^ forced(2, 4)) & 0x7f); }`);
  const ir = r.program.ir;
  const called = ir.fn('main').values('call').map((v: any) => ir.meta.fnNames[v.attrs.func]);
  assert.deepEqual(called, ['plain']);
  const expect = (x: number, n: number) => {
    for (let k = 0; k < n; k++) {
      x = (x ^ (x << 13)) >>> 0; x = (x ^ (x >>> 17)) >>> 0; x = (x ^ (x << 5)) >>> 0; x = (x + Math.imul(k, 2654435761)) >>> 0;
      x = ((x << 7) | (x >>> 25)) >>> 0; x = Math.imul(x, 0x9e3779b1) >>> 0; x = (x ^ (x >>> 15)) >>> 0; x = (x + ((0x7f4a7c15 ^ k) >>> 0)) >>> 0;
      x = (x ^ (x << 11)) >>> 0; x = ((x >>> 3) | (x << 29)) >>> 0; x = Math.imul(x, 0x85ebca6b) >>> 0; x = (x ^ (x >>> 13)) >>> 0;
    }
    return x;
  };
  assert.equal(run(r.program).code, ((expect(1, 3) ^ expect(1, 3) ^ expect(2, 4)) >>> 0) & 0x7f);
  assert.deepEqual(r.warnings, []);
});

test('always_inline on a recursive function: its calls stay calls, with a warning', () => {
  const r = c(`
    __attribute__((always_inline)) static int down(int n) { return n <= 0 ? 0 : 1 + down(n - 1); }
    int main(void) { return down(5) + down(6); }`);
  assert.equal(run(r.program).code, 11);
  assert.deepEqual(r.warnings, ['warning: inline: always_inline function down not inlined: it is recursive']);
});

test('provenance: values trace back to their C line', () => {
  // the lowering's output (-O0): the optimizer would fold x * 7
  const r = c('int main(void) {\n  int x = 6;\n  return x * 7;\n}', { optimize: false });
  const mul = r.program.ir.fn('main').values('i32.mul')[0];
  assert.ok(mul);
  assert.match(mul.loc!.where, /^t\.c:3:/);
  assert.equal(mul.loc!.text, 'return x * 7;');
});

test('constant expressions are folded as the code computes them: an out-of-range float-to-int conversion saturates', () => {
  // torture's 20031003-1: (int)2147483648.0f is INT_MAX, as trunc_sat gives it at run time and GCC folds it
  const r = c(`int main(void) {
    volatile float big = 2147483648.0f; volatile double neg = -1.0, c300 = 300.0;
    return (int)2147483648.0f == 2147483647 && (int)2147483648.0f == (int)big && (unsigned)-1.0 == (unsigned)neg
      && (signed char)300.0 == (signed char)c300 && (long long)1e30 == 0x7fffffffffffffffLL;
  }`);
  assert.equal(run(r.program).code, 1);
  // a 64-bit integer constant to float is rounded once, as f32.convert_i64 rounds: 2^60 + 2^36 + 1 is just above the
  // halfway point between two floats, and exactly on it after a first rounding to double
  const f = c(`int main(void) {
    volatile unsigned long long x = 0x1000001000000001ULL; volatile long long y = -0x1000001000000001LL;
    return ((float)0x1000001000000001ULL == (float)x) + ((float)-0x1000001000000001LL == (float)y) * 2;
  }`);
  assert.equal(run(f.program).code, 3);
});

test('arithmetic has wasm semantics (wrapping with -fwrapv, i64, floats), signed overflow is a UBError without it, and traps stay', () => {
  const src = `int main(void) {
    int a = 2147483647 + 0 * 1; unsigned long long b = 0xffffffffffffffffull * 3ull;
    double d = 1.0 / 3.0;
    return (a + 1 < 0) + (b == 0xfffffffffffffffdull) + (d > 0.33);
  }`;
  assert.equal(run(c(src, { wrapv: true }).program).code, 3);
  // a + 1 overflows: C leaves it undefined, the add has nsw, and the interpreter reports it where it is compared
  const r = c(src);
  assert.ok(r.program.ir.fn('main').values('i32.add').some(v => v.attrs.nsw));
  assert.throws(() => run(r.program), (e: Error) => e.name === 'UBError');
  const trap = c('int z(void) { return 0; } int main(void) { return 1 / z(); }');
  assert.throws(() => run(trap.program));
});

test('little-endian byte loads and stores of one word, through a pointer that aliases what is stored', () => {
  const le = `#include <stdint.h>
    static inline uint32_t ld(const uint8_t *p) { return p[0] | p[1] << 8 | (uint32_t)p[2] << 16 | (uint32_t)p[3] << 24; }
    static inline void st(uint8_t *p, uint32_t v) { p[0] = v; p[1] = v >> 8; p[2] = v >> 16; p[3] = v >> 24; }
    uint8_t buf[8];
    int main(void) { st(buf + 1, 0x11223344u); return ld(buf + 1) == 0x11223344u && buf[1] == 0x44 && buf[4] == 0x11; }`;
  assert.equal(run(c(le).program).code, 1);
  // the value is re-read after each byte store
  const alias = `#include <stdint.h>
    uint32_t w = 0x01020304u;
    int main(void) { uint8_t *p = (uint8_t *)&w; p[0] = w; p[1] = w >> 8; p[2] = w >> 16; p[3] = w >> 24; return w == 0x01020304u; }`;
  assert.equal(run(c(alias).program).code, 1);
});

test('goto is a jump: a loop written with goto is a loop of blocks, with no dispatch', () => {
  const src = `int f(int n) {
      int s = 0, i = 0;
    again:
      if (i >= n) goto done;
      s += i;
      if (s > 100) goto big;
      i++;
      goto again;
    big:
      s = -s;
    done:
      return s;
    }
    int main(void) { return f(10) == 45 && f(20) == -105 && f(0) == 0; }`;
  // the lowering (the optimizer inlines f into main, and f goes)
  const r = c(src, { check: true, optimize: false });
  const f = r.program.ir.fn('f');
  assert.equal(f.values('switch').length, 0, 'no dispatch');
  // the label `again` is the loop's header: a block with parameters for i and s, entered from the entry and from the
  // back edge
  const again = (f.blocks as any[]).find(b => b.name.startsWith('L_again'));
  assert.ok(again && again.params.length === 2 && again.preds.length === 2, String(f));
  assert.equal(run(r.program).code, 1);
});

test('-fwrapv-pointer: pointer arithmetic wraps, so stepping past the end of an array is no UBError', () => {
  // CoreMark's core_bench_state: `p+=step` until `p >= memblock+blksize` steps past the end of the block (C11 6.5.6p8)
  const src = `static unsigned char block[100];
    int main(void) {
      unsigned char *p = block;
      int n = 0;
      while (p < block + sizeof block) { *p ^= 1; n++; p += 33; }
      return n == 4 && block[99] == 1 ? 0 : 1;
    }`;
  const strict = c(src, { check: true });
  assert.ok(strict.program.ir.fn('main').values('ptr.add').some(v => v.attrs.inbounds));
  assert.throws(() => run(strict.program), (e: Error) => e.name === 'UBError' && /poison/.test(e.message));
  const wraps = c(src, { check: true, wrapvPointer: true });
  assert.ok(wraps.program.ir.fn('main').values('ptr.add').every(v => !v.attrs.inbounds));
  assert.equal(run(wraps.program).code, 0);
});

test('a variable declared without an initializer starts anew at its declaration: it is not carried around the loop', () => {
  // Lua's arithmetic macros declare `lua_Number n1;` in the interpreter loop and assign it on one path only (as x
  // here). Without a definition at the declaration, the read found the previous iteration's x: x became a parameter
  // of the loop's head, and luaV_execute's head had 59 values live in parameters, against clang's 4
  const src = `double f(int n, const int *k, const double *d) {
      double s = 0;
      for (int i = 0; i < n; i++) {
        double x;
        if (k[i] ? (x = d[i], 1) : 0) s += x;
      }
      return s;
    }
    int main(void) { int k[4] = { 1, 0, 1, 1 }; double d[4] = { 1, 2, 4, 8 }; return f(4, k, d) == 13; }`;
  const r = c(src, { check: true, optimize: false });
  const f = r.program.ir.fn('f') as any;
  const order = new Map((f.blocks as any[]).map((b, i) => [b, i]));
  const heads = (f.blocks as any[]).filter(h => (h.preds as any[]).some(p => order.get(p)! >= order.get(h)!));
  assert.ok(heads.length > 0, String(f));
  // i and s; not x
  for (const h of heads) assert.ok(h.params.length <= 2, String(f));
  assert.equal(run(r.program).code, 1);
});

test('a dense switch is one mid switch (a jump table), also in a function with goto', () => {
  // `goto` used to put vm() in the basic-block scheme; its switch dispatches 8 opcodes (as sqlite3VdbeExec and
  // luaV_execute do), and the case `9` range and the default are targets too
  const src = `static int vm(const unsigned char *code) {
      int acc = 0, pc = 0;
    next:
      switch (code[pc++]) {
      case 0: return acc;
      case 1: acc += 1; break;
      case 2: acc *= 2; break;
      case 3: acc -= 3; goto next;
      case 4: acc ^= 4; break;
      case 5: acc = -acc; break;
      case 6 ... 8: acc += code[pc - 1]; break;
      case 10: pc = 0; return acc + 1000;
      default: return -1;
      }
      goto next;
    }
    int main(void) {
      static const unsigned char p[] = {1, 1, 2, 3, 4, 7, 5, 8, 0};
      static const unsigned char q[] = {1, 9};
      static const unsigned char r[] = {2, 1, 6, 10};
      return vm(p) == -4 && vm(q) == -1 && vm(r) == 1007 ? 0 : 1; /* gcc: -4 -1 1007 */
    }`;
  const r = c(src, { check: true, optimize: false });
  const f = r.program.ir.fn('vm');
  const switches = f.values('switch');
  assert.equal(switches.length, 1);
  assert.deepEqual(switches[0].attrs.cases, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 'the switch is a table over 0..10');
  assert.ok(!f.values().some((v: any) => v.kind === 'i32.eq'), 'no compare per case');
  assert.equal(run(r.program).code, 0);
});

test('volatile and restrict stay on types; a volatile local lives in the frame, each access a load or a store', () => {
  const src = `int f(int *restrict p) { volatile int i = 0; i++; return i + *p; }
    int main(void) { int x = 4; return f(&x); }`;
  const r = c(src, { optimize: false });
  const f = r.program.ir.fn('f');
  // i++ reads i once, `return i` reads it again, and *p
  assert.equal(f.values('i32.load').length, 3);
  assert.equal(f.values('i32.store').length, 2);
  assert.equal(run(r.program).code, 5);
  // optimized (f inlined into main): every access to i stays
  const o = c(src).program;
  const vol = (k: string) => (o.ir.fn('main') as any).values(k).filter((v: any) => v.attrs.volatile).length;
  assert.deepEqual([vol('i32.load'), vol('i32.store')], [2, 2]);
  assert.equal(run(o).code, 5);
  const fn = r.unit.funcs.find(g => g.sym.name === 'f')!;
  const p = fn.params[0].type;
  assert.ok(p.k === 'ptr' && p.restrict && !p.to.volatile);
  assert.ok(fn.locals.find(s => s.name === 'i')!.type.volatile);
  // qualifiers do not change compatibility (as before they were kept)
  c('int g(volatile int *p); int g(int *p) { return *p; } int main(void) { int x = 0; return g(&x); }');
});

test('C strategy keeps specialization, dead-function removal and root placement on their own boundaries', () => {
  const visits: string[] = [];
  const midPlanChoice = mid.standard.derive('audit');
  midPlanChoice.steps().get('module/inline').disable();
  midPlanChoice.steps().get('function/licm').before(tk.pass('audit').run(fn => { visits.push(fn.name); }));
  const src = 'static int inc(int x) { return x + 1; } int main(void) { return inc(41); }';
  const steps: string[] = [];
  const r = tk.instrument({ after(e) { if (e.kind === 'module') steps.push(e.name); } },
    () => c(src, { check: true, gcRoots: true, midPlan: midPlanChoice }));
  assert.deepEqual(steps.filter(n => ['specialize', 'inline', 'dead', 'gcroots'].includes(n)), ['specialize', 'dead', 'gcroots']);
  assert.ok(visits.length >= 2);
  assert.equal(run(r.program).code, 42);
});
