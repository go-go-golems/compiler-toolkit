/* fannkuch: small-array permutation. For every permutation of 0..8, count the prefix reversals ("pancake flips") until
 * 0 comes first; report the maximum and an alternating checksum. Short loops over 9-element arrays: loads, stores,
 * branches and loop overhead.
 *
 * The problem is the fannkuch-redux program of the Computer Language Benchmarks Game
 * (https://benchmarksgame-team.pages.debian.net/benchmarksgame/, revised BSD license), originally from Anderson and
 * Rettig's "Performing Lisp Analysis of the FANNKUCH Benchmark" (1994); this is an independent C version of the
 * counting-permutation algorithm. Known results: size 7 -> checksum 228, max flips 16; size 9 -> 8629, 30;
 * size 10 -> 73196, 38. */
#include "bench.h"

#define SIZE 10     /* the arrays' size: the largest size the self-test runs */
#define BENCH_SIZE 9 /* the size bench_run runs: 362,880 permutations */

static int32_t perm1[SIZE], perm[SIZE], count[SIZE];

static int32_t fannkuch(int32_t n, int32_t *max_flips_out) {
  int32_t max_flips = 0, checksum = 0, perm_count = 0, r = n;
  for (int32_t i = 0; i < n; i++) perm1[i] = i;
  for (;;) {
    while (r != 1) {
      count[r - 1] = r;
      r--;
    }
    for (int32_t i = 0; i < n; i++) perm[i] = perm1[i];
    int32_t flips = 0, k;
    while ((k = perm[0]) != 0) {
      for (int32_t i = 0, j = k; i < j; i++, j--) {
        int32_t t = perm[i];
        perm[i] = perm[j];
        perm[j] = t;
      }
      flips++;
    }
    if (flips > max_flips) max_flips = flips;
    checksum += (perm_count & 1) == 0 ? flips : -flips;
    /* The next permutation, in the order of the counting algorithm. */
    for (;;) {
      if (r == n) {
        *max_flips_out = max_flips;
        return checksum;
      }
      int32_t perm0 = perm1[0];
      for (int32_t i = 0; i < r; i++) perm1[i] = perm1[i + 1];
      perm1[r] = perm0;
      count[r]--;
      if (count[r] > 0) break;
      r++;
    }
    perm_count++;
  }
}

/* n: the number of complete fannkuch(9) runs. */
BENCH_EXPORT uint32_t bench_run(uint32_t n) {
  uint32_t h = 0;
  for (uint32_t r = 0; r < n; r++) {
    int32_t max_flips;
    int32_t checksum = fannkuch(BENCH_SIZE, &max_flips);
    h = mix32(mix32(h, (uint32_t)checksum), (uint32_t)max_flips);
  }
  return h;
}

#ifdef BENCH_SELFTEST
SELFTEST_EXPORT uint32_t bench_selftest(void) {
  uint32_t f = 0;
  int32_t max_flips;
  EXPECT(f, fannkuch(7, &max_flips) == 228 && max_flips == 16);
  EXPECT(f, fannkuch(9, &max_flips) == 8629 && max_flips == 30);
  EXPECT(f, fannkuch(10, &max_flips) == 73196 && max_flips == 38);
  return f;
}
#endif
