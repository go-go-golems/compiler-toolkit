/* matmul: f64 arithmetic and memory. C = A * B for 256x256 doubles (512 KiB each), in i-k-j order, so the inner loop
 * streams a row of B and a row of C. The accumulation order of each C element is fixed (over k), so every engine,
 * vectorized or not, computes the same bits. */
#include "bench.h"

#ifndef N /* -DN=... picks another size (CTK-007: the P4's L2-sized N = 96); r & (N - 1) below stays in range for any N */
#define N 256
#endif

static double A[N][N], B[N][N], C[N][N];

static void init(void) {
  for (uint32_t i = 0; i < N; i++)
    for (uint32_t j = 0; j < N; j++) {
      A[i][j] = (double)((i * N + j) % 17) * 0.125 - 1.0;
      B[i][j] = (double)((i + 2 * j) % 13) * 0.25 - 1.5;
    }
}

static void matmul(void) {
  for (uint32_t i = 0; i < N; i++) {
    for (uint32_t j = 0; j < N; j++) C[i][j] = 0.0;
    for (uint32_t k = 0; k < N; k++) {
      double a = A[i][k];
      for (uint32_t j = 0; j < N; j++) C[i][j] += a * B[k][j];
    }
  }
}

/* n: the number of matrix products. Each product is followed by a change to one element of B. */
BENCH_EXPORT uint32_t bench_run(uint32_t n) {
  init();
  uint32_t h = 0;
  for (uint32_t r = 0; r < n; r++) {
    matmul();
    h = mix32(h, fold_f64(C[r & (N - 1)][(r * 3) & (N - 1)]));
    B[r & (N - 1)][(r * 7) & (N - 1)] += 1.0;
  }
  double sum = 0.0;
  for (uint32_t i = 0; i < N; i++)
    for (uint32_t j = 0; j < N; j++) sum += C[i][j];
  return mix32(h, fold_f64(sum));
}

#ifdef BENCH_SELFTEST
SELFTEST_EXPORT uint32_t bench_selftest(void) {
  uint32_t f = 0;
  init();
  matmul();
  /* One element against a direct dot product (the operands are exact multiples of 1/8 and 1/4, so is the sum). */
  double d = 0.0;
  for (uint32_t k = 0; k < N; k++) d += A[5][k] * B[k][9];
  EXPECT(f, C[5][9] == d);
  return f;
}
#endif
