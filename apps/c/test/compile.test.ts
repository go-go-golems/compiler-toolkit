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
import { moduleText } from '../src/wat.ts';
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

test("packed bit-fields across a boundary of their type sit in an unaligned unit, wider than the type where needed (as GCC); only a field over more than 8 bytes is refused", () => {
  // b at bits 28..39: a 4-byte unit at byte 1 (bits 8..39) holds it; a 1-byte field across a byte: a unit at byte 0 can't
  const r1 = c(`struct __attribute__((packed)) S { unsigned a : 28; unsigned b : 12; } s;
    int main(void) { s.a = 0xabcdef1; s.b = 0x9a5; s.b += 1; s.a ^= 1;
      return sizeof(struct S) == 5 && s.a == 0xabcdef0 && s.b == 0x9a6 ? 7 : 99; }`);
  assert.equal(run(r1.bytes).code, 7);
  const r0 = c(`struct __attribute__((packed)) T { unsigned char a : 4; unsigned char b : 6; } t;
    int main(void) { t.a = 0xf; t.b = 0x2a; t.b += 0x11; return sizeof(struct T) == 2 && t.a == 0xf && t.b == 0x3b ? 7 : 99; }`);
  assert.equal(run(r0.bytes).code, 7);
  // an unsigned (4-byte) 16-bit field at bit 4 spans bytes 0..2; the 4-byte unit that would end at its last byte starts
  // before the struct, so it starts at byte 0; as an unsigned short (2-byte unit) it cannot fit at any byte and is refused
  const r2 = c(`struct __attribute__((packed)) U { unsigned char x : 4; unsigned y : 16; unsigned char z : 4; } u = { 5, 0xbeef, 3 };
    int main(void) { u.y ^= 0x0101;
      return sizeof(struct U) == 3 && u.x == 5 && u.y == 0xbfee && u.z == 3 ? 7 : 99; }`);
  assert.equal(run(r2.bytes).code, 7);
  // wider units than the type, as GCC: an unsigned short over 3 bytes (a 4-byte unit), an unsigned over 5 (8 bytes)
  const r3 = c(`struct __attribute__((packed)) V { unsigned char x : 4; unsigned short y : 16; unsigned w : 30; unsigned q : 30; } v = { 1, 0xfedc, 0x2aaaaaaa, 7 };
    int main(void) { v.y += 0x11; v.w ^= 0x3fffffff; v.q = v.q * 3 + v.y;
      return sizeof(struct V) == 10 && v.x == 1 && v.y == 0xfeed && v.w == 0x15555555 && v.q == 0xfeed + 21 ? 7 : 99; }`);
  assert.equal(run(r3.bytes).code, 7);
  assert.throws(() => c(`struct __attribute__((packed)) X { unsigned long long a : 4, b : 62; } x;`), /bit-field 'b' spans more than 8 bytes in a packed struct: not supported/);
  // c in byte 0, a in bits 8..27 and b in bits 28..31 of the same 4-byte unit, which also holds c
  const r = c(`struct __attribute__((packed)) P { char c; unsigned a : 20; unsigned b : 4; } p;
    int main(void) { p.c = 1; p.a = 0xabcde; p.b = 0xd;
      return sizeof(struct P) == 4 && p.a == 0xabcde && p.b == 0xd && p.c == 1 ? 7 : 99; }`);
  assert.equal(run(r.bytes).code, 7);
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

test("the basic-block scheme's dispatch enters only the entry and the targets of backward jumps", () => {
  // `again` is the only target of a backward jump; `big`, `done` and the blocks of the ifs are reached by falling
  // through or by forward branches. A br_table over every block made every block a successor of the loop's head for
  // the engines (SQLite's sqlite3VdbeExec: 1602 entries, an interference graph too large for apps/wasm's allocator).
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
  for (const opt of [0, 1]) {
    const r = c(src, { opt });
    const f = r.funcs.find(f => f.name === 'f')!;
    const tables = f.body.filter(i => i.op === 'br_table');
    assert.equal(tables.length, 1, `-O${opt}: one dispatch`);
    assert.equal(tables[0].labels!.length, 2, `-O${opt}: the dispatch lists block 0 and \`again\`, not every block`);
    assert.equal(run(r.bytes).code, 1, `-O${opt}`);
  }
  // with --goto-all, a function without any goto has a dispatch of one entry
  const plain = c('int g(int x) { if (x > 2) x = x * 3; else x = -x; return x; } int main(void) { return g(3) + g(-4); }', { gotoAll: true });
  const g = plain.funcs.find(f => f.name === 'g')!;
  assert.ok(g.body.filter(i => i.op === 'br_table').every(t => t.labels!.length === 1));
  assert.equal(run(plain.bytes).code, 13);
});

test('a dense switch in the basic-block scheme is one br_table when its targets follow it', () => {
  // `goto` puts vm() in the basic-block scheme; its switch dispatches 8 opcodes (as sqlite3VdbeExec and luaV_execute
  // do), and the case `9` range and the default are targets too. Before, each case was a compare and a br_if.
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
  for (const opt of [0, 1]) {
    const r = c(src, { opt });
    const f = r.funcs.find(f => f.name === 'vm')!;
    const tables = f.body.filter(i => i.op === 'br_table');
    assert.ok(tables.some(t => t.labels!.length === 11), `-O${opt}: the switch is a br_table over 0..10`);
    assert.ok(!f.body.some(i => i.op === 'i32.eq'), `-O${opt}: no compare per case`);
    assert.equal(run(r.bytes).code, 0, `-O${opt}`);
  }
});

test('inlineCopy (CTK-014 prototype): small constant-size copies become loads and stores, with memmove semantics', () => {
  const src = `
    typedef struct { unsigned char a, b, c, d; } ins;
    typedef struct { int x; short y; char z; } odd;            /* 8 bytes with padding */
    typedef union { double d; long long i; } val;
    void *memmove(void *, const void *, unsigned long);
    void *memcpy(void *, const void *, unsigned long);
    static ins prog[3] = {{1, 2, 3, 4}, {5, 6, 7, 8}, {9, 10, 11, 12}};
    static odd pick(odd o) { o.y += 1; return o; }
    int main(void) {
      int s = 0;
      for (int k = 0; k < 3; k++) { ins i = prog[k]; s = s * 7 + i.a + i.b * 2 + i.c * 3 + i.d * 4; }
      odd o = {100000, -3, 'q'}, p = pick(o);
      val v = {.i = 0x0102030405060708LL}, w; w = v;
      char buf[16] = "abcdefghijklmno";
      memmove(buf + 1, buf, 13);                               /* overlapping, constant size */
      memcpy(buf + 14, "Z", 1);
      return (s + p.x + p.y + p.z + (int)(w.i >> 32) + buf[1] + buf[13] + buf[14]) & 0xff;
    }`;
  const off = c(src, { inlineCopy: 0 }); // explicit: CTK_C_INLINE_COPY in the environment would turn it on
  const want = run(off.bytes).code;
  const r = compile(src, 'copy.c', { inlineCopy: 32 });
  assert.equal(run(r.bytes).code, want);
  assert.ok(moduleText(off.module, off.funcs).includes('memory.copy'), 'without inlineCopy the copies are memory.copy');
  assert.ok(!moduleText(r.module, r.funcs).includes('memory.copy'), 'with inlineCopy no memory.copy is left');
});
