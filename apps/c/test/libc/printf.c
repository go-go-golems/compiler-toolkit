/* printf against glibc: integers with every flag, width, precision and length; characters and strings; doubles in
   every conversion, including values whose decimal expansion is long (denormals, huge numbers, exact halves) and a
   few hundred pseudo-random values. The expected output is glibc's (scripts/10-libc-expected.ts). */
#include <stdio.h>
#include <stdint.h>
#include <string.h>
#include <limits.h>
#include <float.h>
#include <stddef.h>

static uint64_t seed = 0x2545F4914F6CDD1Dull;
static uint64_t next(void) {
  seed ^= seed << 13;
  seed ^= seed >> 7;
  seed ^= seed << 17;
  return seed;
}
static double from_bits(uint64_t u) {
  double d;
  memcpy(&d, &u, 8);
  return d;
}

static void ints(void) {
  const char *fmts[] = {"%d", "%i", "%5d", "%-5d|", "%05d", "%+d", "% d", "%+05d", "%.3d", "%8.3d", "%-8.3d|",
                        "%.0d", "%x", "%X", "%#x", "%#X", "%#o", "%o", "%u", "%#.0o", "%#8x", "%-#8x|", "%08x",
                        "%#08x", "%.5x", "%#.5x", "%c"};
  int vals[] = {0, 1, -1, 42, -42, 255, 1000000, INT_MAX, INT_MIN, 65};
  for (size_t f = 0; f < sizeof fmts / sizeof *fmts; f++) {
    printf("[%s]", fmts[f]);
    for (size_t v = 0; v < sizeof vals / sizeof *vals; v++) {
      if (fmts[f][strlen(fmts[f]) - 1] == 'c' && (vals[v] < 32 || vals[v] > 126)) continue;
      printf(" ");
      printf(fmts[f], vals[v]);
    }
    printf("\n");
  }
  printf("%hhd %hhu %hd %hu %hhx\n", 300, 300, 70000, 70000, -1);
  printf("%ld %lu %lx %lo\n", -1234567890L, 4000000000UL, 0xdeadbeefUL, 0777UL);
  printf("%lld %llu %llx %#llX %llo\n", LLONG_MIN, ULLONG_MAX, 0x0123456789abcdefLL, 0xfedcba9876543210ULL, ULLONG_MAX);
  printf("%zu %zd %td %jd %ju\n", (size_t)123, (ptrdiff_t)-5, (ptrdiff_t)7, (intmax_t)-99, (uintmax_t)99);
  printf("%*d|%-*d|%.*d|%*.*d|%*d\n", 6, 1, 6, 2, 4, 3, 6, 3, 4, -6, 5);
  printf("%%|%5%|%-5%|\n");
}

static void strs(void) {
  printf("[%s] [%10s] [%-10s] [%.3s] [%10.3s] [%-10.3s] [%.0s] [%.*s]\n", "hello", "hello", "hello", "hello", "hello",
         "hello", "hello", 2, "hello");
  printf("[%c] [%3c] [%-3c] [%%c]\n", 'x', 'y', 'z');
  char buf[16];
  int n = snprintf(buf, sizeof buf, "%s-%d-%s", "abcdefgh", 12345, "ijklmnop");
  printf("snprintf %d [%s]\n", n, buf);
  n = snprintf(buf, 1, "abc");
  printf("snprintf %d [%s]\n", n, buf);
  n = snprintf(NULL, 0, "%d%d", 123, 456);
  printf("snprintf %d\n", n);
  n = sprintf(buf, "%x/%o", 255, 8);
  printf("sprintf %d [%s]\n", n, buf);
  int pos1, pos2;
  printf("ab%ncd%n|", &pos1, &pos2);
  printf(" %d %d\n", pos1, pos2);
}

static void floats_fixed(void) {
  const char *fmts[] = {"%f", "%.0f", "%.1f", "%.2f", "%.10f", "%#.0f", "%e", "%.0e", "%#.0e", "%.3e", "%E",
                        "%g", "%.0g", "%.1g", "%.3g", "%.10g", "%#g", "%#.3g", "%G", "%.17g", "%a", "%A", "%.0a",
                        "%.1a", "%.3a", "%#a", "%12.4f", "%-12.4f|", "%012.4f", "%+f", "% f", "%+.3e", "%015e",
                        "%-15g|", "%+g", "%020a"};
  double vals[] = {0.0, -0.0, 1.0, -1.0, 0.5, 1.5, 2.5, -2.5, 0.125, 0.1, 0.2, 0.3, 1.0 / 3, 2.0 / 3, 3.14159265358979,
                   123456789.0, 1e15, 1e16, 1e17, 1e21, 1e22, 1e23, 9.5, 99.5, 999.5, 0.05, 0.005, 0.0005, 5e-5,
                   1e-5, 123.456, 1e100, 1e-100, 1.7976931348623157e308, 2.2250738585072014e-308,
                   4.9406564584124654e-324, 1e300, 0.999999, 9.9999999, 99999.95, 1.0e-10, 65536.0, 1.0 / 0.0,
                   -1.0 / 0.0};
  for (size_t f = 0; f < sizeof fmts / sizeof *fmts; f++) {
    printf("[%s]", fmts[f]);
    for (size_t v = 0; v < sizeof vals / sizeof *vals; v++) {
      /* glibc 2.39 prints %#.3g of 999.5 as "1.e+03"; C11 7.21.6.1 (# keeps the trailing zeros of the P-1 digits)
         gives "1.00e+03", which is what ctk-c's printf prints */
      if (!strcmp(fmts[f], "%#.3g") && vals[v] == 999.5) continue;
      printf(" ");
      printf(fmts[f], vals[v]);
    }
    printf("\n");
  }
  printf("%f %e %g %a\n", 0.0 / 0.0 > 0 ? 1.0 : 2.0, -0.0, -0.0, -0.0);
  printf("[%10f] [%-10e] [%5g] [%10a]\n", 1.0 / 0.0, -1.0 / 0.0, 1.0 / 0.0, 1.0 / 0.0);
  printf("[%.400f]\n", 4.9406564584124654e-324);
  printf("[%.60e]\n", 0.1);
  printf("[%f]\n", 1.7976931348623157e308);
  printf("[%.30g] [%.30f]\n", 0.1, 0.1);
  printf("[%.*f] [%*.*e]\n", 3, 2.0005, 14, 2, 31415.9);
  float fv = 0.1f;
  printf("%f %.10f %a %g\n", fv, fv, fv, fv);
}

static void floats_random(void) {
  /* random bit patterns (finite only) in several formats; and random small decimals */
  for (int i = 0; i < 80; i++) {
    uint64_t u = next();
    double d = from_bits(u);
    if (d != d || d - d != 0) continue;
    printf("%.17g %.6e %g %a %.3f\n", d, d, d, d, d > 1e30 || d < -1e30 ? 0.0 : d);
  }
  for (int i = 0; i < 200; i++) {
    uint64_t u = next();
    int e = (int)(u % 40) - 20;
    double d = (double)(int64_t)(next() % 2000000000ull) / 1000.0;
    for (; e > 0; e--) d *= 10;
    for (; e < 0; e++) d /= 10;
    printf("%f %.2f %.12g %e %.0f %.15g\n", d, d, d, d, d, d);
  }
  /* exact halves at every precision (ties to even) */
  for (int p = 0; p < 8; p++) {
    printf("%.*f %.*f %.*f %.*f\n", p, 0.5, p, 1.5, p, 2.5, p, 1.125);
    printf("%.*e %.*e %.*e\n", p, 12.5, p, 0.0625, p, 1.0e-5 * 3);
  }
}

int main(void) {
  ints();
  strs();
  floats_fixed();
  floats_random();
  return 0;
}
