#include "io.h"

static int collatz(unsigned n) {
  int steps = 0;
  while (n != 1) {
    if (n & 1) n = 3 * n + 1;
    else n /= 2;
    steps++;
  }
  return steps;
}

static const char *name(int d) {
  switch (d) {
  case 0: return "zero";
  case 1: return "one";
  case 2:
  case 3: return "two-or-three";
  case 10: return "ten";
  default: return "many";
  }
}

static int dense(int x) {
  int r = 0;
  switch (x) {
  case 1: r += 1;
  case 2: r += 2; break;
  case 3: r = 30; break;
  case 4: r = 40; break;
  case 5: r = 50;
  case 6: r += 6; break;
  case 8: { r = 8; break; }
  default: r = -1;
  }
  return r;
}

static int sparse(long long x) {
  switch (x) {
  case -1000000: return 1;
  case 7: return 2;
  case 123456789012LL: return 3;
  }
  return 0;
}

static int find(int *a, int n, int key) {
  int i;
  for (i = 0; i < n; i++)
    if (a[i] == key) goto found;
  return -1;
found:
  return i;
}

static int gotoloop(int n) {
  int s = 0, i = 0;
top:
  if (i >= n) goto done;
  s += i;
  i++;
  goto top;
done:
  return s;
}

/* Duff's device: case labels inside a loop */
static void duff(char *to, const char *from, int count) {
  int n = (count + 7) / 8;
  switch (count % 8) {
  case 0: do { *to++ = *from++;
  case 7: *to++ = *from++;
  case 6: *to++ = *from++;
  case 5: *to++ = *from++;
  case 4: *to++ = *from++;
  case 3: *to++ = *from++;
  case 2: *to++ = *from++;
  case 1: *to++ = *from++;
          } while (--n > 0);
  }
}

int main(void) {
  SHOW("collatz(27)", collatz(27));
  for (int i = 0; i < 12; i += 1) { print_str(name(i)); putchar(' '); }
  NL();
  for (int i = 0; i < 10; i++) { print_int(dense(i)); putchar(' '); }
  NL();
  SHOW("sparse", sparse(-1000000) * 100 + sparse(7) * 10 + sparse(123456789012LL) + sparse(5));
  int a[] = {5, 3, 9, 1, 7};
  SHOW("find 9", find(a, 5, 9));
  SHOW("find 4", find(a, 5, 4));
  SHOW("gotoloop", gotoloop(10));
  int s = 0;
  for (int i = 0; i < 100; i++) {
    if (i % 3 == 0) continue;
    if (i > 50) break;
    s += i;
  }
  SHOW("s", s);
  int k = 0;
  do { k += 3; } while (k < 20);
  SHOW("k", k);
  int n = 0;
  for (int i = 0; i < 5; i++)
    for (int j = 0; j < 5; j++) {
      if (j > i) break;
      if ((i + j) % 2) continue;
      n++;
    }
  SHOW("n", n);
  char src[20] = "hello, duff device", dst[20] = {0};
  duff(dst, src, 19);
  print_str(dst); NL();
  int w = 10;
  while (w--) if (w == 4) break;
  SHOW("w", w);
  int t = 0;
  for (;;) { if (++t == 7) break; }
  SHOW("t", t);
  return collatz(7);
}
