/* quicksort: data-dependent branches and memory. Sorts 256 Ki pseudo-random u32 (1 MiB) with a quicksort: median of
 * three, Hoare partition, insertion sort below 16 elements, recursion on the smaller part and a loop on the larger. */
#include "bench.h"

#ifndef LEN /* -DLEN=... picks another length (CTK-007: 32 Ki elements fit the P4's L2) */
#define LEN (1u << 18)
#endif

static uint32_t a[LEN];

static void insertion_sort(uint32_t *v, int32_t lo, int32_t hi) {
  for (int32_t i = lo + 1; i <= hi; i++) {
    uint32_t x = v[i];
    int32_t j = i - 1;
    while (j >= lo && v[j] > x) {
      v[j + 1] = v[j];
      j--;
    }
    v[j + 1] = x;
  }
}

static void quicksort(uint32_t *v, int32_t lo, int32_t hi) {
  while (hi - lo >= 16) {
    int32_t mid = lo + (hi - lo) / 2;
    uint32_t x = v[lo], y = v[mid], z = v[hi];
    uint32_t pivot = x < y ? (y < z ? y : (x < z ? z : x)) : (x < z ? x : (y < z ? z : y));
    int32_t i = lo - 1, j = hi + 1;
    for (;;) {
      do i++; while (v[i] < pivot);
      do j--; while (v[j] > pivot);
      if (i >= j) break;
      uint32_t t = v[i];
      v[i] = v[j];
      v[j] = t;
    }
    if (j - lo < hi - j) {
      quicksort(v, lo, j);
      lo = j + 1;
    } else {
      quicksort(v, j + 1, hi);
      hi = j;
    }
  }
  insertion_sort(v, lo, hi);
}

/* n: the number of arrays sorted (each filled from a different seed). */
BENCH_EXPORT uint32_t bench_run(uint32_t n) {
  uint32_t h = 0;
  for (uint32_t r = 0; r < n; r++) {
    uint32_t seed = 0x6d2b79f5u + r * 0x9e3779b9u;
    if (seed == 0) seed = 1;
    for (uint32_t i = 0; i < LEN; i++) a[i] = xorshift32(&seed);
    quicksort(a, 0, LEN - 1);
    uint32_t unsorted = 0;
    for (uint32_t i = 1; i < LEN; i++) unsorted += a[i - 1] > a[i];
    h = mix32(h, unsorted);
    for (uint32_t i = 0; i < LEN; i += 4099) h = mix32(h, a[i]);
  }
  return h;
}

#ifdef BENCH_SELFTEST
SELFTEST_EXPORT uint32_t bench_selftest(void) {
  uint32_t f = 0;
  /* Random input, input with many duplicates, sorted and reversed input. */
  for (uint32_t kind = 0; kind < 4; kind++) {
    uint32_t seed = 12345, sum = 0, sorted_sum = 0;
    for (uint32_t i = 0; i < LEN; i++) {
      uint32_t x = xorshift32(&seed);
      a[i] = kind == 0 ? x : kind == 1 ? x % 7 : kind == 2 ? i : LEN - i;
      sum += a[i];
    }
    quicksort(a, 0, LEN - 1);
    uint32_t unsorted = 0;
    for (uint32_t i = 0; i < LEN; i++) {
      sorted_sum += a[i];
      if (i > 0) unsorted += a[i - 1] > a[i];
    }
    EXPECT(f, unsorted == 0 && sum == sorted_sum);
  }
  return f;
}
#endif
