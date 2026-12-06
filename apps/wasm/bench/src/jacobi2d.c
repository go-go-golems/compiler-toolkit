/* jacobi2d: a stencil. The five-point Jacobi relaxation on a 512x512 grid of doubles (two grids, 4 MiB together), in
 * the shape of PolyBench/C's jacobi-2d kernel: each time step computes B from A, then A from B, over the interior. */
#include "bench.h"

#ifndef N /* -DN=... picks another grid size (CTK-007: N = 96 fits the P4's L2) */
#define N 512
#endif

static double A[N][N], B[N][N];

/* n: the number of time steps (two sweeps each). */
BENCH_EXPORT uint32_t bench_run(uint32_t n) {
  for (uint32_t i = 0; i < N; i++)
    for (uint32_t j = 0; j < N; j++) {
      A[i][j] = ((double)(i * (j + 2)) + 2.0) / N;
      B[i][j] = ((double)(i * (j + 3)) + 3.0) / N;
    }
  for (uint32_t t = 0; t < n; t++) {
    for (uint32_t i = 1; i < N - 1; i++)
      for (uint32_t j = 1; j < N - 1; j++)
        B[i][j] = 0.2 * (A[i][j] + A[i][j - 1] + A[i][j + 1] + A[i + 1][j] + A[i - 1][j]);
    for (uint32_t i = 1; i < N - 1; i++)
      for (uint32_t j = 1; j < N - 1; j++)
        A[i][j] = 0.2 * (B[i][j] + B[i][j - 1] + B[i][j + 1] + B[i + 1][j] + B[i - 1][j]);
  }
  double sum = 0.0;
  for (uint32_t i = 0; i < N; i++)
    for (uint32_t j = 0; j < N; j++) sum += A[i][j];
  uint32_t h = fold_f64(sum);
  for (uint32_t i = 1; i < N; i += 37) h = mix32(h, fold_f64(A[i][(i * 5) & (N - 1)]));
  return h;
}
