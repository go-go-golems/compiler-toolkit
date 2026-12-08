/* loops.c — loops for the optimizer: watch inline, gvn, licm and sr (strength reduction) change them, and the Wasm
 * and native backends unroll and vectorize them. */
#include <stdio.h>

static int square(int x) { return x * x; }

int sum_squares(const int *a, int n) {
  int s = 0;
  for (int i = 0; i < n; i++) s += square(a[i]);
  return s;
}

void scale(float *out, const float *in, float k, int n) {
  for (int i = 0; i < n; i++) out[i] = in[i] * k + 1.0f;
}

int dot(const short *a, const short *b, int n) {
  int s = 0;
  for (int i = 0; i < n; i++) s += a[i] * b[i];
  return s;
}

int main(void) {
  int a[100];
  float x[64], y[64];
  short p[32], q[32];
  for (int i = 0; i < 100; i++) a[i] = i;
  for (int i = 0; i < 64; i++) x[i] = (float)i / 8;
  for (int i = 0; i < 32; i++) p[i] = (short)i, q[i] = (short)(32 - i);
  scale(y, x, 2.0f, 64);
  printf("sum_squares = %d\n", sum_squares(a, 100));
  printf("scale: y[10] = %g, y[63] = %g\n", y[10], y[63]);
  printf("dot = %d\n", dot(p, q, 32));
  return 0;
}
