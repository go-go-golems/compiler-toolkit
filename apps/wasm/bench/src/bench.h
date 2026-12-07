/* bench.h: what every benchmark shares. Freestanding: no libc, no system headers.
 *
 * Each benchmark is one translation unit that includes this header and defines exactly one external function,
 * `bench_run`, which takes a work count `n` and returns a checksum. Everything else in a benchmark is `static`, so
 * that the native shared object calls its own functions directly (not through the PLT) and exports one symbol, as the
 * wasm module does.
 *
 * The same source is compiled three ways (see ../build.ts): to wasm32, to a native x86-64 shared object, and to a
 * native shared object without auto-vectorization. */
#ifndef BENCH_H
#define BENCH_H

typedef unsigned char uint8_t;
typedef unsigned short uint16_t;
typedef unsigned int uint32_t;
typedef unsigned long long uint64_t;
typedef signed char int8_t;
typedef int int32_t;
typedef long long int64_t;
typedef __SIZE_TYPE__ size_t;
typedef __UINTPTR_TYPE__ uintptr_t;

_Static_assert(sizeof(uint32_t) == 4, "uint32_t");
_Static_assert(sizeof(uint64_t) == 8, "uint64_t");

/* The exported entry point. Default visibility on the native build; on wasm, the linker exports it by name
 * (--export=bench_run). */
#define BENCH_EXPORT __attribute__((visibility("default")))

/* The compiler may turn loops and aggregate copies into calls to memcpy, memmove and memset. There is no libc, so the
 * benchmark provides them. They are hidden on the native build, so the shared object's own calls bind to these
 * definitions (not to glibc's vectorized ones) and both builds run the same code. LLVM does not turn the loop of a
 * function named memcpy or memset into a call to itself. They are not marked `used`, so the wasm linker keeps them
 * only where something calls them. GCC does (its loop distribution turns them into calls of themselves), so with GCC
 * these three are compiled without it. */
#if defined(__GNUC__) && !defined(__clang__)
#define BENCH_MEM __attribute__((visibility("hidden"), optimize("no-tree-loop-distribute-patterns")))
#else
#define BENCH_MEM __attribute__((visibility("hidden")))
#endif

BENCH_MEM void *memcpy(void *dst, const void *src, size_t len) {
  uint8_t *d = (uint8_t *)dst;
  const uint8_t *s = (const uint8_t *)src;
  for (size_t i = 0; i < len; i++) d[i] = s[i];
  return dst;
}

BENCH_MEM void *memmove(void *dst, const void *src, size_t len) {
  uint8_t *d = (uint8_t *)dst;
  const uint8_t *s = (const uint8_t *)src;
  if (d < s)
    for (size_t i = 0; i < len; i++) d[i] = s[i];
  else
    for (size_t i = len; i > 0; i--) d[i - 1] = s[i - 1];
  return dst;
}

BENCH_MEM void *memset(void *dst, int c, size_t len) {
  uint8_t *d = (uint8_t *)dst;
  for (size_t i = 0; i < len; i++) d[i] = (uint8_t)c;
  return dst;
}

/* f64 square root as one instruction on both targets (wasm f64.sqrt; x86-64 sqrtsd, given -fno-math-errno). */
static inline double bench_sqrt(double x) { return __builtin_sqrt(x); }

/* Folds a double's bit pattern into a 32-bit checksum. Exact: the benchmarks' floating-point results are
 * deterministic (no fast-math, no FMA contraction on either target), so every engine must produce the same bits. */
static inline uint32_t fold_f64(double x) {
  union {
    double d;
    uint64_t u;
  } v;
  v.d = x;
  return (uint32_t)v.u ^ (uint32_t)(v.u >> 32);
}

/* A 32-bit mixing step for checksums (the multiplier is Knuth's 2654435761). */
static inline uint32_t mix32(uint32_t h, uint32_t x) {
  h ^= x;
  h *= 2654435761u;
  return h ^ (h >> 16);
}

/* A small deterministic generator for filling inputs (Marsaglia's xorshift32). */
static inline uint32_t xorshift32(uint32_t *state) {
  uint32_t x = *state;
  x ^= x << 13;
  x ^= x >> 17;
  x ^= x << 5;
  *state = x;
  return x;
}

/* Known-answer tests, compiled only into the self-test build (-DBENCH_SELFTEST; see ../build.ts). A benchmark that
 * has one defines `bench_selftest`, which returns the number of failed checks. The measured builds do not contain
 * them. */
#ifdef BENCH_SELFTEST
#define SELFTEST_EXPORT BENCH_EXPORT
#define EXPECT(failures, cond) ((failures) += (cond) ? 0 : 1)
#endif

#endif
