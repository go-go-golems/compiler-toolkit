/* sieve: memory traffic. The sieve of Eratosthenes over 8 MiB of byte flags: larger than the L2 cache, within L3.
 * Strided byte stores in the inner loop, then a sequential count. */
#include "bench.h"

#ifndef SIEVE_SIZE /* -DSIEVE_SIZE=... picks another size */
#define SIEVE_SIZE (1u << 23)
#endif

static uint8_t flags[SIEVE_SIZE];

static uint32_t sieve(uint32_t limit) {
  for (uint32_t i = 0; i < limit; i++) flags[i] = 1;
  flags[0] = flags[1] = 0;
  for (uint32_t i = 2; (uint64_t)i * i < limit; i++)
    if (flags[i])
      for (uint32_t j = i * i; j < limit; j += i) flags[j] = 0;
  uint32_t count = 0;
  for (uint32_t i = 0; i < limit; i++) count += flags[i];
  return count;
}

/* n: the number of sieves (each over slightly fewer than 8 Mi flags). */
BENCH_EXPORT uint32_t bench_run(uint32_t n) {
  uint32_t h = 0;
  for (uint32_t r = 0; r < n; r++) h = mix32(h, sieve(SIEVE_SIZE - (r & 255)));
  return h;
}

#ifdef BENCH_SELFTEST
SELFTEST_EXPORT uint32_t bench_selftest(void) {
  uint32_t f = 0;
  EXPECT(f, sieve(100) == 25);         /* primes below 100 */
  EXPECT(f, sieve(1000000) == 78498);  /* primes below 10^6 */
  return f;
}
#endif
