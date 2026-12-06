/* xorshift64: i64 shifts, xors, multiply and add in a serial chain. Vigna's xorshift64* generator ("An experimental
 * exploration of Marsaglia's xorshift generators, scrambled", 2016; the reference code is in the public domain):
 * shifts 12, 25, 27 and the multiplier 0x2545F4914F6CDD1D. The result is the 64-bit sum of the outputs. */
#include "bench.h"

/* n: the number of generator steps. Returns 64 bits: i64 is the point of this benchmark. */
BENCH_EXPORT uint64_t bench_run(uint32_t n) {
  uint64_t x = 0x9E3779B97F4A7C15ull ^ n, acc = 0;
  for (uint32_t i = 0; i < n; i++) {
    x ^= x >> 12;
    x ^= x << 25;
    x ^= x >> 27;
    acc += x * 0x2545F4914F6CDD1Dull;
    acc ^= acc >> 29;
  }
  return acc;
}
