// cache.c — a program for the cycle model's paths (test/cycles.test.ts): code larger than the 16 KiB I-cache, a data
// working set larger than the 256 KiB L2 with dirty lines (write-backs), stores followed by loads of the same word,
// load-use and mul/div dependency chains, indirect calls (jalr), recursion deeper than the 4-entry return stack, a
// switch through a jump table, and data-dependent branches. It emits checksums, so it is also an emulator test.
#include "rt.h"

#define WORDS (96 * 1024) // 384 KiB of .bss
static uint32_t big[WORDS];
static volatile uint32_t cell;

static uint32_t rng = 1;
static uint32_t next(void) { rng ^= rng << 13; rng ^= rng >> 17; rng ^= rng << 5; return rng; }

// 48 functions of straight-line mixing: about 27 KiB of code, called round-robin
#define MIX(k) x = (x ^ (x >> 7)) * (2654435761u + (k)); x += x << 3;
#define MIX8(k) MIX(k) MIX(k + 1) MIX(k + 2) MIX(k + 3) MIX(k + 4) MIX(k + 5) MIX(k + 6) MIX(k + 7)
#define FN(n) __attribute__((noinline)) static uint32_t f##n(uint32_t x) { MIX8(n * 64) MIX8(n * 64 + 8) MIX8(n * 64 + 16) MIX8(n * 64 + 24) return x; }
FN(0) FN(1) FN(2) FN(3) FN(4) FN(5) FN(6) FN(7) FN(8) FN(9) FN(10) FN(11) FN(12) FN(13) FN(14) FN(15)
FN(16) FN(17) FN(18) FN(19) FN(20) FN(21) FN(22) FN(23) FN(24) FN(25) FN(26) FN(27) FN(28) FN(29) FN(30) FN(31)
FN(32) FN(33) FN(34) FN(35) FN(36) FN(37) FN(38) FN(39) FN(40) FN(41) FN(42) FN(43) FN(44) FN(45) FN(46) FN(47)
typedef uint32_t (*fn_t)(uint32_t);
static fn_t const fns[48] = { f0, f1, f2, f3, f4, f5, f6, f7, f8, f9, f10, f11, f12, f13, f14, f15, f16, f17, f18, f19,
  f20, f21, f22, f23, f24, f25, f26, f27, f28, f29, f30, f31, f32, f33, f34, f35, f36, f37, f38, f39, f40, f41, f42,
  f43, f44, f45, f46, f47 };

__attribute__((noinline)) static uint32_t deep(uint32_t n, uint32_t x) { return n ? deep(n - 1, x * 3 + n) + 1 : x; }

__attribute__((noinline)) static uint32_t sw(uint32_t k, uint32_t x) {
  switch (k & 15) {
  case 0: return x + 1; case 1: return x ^ 0x55; case 2: return x * 7; case 3: return x - 9;
  case 4: return x >> 3; case 5: return x << 2; case 6: return ~x; case 7: return x | 0x100;
  case 8: return x & 0xff00ff; case 9: return x + k; case 10: return x * k; case 11: return x ^ k;
  case 12: return x - k; case 13: return x + 77; case 14: return x / 3; default: return x % 1000;
  }
}

int main(void) {
  uint32_t s = seed_;
  // the I-cache: round-robin over the functions, twice
  for (int r = 0; r < 2; r++)
    for (int i = 0; i < 48; i++) s = fns[i](s + i);
  emit(s);
  // the D-cache and L2: strided stores (dirty lines), then reads in another order
  for (uint32_t i = 0; i < WORDS; i += 16) big[i] = i * 2654435761u;
  for (uint32_t i = 8; i < WORDS; i += 16) s += big[i - 8] ^ big[i];
  for (uint32_t i = 0; i < 4096; i++) s += big[next() % WORDS];
  emit(s);
  // a pointer chase through the array (load-use)
  for (uint32_t i = 0; i < 4096; i++) big[i] = (i * 1103515245u + 12345u) % 4096;
  uint32_t p = 0;
  for (int i = 0; i < 2000; i++) p = big[p];
  emit(p);
  // stores followed by loads of the same word
  for (uint32_t i = 0; i < 500; i++) { cell = i + s; s += cell; }
  emit(s);
  // mul/div chains
  uint32_t a = s | 1, b = 7;
  for (int i = 0; i < 300; i++) { a = a * 2654435761u; b = (a / (b | 1)) + (b % 13); a = a / (b | 3); }
  emit(a); emit(b);
  // recursion deeper than the return stack
  for (uint32_t i = 0; i < 40; i++) s += deep(i & 15, s);
  emit(s);
  // a jump table and data-dependent branches
  for (uint32_t i = 0; i < 2000; i++) {
    uint32_t r = next();
    s = sw(r, s);
    if (r & 0x40) s += r; else s ^= r >> 3;
  }
  emit(s);
  return 0;
}
