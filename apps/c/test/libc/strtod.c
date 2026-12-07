/* strtod and strtof against glibc: correctly rounded results (printed exactly with %a), end pointers, errno, hex
   floats, inf and nan, halfway cases, long inputs, and the round trip of pseudo-random doubles through %.17g */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <errno.h>
#include <stdint.h>

static uint64_t seed = 88172645463325252ull;
static uint64_t next(void) {
  seed ^= seed << 13;
  seed ^= seed >> 7;
  seed ^= seed << 17;
  return seed;
}

static void t(const char *s) {
  char *e;
  errno = 0;
  double d = strtod(s, &e);
  int ed = errno;
  errno = 0;
  float f = strtof(s, NULL);
  printf("[%s] %a %s end+%d | %a %s\n", s, d, ed == ERANGE ? "ERANGE" : "-", (int)(e - s), (double)f,
         errno == ERANGE ? "ERANGE" : "-");
}

int main(void) {
  const char *cases[] = {"0", "-0", "1", "0.1", "  +3.25e2xyz", ".5", "5.", ".", "e5", "1e", "1e+", "1.5e-3",
                         "123456789012345678901234567890", "1e308", "1.7976931348623157e308", "1.7976931348623158e308",
                         "1.7976931348623159e308", "1e309", "-1e400", "2.2250738585072014e-308",
                         "2.2250738585072011e-308", "4.9406564584124654e-324", "2.4703282292062327e-324",
                         "2.4703282292062328e-324", "1e-324", "1e-400", "0x1p0", "0x1.8p1", "-0X.Fp-2", "0x1p-1074",
                         /* 0x1.0000000000000801p0 rounds up (glibc, clang + wasi-libc); ctk-c + wasi-libc gives 0x1p+0:
                            musl's hexfloat rounds with LDBL_MANT_DIG digits, 53 where long double is double
                            (CTK-018 scripts/05; the expectation says so on purpose, scripts/07) */
                         "0x1p-1075", "0x1.0000000000000801p0", "0x1.00000000000008p0", "0x1.00000000000018p0",
                         "0x", "0x.p1", "inf", "-INF", "infinity", "Infinit", "nan", "NAN(abc)", "nan(", "nanx",
                         /* halfway between two doubles: 2^53 + 1, and 1 + 2^-53 */
                         "9007199254740993", "9007199254740995", "1.00000000000000011102230246251565404236316680908203125",
                         "1.000000000000000111022302462515654042363166809082031250000000000000000000000000001",
                         "3.4028234663852886e38", "3.4028235677973366e38", "1.17549435e-38", "1.4e-45", "7e-46",
                         "0.000000000000000000000000000000000000000000000000000000000001",
                         "100000000000000000000000000000000000000000000000000000000000000000000000000000000000000001e-80",
                         "8.988465674311580536566680e307", "5e-324", "3e-324", "2e-324", "0.30000000000000004"};
  for (size_t i = 0; i < sizeof cases / sizeof *cases; i++) t(cases[i]);
  /* a 900-digit number: 0.1 written out to 900 places of 1s (dropped digits must still count) */
  char big[1000];
  big[0] = '0';
  big[1] = '.';
  for (int i = 2; i < 902; i++) big[i] = '1';
  big[902] = 0;
  t(big);
  int bad = 0;
  for (int i = 0; i < 300; i++) {
    uint64_t u = next();
    double d;
    memcpy(&d, &u, 8);
    if (d != d || d - d != 0) continue;
    char buf[64];
    sprintf(buf, "%.17g", d);
    double back = strtod(buf, NULL);
    if (memcmp(&back, &d, 8)) {
      if (bad++ < 5) printf("round trip %s -> %a, want %a\n", buf, back, d);
    }
    sprintf(buf, "%.9g", (double)(float)d);
    float fb = strtof(buf, NULL);
    if (fb != (float)d && (float)d == (float)d && (float)d - (float)d == 0) {
      if (bad++ < 5) printf("float round trip %s -> %a\n", buf, (double)fb);
    }
  }
  printf("round trips bad %d\n", bad);
  for (int i = 0; i < 150; i++) {
    char buf[64];
    /* (three statements: the order in which a call's arguments are evaluated is unspecified) */
    unsigned long long ip = next() % 100000000000ull, fp = next() % 1000;
    int ex = (int)(next() % 640) - 330;
    sprintf(buf, "%llu.%03llue%d", ip, fp, ex);
    printf("%s %a\n", buf, strtod(buf, NULL));
  }
  printf("%g %g %g\n", atof("2.5"), atof("-1e3"), atof("x"));
  return 0;
}
