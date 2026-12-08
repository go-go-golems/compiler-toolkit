/* passes.c — shapes that CTK-008 C3's tree passes rewrote (removed in CTK-015 phase 3; mid's optimizer meets the same
 * shapes): accumulator recursion, loop-invariant addresses, shared address arithmetic and loads between stores, and
 * pointers walked in place of indexed addresses, each with an edge where a wrong rewrite would show: an index read
 * after its loop, negative steps, 2- and 8-byte elements, a store between two loads of one address, and recursion
 * through a sum with a constant after the call. */
#include "io.h"

static unsigned fib(unsigned k) { return k < 2 ? k : fib(k - 1) + fib(k - 2); }
static int tri(int n) { return n == 0 ? 0 : n + tri(n - 1); }
static long long tri64(long long n) { return n <= 0 ? 7 : tri64(n - 2) + n + 1; }

static unsigned v[64];
static short h[40];
static double d[24];
static int grid[8][96];

/* quicksort's partition: the scans walk pointers, the swap reads them */
static int partition(unsigned *a, int lo, int hi) {
  unsigned pivot = a[(lo + hi) / 2];
  int i = lo - 1, j = hi + 1;
  for (;;) {
    do i++; while (a[i] < pivot);
    do j--; while (a[j] > pivot);
    if (i >= j) return j;
    unsigned t = a[i];
    a[i] = a[j];
    a[j] = t;
  }
}
static void sort(unsigned *a, int lo, int hi) {
  if (lo >= hi) return;
  int p = partition(a, lo, hi);
  sort(a, lo, p);
  sort(a, p + 1, hi);
}

/* an index read after its loop, and a scan with a negative step over shorts */
static int find_last_below(const short *s, int n, short limit) {
  int i = n;
  do i--; while (s[i] >= limit);
  return i;
}
static int skip(const double *x, int i, double limit) {
  do i += 3; while (x[i] < limit);
  return i;
}

/* a store between two loads of one address: the second load must see the store */
static unsigned reload(unsigned *a, int i) {
  unsigned x = a[i];
  a[i] = x * 3 + 1;
  return x + a[i] + a[i];
}

int main(void) {
  SHOW("fib(20)", (int)fib(20));
  SHOW("tri(1000)", tri(1000));
  print_i64(tri64(1001)); NL();

  unsigned s = 12345;
  for (int i = 0; i < 64; i++) { s = s * 1103515245u + 12345u; v[i] = s >> 16; }
  sort(v, 0, 63);
  int sorted = 1;
  for (int i = 1; i < 64; i++) sorted &= v[i - 1] <= v[i];
  SHOW("sorted", sorted);
  SHOW("v[0]", (int)v[0]);
  SHOW("v[63]", (int)v[63]);

  for (int i = 0; i < 40; i++) h[i] = (short)(i * 7 % 23 - 11);
  SHOW("last below -5", find_last_below(h, 40, -5));
  for (int i = 0; i < 24; i++) d[i] = i * 0.5;
  SHOW("skip", skip(d, 1, 6.0));

  for (int r = 0; r < 8; r++)
    for (int c = 0; c < 96; c++) grid[r][c] = r * 1000 + c;
  int sum = 0;
  for (int r = 0; r < 8; r++)
    for (int c = 1; c < 95; c++) sum += grid[r][c - 1] - 2 * grid[r][c] + grid[r][c + 1] + grid[r][c];
  SHOW("grid", sum);

  v[5] = 10;
  SHOW("reload", (int)reload(v, 5));
  SHOW("v[5]", (int)v[5]);
  return 0;
}
