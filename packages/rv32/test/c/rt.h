// rt.h — what the test programs share: emit() records a 32-bit value (an ecall with a7 = 1 on RV32, a line on stdout
// on the host), and memcpy/memset for -nostdlib (gcc may call them for struct copies and zeroing).
#include <stdint.h>
#ifdef __riscv
static inline void emit(uint32_t v) {
  register uint32_t a0 __asm__("a0") = v;
  register uint32_t a7 __asm__("a7") = 1;
  __asm__ volatile("ecall" : : "r"(a0), "r"(a7) : "memory");
}
void *memcpy(void *d, const void *s, unsigned n) {
  char *p = d; const char *q = s;
  while (n--) *p++ = *q++;
  return d;
}
void *memset(void *d, int c, unsigned n) {
  char *p = d;
  while (n--) *p++ = (char)c;
  return d;
}
#else
#include <stdio.h>
static void emit(uint32_t v) { printf("%u\n", v); }
#endif
static void emit64(uint64_t v) { emit((uint32_t)v); emit((uint32_t)(v >> 32)); }
// bit patterns, NaNs canonical: x86 makes the negative default NaN where RISC-V and libgcc make the positive one;
// the NaNs themselves are tested directly (test/f32.test.ts, test/softfloat.test.ts)
static uint32_t fbits(float f) { union { float f; uint32_t u; } x = { f }; return f != f ? 0x7fc00000u : x.u; }
static uint64_t dbits(double d) { union { double d; uint64_t u; } x = { d }; return d != d ? 0x7ff8000000000000ull : x.u; }
// a volatile source of values the compiler cannot fold
static volatile uint32_t seed_ = 0x2545f491;
static uint32_t rnd(void) { uint32_t s = seed_; s ^= s << 13; s ^= s >> 17; s ^= s << 5; seed_ = s; return s; }
