// int.c — RV32IM and the code gcc makes for integers: division edge cases, shifts, 64-bit arithmetic (libgcc's
// __divdi3 and friends), a jump table, recursion, a sieve, sorting, struct copies.
#include "rt.h"
static volatile int32_t E[] = { 0, 1, -1, 2, -2, 7, -7, 0x7fffffff, (int32_t)0x80000000, 12345, -98765, 0x10000 };
#define NE (sizeof E / sizeof E[0])
static int fib(int n) { return n < 2 ? n : fib(n - 1) + fib(n - 2); }
static int classify(int k) {
  switch (k) {
    case 0: return 11; case 1: return 23; case 2: return 37; case 3: return 41; case 4: return 59;
    case 5: return 61; case 6: return 79; case 7: return 83; default: return -1;
  }
}
struct S { int32_t a[5]; uint8_t b; int16_t c; };
static struct S mk(int k) { struct S s; for (int i = 0; i < 5; i++) s.a[i] = k * i; s.b = (uint8_t)k; s.c = (int16_t)-k; return s; }
static uint8_t sieve[3000];
static int32_t arr[200];
int main(void) {
  for (unsigned i = 0; i < NE; i++)
    for (unsigned j = 0; j < NE; j++) {
      int32_t a = E[i], b = E[j];
      emit((uint32_t)(a * b));
      if (b != 0 && !(a == (int32_t)0x80000000 && b == -1)) { emit((uint32_t)(a / b)); emit((uint32_t)(a % b)); }
      if (b != 0) { emit((uint32_t)a / (uint32_t)b); emit((uint32_t)a % (uint32_t)b); }
      emit((uint32_t)(((int64_t)a * b) >> 32));
      emit((uint32_t)(((uint64_t)(uint32_t)a * (uint32_t)b) >> 32));
      emit((uint32_t)(((int64_t)a * (uint32_t)b) >> 32));
      emit((uint32_t)(a << (b & 31))); emit((uint32_t)(a >> (b & 31))); emit((uint32_t)a >> (b & 31));
      emit(a < b); emit((uint32_t)a < (uint32_t)b);
    }
  for (int k = 0; k < 40; k++) {
    uint64_t x = ((uint64_t)rnd() << 32) | rnd(), y = ((uint64_t)rnd() << 32) | (rnd() | 1);
    int64_t sx = (int64_t)x, sy = (int64_t)(y >> (k & 31));
    emit64(x * y); emit64(x / y); emit64(x % y); emit64(x >> (k + 3)); emit64(x << (k + 1));
    if (sy) { emit64((uint64_t)(sx / sy)); emit64((uint64_t)(sx % sy)); }
    emit((uint32_t)__builtin_clz((uint32_t)x | 1)); emit((uint32_t)__builtin_ctz((uint32_t)y)); emit((uint32_t)__builtin_popcount((uint32_t)x));
  }
  emit((uint32_t)fib(20));
  for (int k = -2; k < 11; k++) emit((uint32_t)classify(k + (int)(rnd() & 0) ));
  for (int k = 0; k < 6; k++) { struct S s = mk(k + 3), t = s; t.a[2] += t.c; emit((uint32_t)(t.a[2] + t.a[4] + t.b + s.c)); }
  int primes = 0;
  for (int i = 2; i < 3000; i++) if (!sieve[i]) { primes++; for (int j = 2 * i; j < 3000; j += i) sieve[j] = 1; }
  emit((uint32_t)primes);
  for (int i = 0; i < 200; i++) arr[i] = (int32_t)rnd();
  for (int i = 1; i < 200; i++) { int32_t v = arr[i]; int j = i - 1; while (j >= 0 && arr[j] > v) { arr[j + 1] = arr[j]; j--; } arr[j + 1] = v; }
  uint32_t h = 0;
  for (int i = 0; i < 200; i++) h = h * 31 + (uint32_t)arr[i];
  emit(h);
  return 0;
}
