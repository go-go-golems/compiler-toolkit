// 06-short-circuit.c (Track B) — conditions combined with &&, || and ?: in branches, loops and nested forms, over
// integers, 64-bit integers, doubles and pointers, folded into one checksum. Run natively and on the interpreter
// (ctk-c --run --engine native|interp), and with the system compiler: the three must print the same line.
#include <stdio.h>
#include <stdint.h>

static uint32_t state = 12345;
static uint32_t next(void) { state = state * 1103515245u + 12345u; return state >> 8; }

static int classify(int a, int b, int c) {
  if (a < 5 && b > 7) return 1;
  if (a == 0 || b == 0 || c == 0) return 2;
  if ((a > b && b > c) || (c > a && a > b)) return 3;
  if (a & 1 ? b < c : c < b) return 4;
  if (!(a < 10 && (b > 3 || c < 2))) return 5;
  return 6;
}
static int wide(int64_t x, int64_t y, double d, double e) {
  if ((x < y && d < e) || (x > 1000000000000LL && e != e)) return 1;
  if (x == y || (d >= 0.5 && d <= 1.5)) return 2;
  return 3;
}
static int scan(const unsigned char *p, int n, unsigned char lo, unsigned char hi) {
  int i = 0;
  while (i < n && (p[i] < lo || p[i] > hi)) i++;
  return i;
}
int main(void) {
  unsigned char buf[256];
  uint64_t sum = 0;
  for (int r = 0; r < 200000; r++) {
    int a = next() % 16, b = next() % 16, c = next() % 16;
    sum = sum * 31 + (uint64_t)classify(a, b, c);
    int64_t x = (int64_t)next() << (next() % 24), y = (int64_t)next() << (next() % 24);
    double d = (next() % 1000) / 400.0, e = (next() % 1000) / 400.0;
    sum = sum * 7 + (uint64_t)wide(x, y, d, e);
  }
  for (int i = 0; i < 256; i++) buf[i] = (unsigned char)next();
  for (int r = 0; r < 2000; r++) sum += (uint64_t)scan(buf, 256, (unsigned char)(r % 200), (unsigned char)(r % 200 + 3));
  printf("%llu\n", (unsigned long long)sum);
  return 0;
}
