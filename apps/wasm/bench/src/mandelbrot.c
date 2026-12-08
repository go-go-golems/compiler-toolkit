/* mandelbrot: f64 arithmetic in a loop with a data-dependent exit. 256x256 points of the plane, up to 64 iterations
 * each; the checksum is the total number of iterations. Each image is shifted a little from the previous one. */
#include "bench.h"

#ifndef W /* -DW=... picks another image size (CTK-007: 64 on the P4, where f64 is soft-float) */
#define W 256
#endif
#define MAX_ITER 64

static uint32_t image(uint32_t r) {
  double shift = (double)(r & 63) * (1.0 / 4096.0);
  uint32_t total = 0;
  for (uint32_t y = 0; y < W; y++) {
    double ci = 2.0 * (double)y / W - 1.0 + shift;
    for (uint32_t x = 0; x < W; x++) {
      double cr = 2.0 * (double)x / W - 1.5 - shift;
      double zr = 0.0, zi = 0.0;
      uint32_t i = 0;
      while (i < MAX_ITER) {
        double zr2 = zr * zr, zi2 = zi * zi;
        if (zr2 + zi2 > 4.0) break;
        zi = 2.0 * zr * zi + ci;
        zr = zr2 - zi2 + cr;
        i++;
      }
      total += i;
    }
  }
  return total;
}

/* n: the number of images. */
BENCH_EXPORT uint32_t bench_run(uint32_t n) {
  uint32_t h = 0;
  for (uint32_t r = 0; r < n; r++) h = mix32(h, image(r));
  return h;
}
